"""Write compact per-map files for the browser into data/build/<map>/.

map.json      geometry, sites, callouts, presets, route library, teams, test results
vis.bin       sightline bit matrix, N rows of ceil(N/32) little-endian uint32 words
teams/<id>.json + .bin
              every round this team defended on the map: metadata + all ten players'
              positions every 0.5 s as int16 decimetres from the grid origin
"""

from __future__ import annotations

import base64
import json
import math
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from . import coach, config, geo, routes, scout, sight, tracks

TRACK_STEP = 0.5
TRACK_T = 100.0
N_TRACK = int(TRACK_T / TRACK_STEP)
UNKNOWN = -32768
DEAD = -32767
MIN_TEAM_ROUNDS = 24


def b64bits(mask: np.ndarray) -> str:
    """Row-major (C order) bits, little-endian within each byte."""
    return base64.b64encode(np.packbits(mask.astype(bool).ravel(), bitorder="little").tobytes()).decode()


def encode_tracks(r, grid) -> np.ndarray:
    """(10, N_TRACK, 2) int16: defenders first, then attackers."""
    out = np.full((10, N_TRACK, 2), UNKNOWN, dtype=np.int16)
    players = r.side_players("defender") + r.side_players("attacker")
    for k, p in enumerate(players):
        tr = tracks.track(p.samples, p.death, p.revive, N_TRACK, TRACK_STEP)
        t = np.arange(N_TRACK) * TRACK_STEP
        after_end = t > r.end
        known = np.isfinite(tr[:, 0]) & ~after_end
        dead = np.isneginf(tr[:, 0])
        out[k, known, 0] = np.round((tr[known, 0] - grid.x0) / 10).astype(np.int16)
        out[k, known, 1] = np.round((tr[known, 1] - grid.y0) / 10).astype(np.int16)
        out[k, dead, :] = DEAD
    return out


def round_meta(r, sites) -> dict:
    players = r.side_players("defender") + r.side_players("attacker")
    idx = {p.id: k for k, p in enumerate(players)}
    plant = None
    if r.plant:
        plant = [r.plant[0], r.plant[2], r.plant[3], routes.site_of(r.plant[2], r.plant[3], sites)]
    return {
        "key": r.key,
        "series": r.series_id,
        "game": r.game_id,
        "n": r.n,
        "date": r.date,
        "event": r.event,
        "stage": r.stage,
        "patch": r.patch,
        "attack": r.attack_team,
        "attackName": r.team_names.get(r.attack_team, ""),
        "defense": r.defense_team,
        "defenseName": r.team_names.get(r.defense_team, ""),
        "win": r.winner_side,
        "end": r.end,
        "plant": plant,
        "defuse": r.defuse,
        "op": r.has_operator("defender"),
        "players": [{
            "id": p.id, "name": p.name, "agent": p.agent, "side": p.side[0],
            "op": "operator" in p.weapons or any(it == "operator" for _t, it in p.pickups),
            "death": p.death,
        } for p in players],
        "kills": [[k[0], idx.get(k[1], -1), idx.get(k[2], -1), round(k[3]), round(k[4]), round(k[5]), round(k[6]), k[7]]
                  for k in r.kills],
    }


def preset_title(site: str, seq: list[str]) -> tuple[str, str]:
    pre = [s for s in seq if not s.endswith("Site")]
    via = pre[-1] if pre else ""
    via_short = via.replace(f"{site} ", "") if via.startswith(f"{site} ") else via
    title = f"{site} site via {via_short}" if via else f"{site} site"
    path = " → ".join(seq)
    return title, path


def build_map(mapname: str, out_root: Path = config.BUILD_DIR, log=print) -> dict:
    from .build import prepare_map

    t0 = time.time()
    P = prepare_map(mapname, log=log)
    rounds, grid, fine, coarse, sites = P["rounds"], P["grid"], P["fine"], P["coarse"], P["sites"]
    out = out_root / mapname
    (out / "teams").mkdir(parents=True, exist_ok=True)

    # sightlines from every match (the map's geometry); honest tests use earlier matches only
    cells = sight.make_cells(grid, coarse)
    learned = sight.learn_vis(cells, rounds)
    vis, tau = learned["vis"], learned["tau"]
    (out / "vis.bin").write_bytes(sight.to_bits(vis).astype("<u4").tobytes())
    log(f"[{mapname}] sightlines: {learned['shots']} shots, {learned['exposure_hours']:.0f} h exposure, "
        f"threshold {tau}, density {vis.mean():.3f}, {cells.n} cells")

    # route library and presets
    walk = routes.Walk(grid, fine)
    regions, names = geo.callout_regions(mapname, grid, fine)
    site_paths = routes.collect_site_paths(rounds, walk, sites, regions, names, log=log)
    log(f"[{mapname}] {len(site_paths)} real site-entry paths")
    sig = Counter((p["site"], tuple(p["seq"])) for p in site_paths)
    presets = []
    used_titles = set()
    for site in sorted({s["letter"] for s in sites}):
        top = [(k, v) for k, v in sig.most_common() if k[0] == site and len(k[1]) >= 2][:6]
        n_site = 0
        for (st, seq), count in top:
            title, path = preset_title(st, list(seq))
            if title in used_titles or n_site >= 3:
                continue
            members = [p for p in site_paths if p["site"] == st and tuple(p["seq"]) == seq and p["density"] >= 0.8]
            if len(members) < 5:
                continue
            med = float(np.median([m["t_site"] for m in members]))
            rep = min(members, key=lambda m: abs(m["t_site"] - med) - 0.5 * m["density"])
            rt = routes.route_from_path(walk, rep["path"])
            presets.append({"id": f"{mapname}-{len(presets)}", "title": title, "path": path, "site": st,
                            "count": count, "medianArrive": round(med, 1), "source": rep["round"],
                            "sourcePlayer": rep["player"], **rt})
            used_titles.add(title)
            n_site += 1
    presets.sort(key=lambda p: -p["count"])
    log(f"[{mapname}] presets: " + "; ".join(f"{p['title']} ({p['count']})" for p in presets))

    # team presets: real executes where at least four attackers reached the same site together
    by_round = defaultdict(list)
    for p in site_paths:
        by_round[(p["round"], p["site"])].append(p)
    team_presets = []
    for site in sorted({s["letter"] for s in sites}):
        cands = [(k, v) for k, v in by_round.items() if k[1] == site and len(v) >= 4 and min(x["density"] for x in v) >= 0.6]
        if not cands:
            continue
        med = float(np.median([np.median([x["t_site"] for x in v]) for _k, v in cands]))
        spread = lambda v: max(x["t_site"] for x in v) - min(x["t_site"] for x in v)
        (rkey, _s), members = min(cands, key=lambda kv: abs(float(np.median([x["t_site"] for x in kv[1]])) - med) + 0.5 * spread(kv[1]))
        members = sorted(members, key=lambda x: x["t_site"])[:5]
        team_presets.append({
            "id": f"{mapname}-team-{site}", "title": f"Five-player hit on {site}", "site": site, "source": rkey,
            "executes": len(cands), "routes": [{"agent": m["agent"], **routes.route_from_path(walk, m["path"])} for m in members],
        })
    log(f"[{mapname}] team presets: " + "; ".join(f"{t['title']} ({t['executes']} real executes)" for t in team_presets))

    # library for "Improve this attack": diverse real routes per site (dates kept for honesty)
    rng = np.random.default_rng(7)
    lib = []
    by_site = defaultdict(list)
    for p in site_paths:
        if p["density"] >= 0.6:
            by_site[p["site"]].append(p)
    for site, lst in by_site.items():
        idx = rng.permutation(len(lst))[:400]
        for k in idx:
            p = lst[int(k)]
            rt = routes.route_from_path(walk, p["path"])
            if len(rt["points"]) < 2:
                continue
            lib.append({"site": site, "date": p["date"][:10], "team": p["team"], "arrive": round(p["t_site"], 1), **rt})
    log(f"[{mapname}] route library {len(lib)}")

    # per-team defensive rounds
    by_team = defaultdict(list)
    att_by_team = defaultdict(list)
    for r in rounds:
        by_team[r.defense_team].append(r)
        att_by_team[r.attack_team].append(r)
    teams = []
    for tid, rs in sorted(by_team.items(), key=lambda kv: -len(kv[1])):
        if len(rs) < MIN_TEAM_ROUNDS:
            continue
        rs.sort(key=lambda r: (r.date, r.n))
        meta = [round_meta(r, sites) for r in rs]
        arr = np.stack([encode_tracks(r, grid) for r in rs])
        (out / "teams" / f"{tid}.bin").write_bytes(arr.astype("<i2").tobytes())
        (out / "teams" / f"{tid}.json").write_text(json.dumps({"team": tid, "rounds": meta}, separators=(",", ":")))
        name = Counter(r.team_names.get(tid, "") for r in rs).most_common(1)[0][0]
        abil = scout.team_abilities(tid, rs, att_by_team.get(tid, []), names)
        fnd = scout.findings(name, rs, rounds, sites, names, abil, mapname)
        (out / "teams" / f"{tid}.scout.json").write_text(json.dumps({
            "team": tid, "name": name, "abilities": abil, "findings": fnd,
            "operator": scout.operator_profile(rs, names),
            "attackRounds": len(att_by_team.get(tid, [])), "defenseRounds": len(rs),
        }, separators=(",", ":")))
        teams.append({"id": tid, "name": name, "rounds": len(rs), "games": len({r.game_id for r in rs}),
                      "first": rs[0].date[:10], "last": rs[-1].date[:10],
                      "events": sorted({r.event.split(" - ")[0] for r in rs}),
                      "op": round(float(np.mean([r.has_operator("defender") for r in rs])), 3)})
    log(f"[{mapname}] wrote {len(teams)} teams")
    coach.build_coach(mapname, rounds, sites, names, [t["id"] for t in teams], out, grid, fine, log=log)

    league = {
        "defenseRounds": len(rounds),
        "games": len({r.game_id for r in rounds}),
        "opRate": round(float(np.mean([r.has_operator("defender") for r in rounds])), 3),
        "attackWin": round(float(np.mean([r.winner_side == "attacker" for r in rounds])), 3),
    }
    cfg = geo.CALLOUTS[mapname]
    mj = {
        "map": mapname,
        "built": time.strftime("%Y-%m-%d"),
        "grid": {"x0": grid.x0, "y0": grid.y0, "fine": geo.FINE, "cell": config.CELL, "nx": grid.nx, "ny": grid.ny,
                 "cnx": grid.cnx, "cny": grid.cny},
        "transform": {k: cfg[k] for k in ("xMultiplier", "yMultiplier", "xScalarToAdd", "yScalarToAdd")},
        "fine": b64bits(fine),
        "coarse": b64bits(coarse),
        "cells": int(cells.n),
        "nearest": base64.b64encode(cells.nearest.astype("<i2").ravel().tobytes()).decode(),
        "outline": geo.outline(grid, fine),
        "sites": sites,
        "siteCheck": P["site_report"],
        "callouts": names,
        "sight": {"shots": learned["shots"], "threshold": tau, "minRate": sight.MIN_RATE,
                  "exposureHours": round(learned["exposure_hours"]), "density": round(float(vis.mean()), 4)},
        "presets": presets,
        "teamPresets": team_presets,
        "library": lib,
        "teams": teams,
        "league": league,
        "track": {"step": TRACK_STEP, "n": N_TRACK, "unknown": UNKNOWN, "dead": DEAD},
        "cleaning": P["why"],
    }
    (out / "map.json").write_text(json.dumps(mj, separators=(",", ":")))
    log(f"[{mapname}] bundle written to {out} in {time.time() - t0:.0f}s")
    return mj
