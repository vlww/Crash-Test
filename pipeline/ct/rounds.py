"""Load one map's rounds from the per-series cache, clean them, and build tracks."""

from __future__ import annotations

import gzip
import json
import pickle
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field

import numpy as np

from . import config
from .extract import load_series_index


@dataclass
class Player:
    id: str
    name: str
    team: str
    side: str  # "attacker" | "defender"
    agent: str
    weapons: list[str]
    samples: np.ndarray  # (n, 3): t, x, y
    death: float | None
    revive: float | None
    pickups: list


@dataclass
class Round:
    key: str  # series:game:n
    series_id: str
    game_id: str
    n: int
    date: str  # game start, ISO
    event: str
    stage: str
    patch: str
    map: str
    end: float
    winner_side: str | None
    attack_team: str
    defense_team: str
    team_names: dict[str, str]
    players: list[Player]
    kills: list  # [t, killer, victim, kx, ky, vx, vy, weapon]
    hits: list  # [t, attacker, victim, ax, ay, vx, vy, source]
    plant: list | None  # [t, pid, x, y]
    defuse: float | None
    explode: float | None
    abilities: list[dict]
    flags: dict = field(default_factory=dict)
    t0: float = 0.0  # feed time of the barrier drop (seconds since the epoch)
    buy: float | None = None  # buy phase start, relative to t0 (negative)
    game_number: int = 0  # which game of the series

    def side_players(self, side: str) -> list[Player]:
        return [p for p in self.players if p.side == side]

    def has_operator(self, side: str) -> bool:
        for p in self.side_players(side):
            if "operator" in p.weapons:
                return True
            if any(it == "operator" for _t, it in p.pickups):
                return True
        return False


def _load_one(args) -> list[Round]:
    path, mapname, series_meta = args
    with gzip.open(path, "rt", encoding="utf-8") as f:
        rec = json.load(f)
    if rec.get("v") != config.EXTRACT_VERSION:
        raise RuntimeError(f"stale cache {path}; rerun extract")
    sid = rec["series_id"]
    sm = series_meta.get(sid, {})
    out = []
    for g in rec["games"]:
        if g["map"] != mapname:
            continue
        for r in g["rounds"]:
            sides = {t["id"]: t["side"] for t in r["teams"]}
            names = {t["id"]: t["name"] for t in r["teams"]}
            att = [k for k, v in sides.items() if v == "attacker"]
            dfn = [k for k, v in sides.items() if v == "defender"]
            players = []
            for p in r["players"]:
                s = np.asarray(p["s"], dtype=np.float64).reshape(-1, 3)
                d = p["dead"][0] if p["dead"] else None
                players.append(Player(
                    id=p["id"], name=p["name"], team=p["team"], side=p["side"], agent=p["agent"],
                    weapons=p["weapons"], samples=s,
                    death=d[0] if d else None, revive=d[1] if d else None, pickups=p["pickups"],
                ))
            out.append(Round(
                key=f"{sid}:{g['game_id']}:{r['n']}",
                series_id=sid, game_id=g["game_id"], n=r["n"], date=g["started_at"],
                event=sm.get("event", ""), stage=sm.get("stage", ""), patch=g["patch"], map=mapname,
                end=r["end"] if r["end"] is not None else -1.0, winner_side=r["winner_side"],
                attack_team=att[0] if len(att) == 1 else "", defense_team=dfn[0] if len(dfn) == 1 else "",
                team_names=names, players=players, kills=r["kills"], hits=r["hits"], plant=r["plant"],
                defuse=r["defuse"], explode=r["explode"], abilities=r["abilities"],
                flags={"valid": g["valid"]}, t0=float(r.get("t0") or 0.0), buy=r.get("buy_start"),
                game_number=int(g.get("number") or 0),
            ))
    return out


def load_map_rounds(mapname: str, jobs: int = 12) -> tuple[list[Round], Counter]:
    """All rounds on a map that pass basic structural checks (coordinates are checked later)."""
    series_meta = {r["series_id"]: r for r in load_series_index()}
    from .extract import load_games_meta

    gm = load_games_meta()
    sids = sorted({g.series_id for g in gm.values() if g.map == mapname})
    paths = [config.SERIES_CACHE / f"{s}.json.gz" for s in sids]
    missing = [p for p in paths if not p.exists()]
    if missing:
        raise RuntimeError(f"{len(missing)} series not extracted yet, e.g. {missing[0]}")
    with ProcessPoolExecutor(max_workers=jobs) as ex:
        chunks = list(ex.map(_load_one, [(p, mapname, series_meta) for p in paths]))
    allr = [r for c in chunks for r in c]
    why: Counter = Counter()
    keep = []
    for r in allr:
        if not r.flags["valid"]:
            why["invalid_session"] += 1
            continue
        if r.end is None or r.end <= 0:
            why["no_round_end"] += 1
            continue
        if not r.attack_team or not r.defense_team:
            why["bad_sides"] += 1
            continue
        a = r.side_players("attacker")
        d = r.side_players("defender")
        if len(a) != 5 or len(d) != 5:
            why["not_5v5"] += 1
            continue
        if any(len(p.samples) == 0 for p in r.players):
            why["player_without_positions"] += 1
            continue
        # Sides must agree with the team: every attacker on the attacking team.
        if any(p.team != r.attack_team for p in a) or any(p.team != r.defense_team for p in d):
            why["side_team_mismatch"] += 1
            continue
        keep.append(r)
    why["kept_structural"] = len(keep)
    why["loaded"] = len(allr)
    return keep, why


def map_cache_path(mapname: str):
    return config.CACHE_DIR / "maps" / f"{mapname}.pkl"


def save_map_rounds(mapname: str, rounds: list[Round], extra: dict) -> None:
    p = map_cache_path(mapname)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "wb") as f:
        pickle.dump({"rounds": rounds, **extra}, f, protocol=pickle.HIGHEST_PROTOCOL)


def load_map_cache(mapname: str) -> dict:
    with open(map_cache_path(mapname), "rb") as f:
        return pickle.load(f)
