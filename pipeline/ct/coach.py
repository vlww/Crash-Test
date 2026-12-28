"""Coach data: what a coach needs on top of the Scout file, for every team on a map.

For each team, both sides:
- games: event, date, opponent, which game of the series, and how long it really lasted in the
  feed (first barrier drop to the last round's end), so time saved is calculated, never guessed;
- rounds: round number, length, result, the five players with agent and guns, the planted site,
  which sites nobody guarded at 0:20 (defence), the abilities they used, and who had the
  Operator, where it stood at 5, 15, 30 and 45 s and how far that is, walking, from the other
  team's spawn.

The filters, the Operator profile, "what changed lately" and the rounds worth watching are all
computed in the app from this file, so they follow the filters.

    uv run python run.py coach [--maps haven,lotus,pearl]   (also part of `build`)
"""

from __future__ import annotations

import heapq
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import median

import numpy as np

from . import geo, routes, scout, tracks

TIMES = (5.0, 15.0, 30.0, 45.0)
GUNS = {
    "vandal", "phantom", "operator", "odin", "ares", "marshal", "outlaw", "judge", "bucky", "spectre", "stinger",
    "guardian", "bulldog", "sheriff", "ghost", "frenzy", "shorty",
}
# guns a coach would scout for; the rest are the usual rifles and pistols
SCOUTED = ("operator", "odin", "marshal", "outlaw", "judge", "bucky", "ares")


def _guns(p) -> list[str]:
    out = {w for w in p.weapons if w in GUNS}
    out |= {it for _t, it in p.pickups if it in GUNS}
    return sorted(out)


def _holder_at(players, weapon: str, t: float):
    """The player who had `weapon` at time t and was alive: bought it, or picked it up before t."""
    for p in players:
        if p.death is not None and p.death <= t and not (p.revive is not None and p.revive <= t):
            continue
        if weapon in p.weapons or any(it == weapon and tt <= t for tt, it in p.pickups):
            return p
    return None


def walk_field(walk, x: float, y: float) -> np.ndarray:
    """Walking distance in metres from (x, y) to every walkable fine cell (Dijkstra, 8 neighbours)."""
    fine = walk.fine
    nx, ny = fine.shape
    dist = np.full(fine.shape, np.inf)
    i0, j0 = walk.snap(x, y)
    dist[i0, j0] = 0.0
    heap = [(0.0, i0, j0)]
    step = geo.FINE / 100.0
    moves = [(di, dj, step * math.hypot(di, dj)) for di in (-1, 0, 1) for dj in (-1, 0, 1) if di or dj]
    while heap:
        d, i, j = heapq.heappop(heap)
        if d > dist[i, j]:
            continue
        for di, dj, w in moves:
            a, b = i + di, j + dj
            if 0 <= a < nx and 0 <= b < ny and fine[a, b] and d + w < dist[a, b]:
                dist[a, b] = d + w
                heapq.heappush(heap, (d + w, a, b))
    return dist


def _walk_from(field, walk, x: float, y: float) -> int | None:
    i, j = walk.snap(x, y)
    d = field[i, j]
    return None if not np.isfinite(d) else int(round(d))


def _op(r, mine, side, callouts, fields, walk):
    """Operator on this team this round: who had it, whether it changed hands, where it stood when."""
    holders = [i for i, p in enumerate(mine) if "operator" in p.weapons or any(it == "operator" for _t, it in p.pickups)]
    if not holders:
        return None
    # how far forward: the walking distance to the other team's spawn (smaller is further forward)
    field = fields["a" if side == "d" else "d"]
    at = []
    who = None
    for t in TIMES:
        p = _holder_at(mine, "operator", t)
        pos = tracks.position_at(p.samples, t, 4.0) if p is not None else None
        if p is None or not pos or t > r.end:
            at.append(None)
            continue
        if t == 15.0:
            who = mine.index(p)
        c = scout.nearest_callout(callouts, pos[0], pos[1])["name"]
        at.append([c, _walk_from(field, walk, pos[0], pos[1]) if field is not None else None])
    bought = [i for i in holders if "operator" in mine[i].weapons]
    return {"by": holders, "who": who if who is not None else holders[0], "picked": int(len(holders) > len(bought)), "at": at}


def team_rounds(tid: str, rounds, sites, callouts, fields, walk) -> tuple[list[dict], list[dict]]:
    mine_rounds = [r for r in rounds if tid in (r.attack_team, r.defense_team)]
    mine_rounds.sort(key=lambda r: (r.date, r.game_id, r.n))
    by_game = defaultdict(list)
    for r in mine_rounds:
        by_game[r.game_id].append(r)
    games = []
    gidx = {}
    for gid, rs in sorted(by_game.items(), key=lambda kv: (kv[1][0].date, kv[0])):
        r0 = rs[0]
        opp = r0.defense_team if r0.attack_team == tid else r0.attack_team
        start = min(r.t0 for r in rs)
        end = max(r.t0 + r.end for r in rs)
        gidx[gid] = len(games)
        games.append({
            "id": gid, "series": r0.series_id, "num": r0.game_number, "date": r0.date[:10], "event": r0.event,
            "stage": r0.stage, "opp": r0.team_names.get(opp, ""), "oppId": opp, "secs": round(end - start) if start > 0 else None,
            "rounds": len(rs),
        })
    out = []
    for r in mine_rounds:
        side = "d" if r.defense_team == tid else "a"
        mine = r.side_players("defender" if side == "d" else "attacker")
        won = (r.winner_side == "defender") == (side == "d") if r.winner_side else None
        row = {
            "k": r.key, "s": side, "g": gidx[r.game_id], "n": r.n, "p": r.patch, "len": round(r.end, 1),
            "w": None if won is None else int(won),
            "pl": [[p.name, p.agent, _guns(p)] for p in mine],
            "plant": routes.site_of(r.plant[2], r.plant[3], sites) if r.plant else None,
        }
        if side == "d":
            lay = scout.defender_layout(r, sites, 20.0)
            row["empty"] = "".join(s["letter"] for s in sites if lay[s["letter"]] == 0)
        ids = {p.id: p.agent for p in mine}
        row["ab"] = sorted({f"{ids[a['p']]}:{a['a']}" for a in r.abilities if a.get("p") in ids and scout.CATEGORY.get(a.get("a") or "")})
        op = _op(r, mine, side, callouts, fields, walk)
        if op:
            row["op"] = op
        out.append(row)
    return games, out


def build_coach(mapname: str, rounds, sites, callouts, team_ids: list[str], out_dir: Path, grid, fine, log=print) -> None:
    teams_dir = out_dir / "teams"
    walk = routes.Walk(grid, fine)
    fields = {}
    for side, sup in (("a", "attacker"), ("d", "defender")):
        sp = scout.spawn_point(callouts, sup)
        fields[side] = walk_field(walk, *sp) if sp else None
    data = {}
    for tid in team_ids:
        games, rows = team_rounds(tid, rounds, sites, callouts, fields, walk)
        data[tid] = {"team": tid, "games": games, "rounds": rows}
    # how far forward each team's Operator stands on defence (median walking metres to the attackers'
    # spawn), to rank one team against the others; teams with fewer than 5 Operator rounds are left out
    league = {}
    for i, t in enumerate(TIMES):
        per = []
        for tid, d in data.items():
            ats = [row["op"]["at"][i] for row in d["rounds"] if row["s"] == "d" and row.get("op")]
            xs = [a[1] for a in ats if a and a[1] is not None]
            if len(xs) >= 5:
                per.append([tid, median(xs), len(xs)])
        league[str(int(t))] = per
    for tid, d in data.items():
        d["opLeague"] = league
        (teams_dir / f"{tid}.coach.json").write_text(json.dumps(d, separators=(",", ":")))
    log(f"[{mapname}] coach data for {len(data)} teams")


def coach_map(mapname: str, out_root: Path, log=print) -> None:
    """Coach data alone, from the extracted series (no sightlines): about a minute per map."""
    from . import geo
    from .build import prepare_map

    P = prepare_map(mapname, log=log)
    _regions, names = geo.callout_regions(mapname, P["grid"], P["fine"])
    mj = json.loads((out_root / mapname / "map.json").read_text())
    build_coach(mapname, P["rounds"], P["sites"], names, [t["id"] for t in mj["teams"]], out_root / mapname, P["grid"], P["fine"], log=log)
