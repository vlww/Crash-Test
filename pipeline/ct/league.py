"""League-wide Scout data from the per-team Scout files, plus which ultimates GRID never records.

    uv run python -m ct.league
"""

from __future__ import annotations

import gzip
import json
from collections import Counter, defaultdict

from . import config

ULTS = {  # ultimate ability IDs as GRID names them
    "astra": "astral-form", "breach": "rolling-thunder", "brimstone": "orbital-strike", "chamber": "tour-de-force",
    "clove": "not-dead-yet", "cypher": "neural-theft", "deadlock": "annihilation", "fade": "nightfall", "gekko": "thrash",
    "harbor": "reckoning", "iso": "kill-contract", "jett": "blade-storm", "kay/o": "null-cmd", "killjoy": "lockdown",
    "neon": "overdrive", "omen": "from-the-shadows", "phoenix": "run-it-back", "raze": "showstopper", "reyna": "empress",
    "sage": "resurrection", "skye": "seekers", "sova": "hunter's-fury", "tejo": "armageddon", "viper": "viper's-pit",
    "vyse": "steel-garden", "waylay": "convergent-paths", "yoru": "dimensional-drift",
}


def missing_ultimates() -> dict:
    """Agents whose ultimate never appears as an ability event in GRID, though they were played."""
    played = Counter()
    used = Counter()
    for p in sorted(config.SERIES_CACHE.glob("*.json.gz")):
        with gzip.open(p, "rt", encoding="utf-8") as f:
            rec = json.load(f)
        for g in rec["games"]:
            for r in g["rounds"]:
                agents = {pl["id"]: pl["agent"] for pl in r["players"]}
                for a in set(agents.values()):
                    played[a] += 1
                for a in r["abilities"]:
                    ag = agents.get(a["p"])
                    if ag and a.get("a") == ULTS.get(ag):
                        used[ag] += 1
    return {a: {"agentRounds": played[a], "ultEvents": used[a]} for a in sorted(played)}


def league(mapname: str) -> dict:
    """Trap and utility habits across every team on a map (defence)."""
    teams_dir = config.BUILD_DIR / mapname / "teams"
    traps = Counter()
    rounds_by_agent = Counter()
    for p in sorted(teams_dir.glob("*.scout.json")):
        d = json.loads(p.read_text())
        seen = defaultdict(set)
        for a in d["abilities"]:
            if a["side"] != "d":
                continue
            seen[a["agent"]].add(a["r"])
            if a["cat"] == "trap":
                traps[(a["agent"], a["ab"], a["at"], a["r"])] += 1
        for ag, rs in seen.items():
            rounds_by_agent[ag] += len(rs)
    per = Counter()
    for (ag, ab, at, _r) in traps:
        per[(ag, ab, at)] += 1
    top = [{"agent": ag, "ability": ab, "at": at, "rounds": n, "agentRounds": rounds_by_agent[ag]} for (ag, ab, at), n in per.most_common(12)]
    # league rates that every team's findings carry (the same for all teams on the map)
    sites: dict[str, dict] = {}
    op = None
    for p in sorted(teams_dir.glob("*.scout.json")):
        for f in json.loads(p.read_text())["findings"]:
            if f.get("league") is None:
                continue
            if f["kind"] in ("empty", "stack"):
                letter = f["text"].split(" site")[0].split()[-1]
                sites.setdefault(letter, {"letter": letter})[f["kind"]] = f["league"]
                sites[letter]["rounds"] = f["leagueN"]
            elif f["kind"] == "op" and op is None:
                op = {"rate": f["league"], "rounds": f["leagueN"]}
    return {"map": mapname, "traps": top, "sites": sorted(sites.values(), key=lambda x: x["letter"]), "operator": op}


def main():
    out = {"ultimates": missing_ultimates(), "maps": {m: league(m) for m in config.MAPS}}
    path = config.BUILD_DIR / "league.json"
    path.write_text(json.dumps(out))
    miss = [a for a, v in out["ultimates"].items() if v["ultEvents"] == 0 and v["agentRounds"] > 50]
    print("agents whose ultimate GRID never records:", miss)
    for m, v in out["maps"].items():
        print(m, [(t["agent"], t["ability"], t["at"], t["rounds"]) for t in v["traps"][:3]])


if __name__ == "__main__":
    main()
