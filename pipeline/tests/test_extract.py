"""Pipeline correctness on small synthetic feeds (no match data)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from compression import zstd

from ct.extract import extract_series, load_games_meta

T0 = "2026-01-01T12:00:"


def ts(sec: float) -> str:
    m, s = divmod(sec, 60)
    return f"2026-01-01T12:{int(m):02d}:{s:06.3f}Z"


class Feed:
    def __init__(self):
        self.lines = []
        self.seq = 0
        self.n = 0

    def ev(self, t, type_, actor=None, target=None, ss=None, full=False):
        self.seq += 1
        self.n += 1
        e = {"id": f"e{self.n}", "type": type_, "actor": actor or {}, "action": type_.split("-")[1],
             "target": target or {}, "seriesState": ss or {}, "includesFullState": full}
        self.lines.append({"id": f"env{self.seq}", "occurredAt": ts(t), "seriesId": "1", "sequenceNumber": self.seq, "events": [e]})
        return e

    def write(self, root: Path):
        (root / "val").mkdir(parents=True)
        with zstd.open(root / "val" / "events_1_grid.jsonl.zst", "wt", encoding="utf-8") as f:
            for l in self.lines:
                f.write(json.dumps(l) + "\n")


def players(team, side, base_x, alive=True):
    return [{"id": f"{team}{k}", "name": f"{team}{k}", "character": {"id": "omen"}, "position": {"x": base_x + k * 100, "y": 0},
             "alive": alive, "inventory": {"items": [{"id": "vandal"}] + ([{"id": "operator"}] if k == 0 and side == "defender" else [])}}
            for k in range(5)]


def game_state(gid, n, side_a, side_b, finished=False):
    return {"games": [{"id": gid, "started": True, "finished": finished, "map": {"name": "haven"},
                       "segments": [{"type": "round", "sequenceNumber": i + 1} for i in range(n)],
                       "teams": [{"id": "A", "name": "Alpha", "side": side_a, "players": players("a", side_a, 1000)},
                                 {"id": "B", "name": "Beta", "side": side_b, "players": players("b", side_b, 5000)}]}]}


def partial(gid, pos):
    """A partial state carrying positions: pos = {player_id: (x, y)}."""
    teams = {}
    for pid, (x, y) in pos.items():
        teams.setdefault(pid[0].upper(), []).append({"id": pid, "position": {"x": x, "y": y}})
    return {"games": [{"id": gid, "teams": [{"id": k, "players": v} for k, v in teams.items()]}]}


def kill(f, t, gid, killer, victim, kpos, vpos, weapon="vandal"):
    return f.ev(t, "player-killed-player",
                actor={"type": "player", "id": killer, "state": {"game": {"position": {"x": kpos[0], "y": kpos[1]}}},
                       "stateDelta": {"round": {"weaponKills": {weapon: 1}}}},
                target={"type": "player", "id": victim, "state": {"game": {"position": {"x": vpos[0], "y": vpos[1]}}}},
                ss=partial(gid, {killer: kpos, victim: vpos}))


@pytest.fixture
def feed_dir(tmp_path):
    f = Feed()
    f.ev(0, "grid-started-feed")
    # a game that gets rolled back entirely
    f.ev(1, "series-started-game", target={"type": "game", "id": "g0"}, ss={"games": [{"id": "g0"}]})
    f.ev(2, "series-!started-game", target={"type": "game", "id": "g0"}, ss={"games": [{"id": "g0"}]})
    f.ev(3, "series-started-game", target={"type": "game", "id": "g1"}, ss={"games": [{"id": "g1"}]})
    # round 1: A attacks
    f.ev(10, "round-ended-freezetime", ss=game_state("g1", 1, "attacker", "defender"), full=True)
    f.ev(12, "player-used-ability", actor={"type": "player", "id": "a0"}, target={"type": "ability", "id": "x"},
         ss=partial("g1", {"a0": (1100, 50), "b0": (5100, 40)}))
    kill(f, 15, "g1", "b0", "a0", (5000, 0), (1500, 0))
    # a position for a0 after death must be dropped
    f.ev(16, "player-used-ability", actor={"type": "player", "id": "b1"}, target={"type": "ability", "id": "y"},
         ss=partial("g1", {"a0": (9999, 9999), "b1": (5200, 10)}))
    f.ev(30, "team-won-round", actor={"type": "team", "id": "B"}, ss={"games": [{"id": "g1"}]})
    f.ev(31, "game-ended-round", ss={"games": [{"id": "g1"}]})
    # round 2: half time swap, A defends
    f.ev(60, "round-ended-freezetime", ss=game_state("g1", 2, "defender", "attacker"), full=True)
    kill(f, 70, "g1", "a1", "b2", (1200, 0), (4000, 0))
    # an undo burst: a wrong kill and a wrong round start get reversed
    kill(f, 71, "g1", "b3", "a4", (4100, 0), (1300, 0))
    f.ev(72, "player-!killed-player", actor={"type": "player", "id": "b3"}, target={"type": "player", "id": "a4"},
         ss={"games": [{"id": "g1"}]})
    f.ev(80, "team-won-round", actor={"type": "team", "id": "A"}, ss={"games": [{"id": "g1"}]})
    f.ev(81, "game-ended-round", ss={"games": [{"id": "g1"}]})
    # round 3 starts and is rolled back
    f.ev(100, "round-ended-freezetime", ss=game_state("g1", 3, "defender", "attacker"), full=True)
    f.ev(101, "round-!ended-freezetime", ss={"games": [{"id": "g1"}]})
    f.ev(200, "grid-ended-feed")
    f.write(tmp_path)
    (tmp_path / "meta").mkdir()
    (tmp_path / "meta" / "games.csv").write_text(
        "title,series_id,game_id,game_number,map,patch,started_at,finished,winner_team_id,team1_id,team1_name,team1_side,team1_score,"
        "team2_id,team2_name,team2_side,team2_score,session,session_valid\n"
        "val,1,g1,1,haven,10.0,2026-01-01T12:00:03Z,True,A,A,Alpha,attacker,1,B,Beta,defender,1,1,True\n")
    return tmp_path


def run(feed_dir):
    return extract_series("1", data_dir=feed_dir, games_meta=load_games_meta(feed_dir))


def test_rolled_back_game_and_round_are_dropped(feed_dir):
    rec = run(feed_dir)
    assert [g["game_id"] for g in rec["games"]] == ["g1"]
    assert [r["n"] for r in rec["games"][0]["rounds"]] == [1, 2]
    assert rec["stats"]["rolled_back_games"] == 1


def test_sides_come_from_state_and_swap(feed_dir):
    r1, r2 = run(feed_dir)["games"][0]["rounds"]
    side = lambda r, pid: next(p["side"] for p in r["players"] if p["id"] == pid)
    assert side(r1, "a0") == "attacker" and side(r1, "b0") == "defender"
    assert side(r2, "a0") == "defender" and side(r2, "b0") == "attacker"
    assert r1["winner_side"] == "defender" and r2["winner_side"] == "defender"


def test_undone_kill_is_removed(feed_dir):
    r2 = run(feed_dir)["games"][0]["rounds"][1]
    assert [(k[1], k[2]) for k in r2["kills"]] == [("a1", "b2")]
    a4 = next(p for p in r2["players"] if p["id"] == "a4")
    assert a4["dead"] == []


def test_time_zero_and_death(feed_dir):
    r1 = run(feed_dir)["games"][0]["rounds"][0]
    a0 = next(p for p in r1["players"] if p["id"] == "a0")
    assert a0["s"][0][0] == 0.0  # freeze-time end is time zero
    assert a0["dead"][0][0] == pytest.approx(5.0)
    assert all(s[0] <= 5.0 + 1e-6 for s in a0["s"])  # no samples after death
    assert r1["kills"][0][:3] == [pytest.approx(5.0), "b0", "a0"]
    assert r1["kills"][0][7] == "vandal"
    b0 = next(p for p in r1["players"] if p["id"] == "b0")
    assert "operator" in b0["weapons"]


def test_duplicate_round_start_is_deduplicated(feed_dir, tmp_path_factory):
    # write the same round-ended-freezetime twice at the same moment
    f_lines = [json.loads(l) for l in zstd.open(feed_dir / "val" / "events_1_grid.jsonl.zst", "rt", encoding="utf-8")]
    dup = next(l for l in f_lines if l["events"][0]["type"] == "round-ended-freezetime")
    i = f_lines.index(dup)
    copy = json.loads(json.dumps(dup))
    copy["events"][0]["id"] = "dup"
    f_lines.insert(i + 1, copy)
    with zstd.open(feed_dir / "val" / "events_1_grid.jsonl.zst", "wt", encoding="utf-8") as f:
        for l in f_lines:
            f.write(json.dumps(l) + "\n")
    rec = run(feed_dir)
    assert [r["n"] for r in rec["games"][0]["rounds"]] == [1, 2]
    assert rec["stats"]["dup_round"] == 1


def test_off_map_fraction():
    from ct import geo

    grid = geo.Grid(0.0, 0.0, 30, 30)
    mask = np.zeros((30, 30), dtype=bool)
    mask[5:25, 5:25] = True

    class P:
        def __init__(self, xy):
            self.samples = np.array([[0, x, y] for x, y in xy], dtype=float)

    class R:
        def __init__(self, xy):
            self.players = [P(xy)]

    on = R([(500, 500), (700, 900), (1000, 1000)])
    off = R([(500, 500), (-40000, 3000), (-41000, 3100)])
    assert geo.round_on_map_fraction(grid, mask, on) == 1.0
    assert geo.round_on_map_fraction(grid, mask, off) < 0.5
