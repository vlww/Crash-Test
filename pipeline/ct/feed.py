"""Read a GRID feed and replay it with undo events applied.

GRID undoes an event by sending the same type with `!` before the action
(`player-killed-player` -> `player-!killed-player`). Undo bursts arrive newest-first,
so the feed behaves like a stack. We keep a light record per event and, for every
undo, remove the most recent surviving event of the matching type in the same game.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

try:  # Python 3.14+
    from compression import zstd as _zstd

    def _open(path: Path):
        return _zstd.open(path, "rt", encoding="utf-8")
except ImportError:  # pragma: no cover
    import zstandard as _zstd  # type: ignore

    def _open(path: Path):
        return _zstd.open(path, "rt", encoding="utf-8")


def iter_jsonl_zst(path: Path) -> Iterator[dict]:
    with _open(path) as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def parse_time(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def base_type(t: str) -> tuple[str, bool]:
    """Return (type without the undo marker, is_undo)."""
    parts = t.split("-", 2)
    if len(parts) == 3 and parts[1].startswith("!"):
        return f"{parts[0]}-{parts[1][1:]}-{parts[2]}", True
    return t, False


@dataclass
class Ev:
    """One surviving event, reduced to what the pipeline needs."""

    ids: tuple
    seq: int
    t: float
    type: str
    id: str
    game_id: str | None
    event: dict  # the raw event (kept only for the types we use)
    positions: dict[str, tuple[float, float]] = field(default_factory=dict)


@dataclass
class ReplayStats:
    events: int = 0
    undos: int = 0
    undo_exact: int = 0
    undo_type_only: int = 0
    undo_unmatched: int = 0
    rolled_back_games: set[str] = field(default_factory=set)
    sessions: int = 0


KEEP_RAW = {
    "round-ended-freezetime",
    "team-won-round",
    "game-ended-round",
    "player-killed-player",
    "player-teamkilled-player",
    "player-selfkilled-player",
    "player-damaged-player",
    "player-completed-plantBomb",
    "player-completed-defuseBomb",
    "player-completed-explodeBomb",
    "player-used-ability",
    "player-pickedUp-item",
    "player-dropped-item",
    "player-revived-player",
    "player-selfrevived-player",
}


def _game_of(ev: dict) -> str | None:
    ss = ev.get("seriesState") or {}
    games = ss.get("games") or []
    if games:
        return games[-1].get("id")
    tgt = ev.get("target") or {}
    if tgt.get("type") == "game":
        return tgt.get("id")
    return None


def _positions_of(ev: dict, game_id: str | None) -> dict[str, tuple[float, float]]:
    out: dict[str, tuple[float, float]] = {}
    ss = ev.get("seriesState") or {}
    for g in ss.get("games") or []:
        if game_id is not None and g.get("id") != game_id:
            continue
        for tm in g.get("teams") or []:
            for p in tm.get("players") or []:
                pos = p.get("position")
                if pos and "x" in pos and "y" in pos:
                    out[str(p["id"])] = (float(pos["x"]), float(pos["y"]))
    for side in ("actor", "target"):
        node = ev.get(side) or {}
        if node.get("type") != "player":
            continue
        pos = ((node.get("state") or {}).get("game") or {}).get("position")
        if pos and "x" in pos:
            out[str(node["id"])] = (float(pos["x"]), float(pos["y"]))
    return out


def replay(path: Path) -> tuple[list[Ev], ReplayStats]:
    """Return surviving events in feed order, with undos applied."""
    stats = ReplayStats()
    stack: list[Ev | None] = []
    # index of surviving events by (base type, game) for fast undo lookup
    by_key: dict[tuple[str, str | None], list[int]] = {}
    seq = 0
    for env in iter_jsonl_zst(path):
        t = parse_time(env["occurredAt"])
        for ev in env.get("events") or []:
            seq += 1
            stats.events += 1
            ty = ev.get("type", "")
            if ty == "grid-started-feed":
                stats.sessions += 1
            base, undo = base_type(ty)
            gid = _game_of(ev)
            if undo:
                stats.undos += 1
                if base == "series-started-game":
                    tgt = (ev.get("target") or {}).get("id")
                    if tgt:
                        stats.rolled_back_games.add(tgt)
                key = (base, gid)
                cands = by_key.get(key)
                if not cands:
                    for (b, _g), lst in by_key.items():
                        if b == base and lst:
                            cands = lst
                            break
                if not cands:
                    stats.undo_unmatched += 1
                    continue
                want = _ids(ev)
                pos = None
                for k in range(len(cands) - 1, max(-1, len(cands) - 200), -1):
                    if _ids_of_rec(stack[cands[k]]) == want:
                        pos = k
                        break
                if pos is None:
                    stats.undo_type_only += 1
                    pos = len(cands) - 1
                else:
                    stats.undo_exact += 1
                idx = cands.pop(pos)
                stack[idx] = None
                continue
            rec = Ev(
                ids=_ids(ev),
                seq=seq,
                t=t,
                type=ty,
                id=ev.get("id", ""),
                game_id=gid,
                event=ev if ty in KEEP_RAW else {},
                positions=_positions_of(ev, gid),
            )
            by_key.setdefault((ty, gid), []).append(len(stack))
            stack.append(rec)
    events = [e for e in stack if e is not None]
    if stats.rolled_back_games:
        events = [e for e in events if e.game_id not in stats.rolled_back_games]
    return events, stats


def _ids(ev: dict) -> tuple:
    a = ev.get("actor") or {}
    t = ev.get("target") or {}
    return (str(a.get("id")), str(t.get("id")))


def _ids_of_rec(rec: "Ev | None") -> tuple | None:
    return rec.ids if rec is not None else None
