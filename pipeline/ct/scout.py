"""Scout: where a team puts utility, how it uses the Operator, and data-backed findings.

Every finding carries its evidence (k of n rounds), the league rate on the same map, and how it
held up in the team's newer rounds (the newest third by date, never used to pick the finding).
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict

import numpy as np

from . import tracks

CATEGORY = {
    # placed traps and sensors
    "trapwire": "trap", "alarmbot": "trap", "turret": "trap", "nanoswarm": "trap", "shear": "trap",
    "razorvine": "trap", "trademark": "trap", "sonic-sensor": "trap",
    # information gathering
    "recon-bolt": "recon", "owl-drone": "recon", "haunt": "recon", "prowler": "recon", "trailblazer": "recon",
    "spycam": "recon", "stealth-drone": "recon", "seekers": "recon", "wingman": "recon",
    # vision blockers
    "dark-cover": "smoke", "nebula-dissipate": "smoke", "cyber-cage": "smoke", "cloudburst": "smoke",
    "poison-cloud": "smoke", "toxic-screen": "smoke", "ruse": "smoke", "sky-smoke": "smoke", "cove": "smoke",
    "high-tide": "smoke",
    # slowing or blocking a push
    "slow-orb": "stall", "barrier-orb": "stall", "snake-bite": "stall", "gravnet": "stall", "barrier-mesh": "stall",
    "aftershock": "stall", "fault-line": "stall", "mosh-pit": "stall", "molly": "stall", "incendiary": "stall",
    "paint-shells": "stall", "gravity-well": "stall", "nova-pulse": "stall", "special-delivery": "stall",
    # blinds
    "flashpoint": "flash", "paranoia": "flash", "blindside": "flash", "curveball": "flash", "guiding-light": "flash",
    "dizzy": "flash", "arc-rose": "flash", "leer": "flash", "flash-drive": "flash", "refract": "flash",
}
CATEGORY_LABEL = {"trap": "Traps", "recon": "Recon", "smoke": "Smokes", "stall": "Stalls", "flash": "Flashes"}
TRAP_NAMES = {"trapwire": "trapwire", "alarmbot": "alarm bot", "turret": "turret", "nanoswarm": "nanoswarm",
              "shear": "Shear wall", "razorvine": "Razorvine", "trademark": "Trademark trip", "sonic-sensor": "sonic sensor"}


def nearest_callout(callouts, x, y):
    return min(callouts, key=lambda c: (c["x"] - x) ** 2 + (c["y"] - y) ** 2)


def spawn_point(callouts, side):
    want = "Defender Side" if side == "defender" else "Attacker Side"
    for c in callouts:
        if c["super"] == want and c["region"] == "Spawn":
            return c["x"], c["y"]
    return None


def team_abilities(team_id, def_rounds, att_rounds, callouts):
    """Every cast by this team's players on this map, both sides."""
    out = []
    for side, rounds in (("d", def_rounds), ("a", att_rounds)):
        for r in rounds:
            mine = {p.id: p for p in r.players if p.team == team_id}
            for a in r.abilities:
                p = mine.get(a["p"])
                if p is None or a.get("x") is None or a.get("a") is None:
                    continue
                cat = CATEGORY.get(a["a"])
                if cat is None:
                    continue
                c = nearest_callout(callouts, a["x"], a["y"])
                out.append({
                    "r": r.key, "side": side, "date": r.date[:10], "patch": r.patch, "player": p.name, "agent": p.agent,
                    "ab": a["a"], "cat": cat, "t": round(a["t"], 1), "x": round(a["x"]), "y": round(a["y"]),
                    "vx": a.get("vx"), "vy": a.get("vy"), "at": c["name"], "est": a.get("src") is None,
                })
    return out


_CACHE: dict = {}


def defender_layout(r, sites, t: float, radius: float = 2600.0) -> Counter:
    """How many defenders were near each site at time t (others count as 'elsewhere')."""
    key = ("lay", r.key, t)
    if key in _CACHE:
        return _CACHE[key]
    out = Counter()
    _CACHE[key] = out
    for p in r.side_players("defender"):
        pos = tracks.position_at(p.samples, t, 4.0)
        if p.death is not None and p.death <= t:
            continue
        if not pos:
            out["?"] += 1
            continue
        best, bd = None, 1e18
        for s in sites:
            d = math.hypot(pos[0] - s["center"][0], pos[1] - s["center"][1])
            if d < bd:
                best, bd = s["letter"], d
        out[best if bd <= radius else "elsewhere"] += 1
    return out


def forward_early(r, callouts, t_max: float = 18.0) -> bool:
    """A defender stood closer to the attackers' spawn than to their own before t_max."""
    key = ("fwd", r.key, t_max)
    if key not in _CACHE:
        _CACHE[key] = _forward_early(r, callouts, t_max)
    return _CACHE[key]


def _forward_early(r, callouts, t_max):
    a = spawn_point(callouts, "attacker")
    d = spawn_point(callouts, "defender")
    if not a or not d:
        return False
    for p in r.side_players("defender"):
        for t, x, y in p.samples:
            if t > t_max:
                break
            if math.hypot(x - a[0], y - a[1]) < math.hypot(x - d[0], y - d[1]):
                return True
    return False


def op_info(r, callouts, t: float = 15.0):
    """Who held the Operator on defence and where they stood at t."""
    key = ("op", r.key, t)
    if key not in _CACHE:
        _CACHE[key] = _op_info(r, callouts, t)
    return _CACHE[key]


def _op_info(r, callouts, t):
    for p in r.side_players("defender"):
        has = "operator" in p.weapons or any(it == "operator" for _t, it in p.pickups)
        if not has:
            continue
        pos = tracks.position_at(p.samples, t, 4.0)
        dspawn = spawn_point(callouts, "defender")
        fwd = None
        spot = None
        if pos and (p.death is None or p.death > t):
            spot = nearest_callout(callouts, pos[0], pos[1])["name"]
            if dspawn:
                fwd = round(math.hypot(pos[0] - dspawn[0], pos[1] - dspawn[1]) / 100)
        return {"player": p.name, "spot": spot, "forward_m": fwd}
    return None


def _split(rounds):
    rs = sorted(rounds, key=lambda r: (r.date, r.n))
    k = int(len(rs) * 2 / 3)
    while 0 < k < len(rs) and rs[k].game_id == rs[k - 1].game_id:
        k += 1
    return rs[:k], rs[k:]


def _rate(rounds, pred):
    n = len(rounds)
    k = sum(1 for r in rounds if pred(r))
    return k, n


def findings(team_name, def_rounds, league_rounds, sites, callouts, abilities, mapname):
    """Candidate findings with evidence, league comparison and a later-match check; strongest first."""
    out = []
    if len(def_rounds) < 12:
        return out
    old, new = _split(def_rounds)

    def add(kind, text, pred, league_pred=None, send=None, detail=None):
        k, n = _rate(def_rounds, pred)
        lk, ln = _rate(league_rounds, league_pred or pred)
        ko, no = _rate(old, pred)
        kn, nn = _rate(new, pred)
        rate = k / n if n else 0
        lrate = lk / ln if ln else 0
        orate = ko / no if no else 0
        nrate = kn / nn if nn else None
        held = None
        if nn >= 5 and no >= 5:
            # holds if the newer rounds still sit on the same side of the league rate, at least 5 points away
            held = (nrate - lrate) * (orate - lrate) > 0 and abs(nrate - lrate) >= 0.05
        lift = rate - lrate
        score = abs(lift) * math.sqrt(n) * (1.25 if held else 0.7 if held is False else 1.0)
        out.append({
            "kind": kind, "text": text.format(team=team_name), "k": k, "n": n, "rate": round(rate, 3),
            "league": round(lrate, 3), "leagueN": ln, "older": [ko, no], "newer": [kn, nn], "held": held,
            "small": n < 20, "score": round(score, 3), "send": send, "detail": detail,
            "keys": [r.key for r in def_rounds if pred(r)],
        })

    # 1. stacks: three or more defenders near one site at 0:20
    for s in sites:
        L = s["letter"]
        add("stack", f"{{team}} had 3 or more players near {L} site at 0:20",
            lambda r, L=L: defender_layout(r, sites, 20.0)[L] >= 3,
            send={"label": f"rounds where they stacked {L}"})
    # 2. light sites: nobody near a site at 0:20
    for s in sites:
        L = s["letter"]
        add("empty", f"{{team}} left {L} site with nobody near it at 0:20",
            lambda r, L=L: defender_layout(r, sites, 20.0)[L] == 0,
            send={"label": f"rounds with {L} left open"})
    # 3. early aggression
    add("aggr", "{team} sent a defender past the middle of the map in the first 18 seconds",
        lambda r: forward_early(r, callouts), send={"label": "rounds with an early push"})
    # 4. Operator
    add("op", "{team} had an Operator on defence", lambda r: r.has_operator("defender"),
        send={"label": "Operator rounds", "operatorOnly": True})
    ops = [op_info(r, callouts) for r in def_rounds if r.has_operator("defender")]
    holders = Counter(o["player"] for o in ops if o)
    if holders:
        who, cnt = holders.most_common(1)[0]
        spots = Counter(o["spot"] for o in ops if o and o["player"] == who and o["spot"])
        if spots:
            spot, sc = spots.most_common(1)[0]
            add("opspot", f"{who} held the Operator at {spot} at 0:15",
                lambda r, who=who, spot=spot: (lambda o: bool(o) and o["player"] == who and o["spot"] == spot)(op_info(r, callouts)),
                league_pred=lambda r, spot=spot: (lambda o: bool(o) and o["spot"] == spot)(op_info(r, callouts)),
                send={"label": f"rounds with the Operator at {spot}"},
                detail={"holder": who, "rounds": cnt})
    # 5. traps: the most repeated trap spots
    trap_rounds = defaultdict(set)
    for a in abilities:
        if a["side"] == "d" and a["cat"] == "trap":
            trap_rounds[(a["agent"], a["ab"], a["at"])].add(a["r"])
    for (agent, ab, at), keys in sorted(trap_rounds.items(), key=lambda kv: -len(kv[1]))[:3]:
        if len(keys) < 6:
            continue
        agent_rounds = [r for r in def_rounds if any(p.agent == agent for p in r.side_players("defender"))]
        if len(agent_rounds) < 8:
            continue
        nm = TRAP_NAMES.get(ab, ab)
        pred = lambda r, keys=keys: r.key in keys
        k, n = len([r for r in agent_rounds if pred(r)]), len(agent_rounds)
        ao, an = _split(agent_rounds)
        ko, no = _rate(ao, pred)
        kn, nn = _rate(an, pred)
        out.append({
            "kind": "trap", "text": f"Their {agent.capitalize()} placed a {nm} from {at}", "k": k, "n": n,
            "rate": round(k / n, 3), "league": None, "leagueN": 0, "older": [ko, no], "newer": [kn, nn],
            "held": (kn / nn >= 0.5 * (ko / no)) if nn >= 5 and no >= 5 and ko else None, "small": n < 20,
            "score": round((k / n) * math.sqrt(n) * 0.9, 3), "send": {"label": f"rounds with the {nm} at {at}"},
            "detail": {"agent": agent, "ability": ab, "at": at}, "keys": sorted(keys),
        })
    out.sort(key=lambda f: -f["score"])
    return out


def operator_profile(def_rounds, callouts):
    rows = []
    times = (5.0, 15.0, 30.0, 45.0)
    for r in def_rounds:
        if not r.has_operator("defender"):
            continue
        row = {"r": r.key, "date": r.date[:10]}
        for t in times:
            o = op_info(r, callouts, t)
            row[str(int(t))] = [o["spot"], o["forward_m"]] if o and o["spot"] else None
        o = op_info(r, callouts, 15.0)
        row["player"] = o["player"] if o else None
        rows.append(row)
    return rows
