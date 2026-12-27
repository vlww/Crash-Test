"""Turn one GRID series into compact per-round records.

Output (one gzipped JSON per series in data/cache/series/) holds, per game and round:
who was on which side, every position sample, kills, gun hits, plant, abilities and
weapons at round start. Times are seconds since the round went live
(`round-ended-freezetime`).
"""

from __future__ import annotations

import csv
import gzip
import json
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from . import config
from .feed import Ev, iter_jsonl_zst, parse_time, replay

DEATH_TYPES = {"player-killed-player", "player-teamkilled-player", "player-selfkilled-player"}
REVIVE_TYPES = {"player-revived-player", "player-selfrevived-player"}


@dataclass
class GameMeta:
    series_id: str
    game_id: str
    number: int
    map: str
    patch: str
    started_at: str
    valid: bool
    session: int
    team1: tuple[str, str]
    team2: tuple[str, str]
    winner: str


def load_games_meta(data_dir: Path = config.DATA_DIR) -> dict[str, GameMeta]:
    out: dict[str, GameMeta] = {}
    with open(data_dir / "meta" / "games.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["title"] != "val":
                continue
            out[r["game_id"]] = GameMeta(
                series_id=r["series_id"],
                game_id=r["game_id"],
                number=int(r["game_number"] or 0),
                map=r["map"],
                patch=r["patch"],
                started_at=r["started_at"],
                valid=r["session_valid"] == "True",
                session=int(r["session"] or 1),
                team1=(r["team1_id"], r["team1_name"]),
                team2=(r["team2_id"], r["team2_name"]),
                winner=r["winner_team_id"],
            )
    return out


def load_series_index(data_dir: Path = config.DATA_DIR) -> list[dict]:
    with open(data_dir / "val" / "series.csv", newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _r(x: float, nd: int = 1) -> float:
    return round(float(x), nd)


def _current_game(ss: dict) -> dict | None:
    games = ss.get("games") or []
    live = [g for g in games if g.get("started") and not g.get("finished")]
    return (live or games or [None])[-1]


def _kill_weapon(ev: dict) -> str | None:
    sd = (ev.get("actor") or {}).get("stateDelta") or {}
    for scope in ("round", "game", "series"):
        wk = (sd.get(scope) or {}).get("weaponKills")
        if wk:
            return next(iter(wk.keys()))
    return None


def _hit_source(ev: dict) -> str | None:
    sd = (ev.get("actor") or {}).get("stateDelta") or {}
    for scope in ("round", "game"):
        srcs = (sd.get(scope) or {}).get("damageDealtSources") or []
        if srcs:
            return ((srcs[0].get("source") or {}).get("name")) or None
    return None


def _pos(node: dict) -> tuple[float, float] | None:
    p = ((node.get("state") or {}).get("game") or {}).get("position")
    if p and "x" in p:
        return float(p["x"]), float(p["y"])
    return None


class RoundBuilder:
    def __init__(self, ev: Ev, game: dict):
        self.t0 = ev.t
        self.game_id = game["id"]
        segs = [s for s in (game.get("segments") or []) if s.get("type") == "round"]
        self.number = int(segs[-1].get("sequenceNumber", len(segs))) if segs else 0
        self.players: dict[str, dict] = {}
        self.team_side: dict[str, str] = {}
        self.team_name: dict[str, str] = {}
        for tm in game.get("teams") or []:
            tid = str(tm["id"])
            self.team_side[tid] = tm.get("side") or ""
            self.team_name[tid] = tm.get("name") or ""
            for p in tm.get("players") or []:
                pid = str(p["id"])
                items = [it.get("id") for it in ((p.get("inventory") or {}).get("items") or [])]
                pos = p.get("position") or {}
                self.players[pid] = {
                    "id": pid,
                    "name": p.get("name") or "",
                    "team": tid,
                    "side": tm.get("side") or "",
                    "agent": ((p.get("character") or {}).get("id")) or "",
                    "weapons": [w for w in items if w and w not in ("melee", "spike")],
                    "armor": p.get("currentArmor") or 0,
                    "alive0": bool(p.get("alive", True)),
                    "s": [],
                    "dead": [],
                    "pickups": [],
                }
                if "x" in pos:
                    self.players[pid]["s"].append([0.0, _r(pos["x"]), _r(pos["y"])])
        self.kills: list[list] = []
        self.hits: list[list] = []
        self.plant = None
        self.defuse = None
        self.explode = None
        self.abilities: list[list] = []
        self.end = None
        self.winner_team = None
        self.closed = False
        self.buy_start = None

    def rel(self, t: float) -> float:
        return round(t - self.t0, 3)

    def alive_at(self, pid: str) -> bool:
        d = self.players.get(pid, {}).get("dead") or []
        return not d or d[-1][1] is not None

    def add(self, ev: Ev, stats: Counter) -> None:
        t = self.rel(ev.t)
        if not self.closed and t >= 0:
            for pid, (x, y) in ev.positions.items():
                pl = self.players.get(pid)
                if pl is None or not self.alive_at(pid):
                    continue
                s = pl["s"]
                if s and abs(s[-1][0] - t) < 1e-3:
                    s[-1] = [t, _r(x), _r(y)]
                else:
                    s.append([t, _r(x), _r(y)])
        e = ev.event
        ty = ev.type
        if ty in DEATH_TYPES:
            a, tg = e.get("actor") or {}, e.get("target") or {}
            vid = str(tg.get("id"))
            if vid in self.players and self.alive_at(vid):
                self.players[vid]["dead"].append([t, None])
            if ty == "player-killed-player":
                ap, vp = _pos(a), _pos(tg)
                kid = str(a.get("id"))
                if ap and vp and kid in self.players and vid in self.players:
                    self.kills.append([t, kid, vid, _r(ap[0]), _r(ap[1]), _r(vp[0]), _r(vp[1]), _kill_weapon(e)])
                else:
                    stats["kill_missing_pos"] += 1
        elif ty in REVIVE_TYPES:
            vid = str((e.get("target") or {}).get("id"))
            d = self.players.get(vid, {}).get("dead")
            if d and d[-1][1] is None:
                d[-1][1] = t
        elif ty == "player-damaged-player":
            a, tg = e.get("actor") or {}, e.get("target") or {}
            src = _hit_source(e)
            ap, vp = _pos(a), _pos(tg)
            aid, vid = str(a.get("id")), str(tg.get("id"))
            stats[f"hitsrc:{src}"] += 1
            if ap and vp and aid in self.players and vid in self.players:
                self.hits.append([t, aid, vid, _r(ap[0]), _r(ap[1]), _r(vp[0]), _r(vp[1]), src])
        elif ty == "player-completed-plantBomb" and self.plant is None:
            a = e.get("actor") or {}
            p = _pos(a)
            if p:
                self.plant = [t, str(a.get("id")), _r(p[0]), _r(p[1])]
        elif ty == "player-completed-defuseBomb":
            self.defuse = t
        elif ty == "player-completed-explodeBomb":
            self.explode = t
        elif ty == "player-used-ability":
            a = e.get("actor") or {}
            p = _pos(a)
            ab = (e.get("target") or {}).get("id")
            self.abilities.append([t, str(a.get("id")), ab, _r(p[0]) if p else None, _r(p[1]) if p else None, ev.id])
        elif ty == "player-pickedUp-item":
            item = (e.get("target") or {}).get("id")
            pid = str((e.get("actor") or {}).get("id"))
            if item and pid in self.players and item not in ("spike",):
                self.players[pid]["pickups"].append([t, item])
        elif ty == "team-won-round" and self.end is None:
            self.end = t
            self.winner_team = str((e.get("actor") or {}).get("id"))
        elif ty == "game-ended-round":
            self.closed = True

    def to_json(self) -> dict:
        win_side = self.team_side.get(self.winner_team or "", None)
        return {
            "n": self.number,
            "t0": round(self.t0, 3),
            "end": self.end,
            "winner_team": self.winner_team,
            "winner_side": win_side,
            "teams": [{"id": k, "name": self.team_name[k], "side": v} for k, v in self.team_side.items()],
            "players": list(self.players.values()),
            "kills": self.kills,
            "hits": self.hits,
            "plant": self.plant,
            "defuse": self.defuse,
            "explode": self.explode,
            "abilities": self.abilities,
            "buy_start": self.buy_start,
        }


def _load_supplement(series_id: str, data_dir: Path) -> list[dict]:
    path = data_dir / "val-ability-supplements" / f"{series_id}.jsonl.zst"
    if not path.exists():
        return []
    return list(iter_jsonl_zst(path))


def extract_series(series_id: str, data_dir: Path = config.DATA_DIR, games_meta: dict | None = None) -> dict:
    games_meta = games_meta if games_meta is not None else load_games_meta(data_dir)
    path = data_dir / "val" / f"events_{series_id}_grid.jsonl.zst"
    events, rstats = replay(path)
    stats: Counter = Counter()
    rounds_by_game: dict[str, list[RoundBuilder]] = {}
    cur: RoundBuilder | None = None
    buy_phase: list[Ev] = []  # ability casts during the buy phase (traps are mostly placed here)
    buy_start: float | None = None
    for ev in events:
        if ev.type == "round-started-freezetime":
            buy_phase = []
            buy_start = ev.t
            continue
        if ev.type == "player-used-ability" and cur is None and buy_start is not None:
            buy_phase.append(ev)
            continue
        if ev.type == "round-ended-freezetime":
            ss = ev.event.get("seriesState") or {}
            game = _current_game(ss)
            if not game:
                stats["freeze_without_game"] += 1
                continue
            cur = RoundBuilder(ev, game)
            cur.buy_start = round(buy_start - ev.t, 3) if buy_start is not None else None
            for b in buy_phase:
                if b.game_id in (None, cur.game_id):
                    cur.add(b, stats)
            buy_phase = []
            buy_start = None
            rounds_by_game.setdefault(cur.game_id, []).append(cur)
            continue
        if cur is None:
            continue
        if ev.game_id and ev.game_id != cur.game_id:
            continue
        cur.add(ev, stats)
        if ev.type == "game-ended-round":
            cur = None

    # Supplement: precise cast positions, aim, and extra 5 Hz position samples for casters.
    supp = _load_supplement(series_id, data_dir)
    surviving_ability_ids = {
        a[5] for rbs in rounds_by_game.values() for rb in rbs for a in rb.abilities
    }
    supp_by_event = {}
    for c in supp:
        if c.get("in_grid") and c.get("grid_event_id") in surviving_ability_ids:
            supp_by_event[c["grid_event_id"]] = c
    stats["supp_casts"] = len(supp)
    stats["supp_joined"] = len(supp_by_event)
    supp_extra: dict[str, list[dict]] = {}
    for c in supp:
        if not c.get("in_grid") and c.get("quality") in ("ok", "missing_after", "missing_before"):
            c["_t"] = parse_time(c["occurred_at"])
            supp_extra.setdefault(c["game_id"], []).append(c)

    out_games = []
    for gid, rbs in rounds_by_game.items():
        meta = games_meta.get(gid)
        if meta is None:
            stats["game_not_in_meta"] += 1
            continue
        if gid in rstats.rolled_back_games:
            continue
        # Deduplicate on game + round start time.
        seen = set()
        rounds = []
        for rb in rbs:
            key = round(rb.t0, 1)
            if key in seen:
                stats["dup_round"] += 1
                continue
            seen.add(key)
            rounds.append(rb)
        # Same round number twice after a replay: keep the later attempt.
        by_n: dict[int, RoundBuilder] = {}
        for rb in rounds:
            if rb.number in by_n:
                stats["dup_round_number"] += 1
            by_n[rb.number] = rb
        rounds = sorted(by_n.values(), key=lambda r: r.t0)
        out_rounds = []
        for rb in rounds:
            rj = rb.to_json()
            abil_out = []
            for t, pid, ab, x, y, eid in rb.abilities:
                c = supp_by_event.get(eid)
                rec = {"t": t, "p": pid, "a": ab, "x": x, "y": y}
                if c and c.get("interpolated") and c.get("quality") in ("ok", "missing_after", "missing_before"):
                    ip = c["interpolated"]
                    rec.update(
                        x=_r(ip["position"]["x"]), y=_r(ip["position"]["y"]), z=_r(ip["position"]["z"]),
                        vx=round(ip["view"]["x"], 3), vy=round(ip["view"]["y"], 3), vz=round(ip["view"]["z"], 3),
                        slot=c.get("slot"), q=c.get("quality"), src="supp",
                    )
                    # Extra position samples from the 5 Hz frames around the cast.
                    pl = next((p for p in rj["players"] if p["id"] == pid), None)
                    if pl is not None:
                        for fk in ("frame_before", "frame_after"):
                            fr = c.get(fk)
                            if fr and abs(fr.get("offset_ms", 9999)) <= 1200:
                                ft = round(t + fr["offset_ms"] / 1000.0, 3)
                                if ft >= 0 and (rb.end is None or ft <= rb.end + 5):
                                    pl["s"].append([ft, _r(fr["position"]["x"]), _r(fr["position"]["y"])])
                                    stats["supp_samples"] += 1
                abil_out.append(rec)
            # casts only the supplement knows about (mostly buy-phase signatures)
            lo = (rb.buy_start if rb.buy_start is not None else -35.0)
            hi = rb.end if rb.end is not None else 100.0
            for c in supp_extra.get(gid, []):
                tt = round(c["_t"] - rb.t0, 3)
                if lo <= tt <= hi and c.get("interpolated"):
                    ip = c["interpolated"]
                    abil_out.append({"t": tt, "p": c["player_id"], "a": c.get("ability"), "x": _r(ip["position"]["x"]),
                                     "y": _r(ip["position"]["y"]), "z": _r(ip["position"]["z"]),
                                     "vx": round(ip["view"]["x"], 3), "vy": round(ip["view"]["y"], 3), "vz": round(ip["view"]["z"], 3),
                                     "slot": c.get("slot"), "q": c.get("quality"), "src": "supp-only"})
                    stats["supp_only_casts"] += 1
            abil_out.sort(key=lambda a: a["t"])
            rj["abilities"] = abil_out
            for pl in rj["players"]:
                s = sorted(pl["s"], key=lambda r: r[0])
                # drop samples after death (unless revived)
                if pl["dead"]:
                    td, tr = pl["dead"][0]
                    s = [r for r in s if r[0] <= td + 1e-3 or (tr is not None and r[0] >= tr)]
                dedup = []
                for r in s:
                    if dedup and abs(dedup[-1][0] - r[0]) < 1e-3:
                        dedup[-1] = r
                    else:
                        dedup.append(r)
                pl["s"] = dedup
            out_rounds.append(rj)
        out_games.append({
            "game_id": gid,
            "map": meta.map,
            "number": meta.number,
            "patch": meta.patch,
            "started_at": meta.started_at,
            "valid": meta.valid,
            "teams": [list(meta.team1), list(meta.team2)],
            "winner": meta.winner,
            "rounds": out_rounds,
        })
    stats["undos"] = rstats.undos
    stats["undo_exact"] = rstats.undo_exact
    stats["undo_type_only"] = rstats.undo_type_only
    stats["undo_unmatched"] = rstats.undo_unmatched
    stats["rolled_back_games"] = len(rstats.rolled_back_games)
    stats["sessions"] = rstats.sessions
    return {"v": config.EXTRACT_VERSION, "series_id": series_id, "games": out_games, "stats": dict(stats)}


def cache_path(series_id: str) -> Path:
    return config.SERIES_CACHE / f"{series_id}.json.gz"


def write_cache(rec: dict) -> Path:
    config.SERIES_CACHE.mkdir(parents=True, exist_ok=True)
    p = cache_path(rec["series_id"])
    tmp = p.with_suffix(".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=5) as f:
        json.dump(rec, f, separators=(",", ":"))
    tmp.replace(p)
    return p


def read_cache(series_id: str) -> dict | None:
    p = cache_path(series_id)
    if not p.exists():
        return None
    with gzip.open(p, "rt", encoding="utf-8") as f:
        rec = json.load(f)
    if rec.get("v") != config.EXTRACT_VERSION:
        return None
    return rec
