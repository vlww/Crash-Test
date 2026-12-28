"""Build the synthetic contact fixture shared by the Python and TypeScript tests.

    uv run python tests/make_contact_fixture.py

Everything here is made up: a 12 x 10 cell grid, random sightlines, random defender tracks
and attacker paths. No match data is involved.
"""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ct import contact  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "contact_cases.json"


def build(seed: int = 3) -> dict:
    rng = np.random.default_rng(seed)
    grid = {"x0": -900.0, "y0": 300.0, "cell": 150.0, "cnx": 12, "cny": 10}
    walk = rng.random((12, 10)) > 0.15
    index = -np.ones((12, 10), dtype=np.int64)
    ii, jj = np.nonzero(walk)
    index[ii, jj] = np.arange(len(ii))
    N = len(ii)
    # nearest: walkable cells map to themselves, others to a random walkable neighbour or -1
    nearest = index.copy()
    for i in range(12):
        for j in range(10):
            if index[i, j] < 0:
                nb = [index[a, b] for a in range(max(0, i - 1), min(12, i + 2)) for b in range(max(0, j - 1), min(10, j + 2)) if index[a, b] >= 0]
                nearest[i, j] = nb[0] if nb and rng.random() < 0.7 else -1
    vis_bool = rng.random((N, N)) < 0.012
    vis_bool = vis_bool | vis_bool.T
    np.fill_diagonal(vis_bool, True)
    words = (N + 31) // 32
    vis = np.zeros((N, words), dtype=np.uint32)
    for a in range(N):
        for b in range(N):
            if vis_bool[a, b]:
                vis[a, b >> 5] |= np.uint32(1 << (b & 31))
    R, n = 14, 80  # rounds, track steps (0.5 s each -> 40 s)
    tracks = np.zeros((R, 10, n, 2), dtype=np.int16)
    span_x, span_y = grid["cnx"] * 150, grid["cny"] * 150
    for r in range(R):
        for p in range(10):
            x = rng.uniform(0, span_x)
            y = rng.uniform(0, span_y)
            for s in range(n):
                x = float(np.clip(x + rng.normal(0, 60), 0, span_x - 1))
                y = float(np.clip(y + rng.normal(0, 60), 0, span_y - 1))
                tracks[r, p, s] = [round(x / 10), round(y / 10)]
            # unknown stretches and deaths
            if rng.random() < 0.8:
                a = int(rng.integers(0, n - 10))
                tracks[r, p, a: a + int(rng.integers(4, 40))] = -32768
            if rng.random() < 0.4:
                tracks[r, p, int(rng.integers(5, n)):] = -32767
    round_ends = [float(rng.uniform(20, 40)) for _ in range(R)]
    cases = []
    for c in range(10):
        n_routes = 1 if c < 7 else 2
        routes = []
        for _q in range(n_routes):
            steps = int(rng.integers(30, 120))
            x0, y0 = grid["x0"] + rng.uniform(0, span_x), grid["y0"] + rng.uniform(0, span_y)
            ang = rng.uniform(0, 2 * np.pi)
            pts = []
            for _k in range(steps):
                ang += rng.normal(0, 0.15)
                x0 = float(np.clip(x0 + np.cos(ang) * 135, grid["x0"] - 100, grid["x0"] + span_x + 100))
                y0 = float(np.clip(y0 + np.sin(ang) * 135, grid["y0"] - 100, grid["y0"] + span_y + 100))
                pts.append([round(x0, 2), round(y0, 2)])
            routes.append(pts)
        smokes = []
        if c % 3 == 1:
            for _s in range(int(rng.integers(1, 3))):
                t0 = float(rng.uniform(0, 15))
                sx = grid["x0"] + float(rng.uniform(0, span_x))
                sy = grid["y0"] + float(rng.uniform(0, span_y))
                smokes.append({"id": f"s{_s}", "x": sx, "y": sy, "r": 420.0, "t0": t0, "t1": t0 + 15})
        route_ends = [(len(rt) - 1) * contact.STEP for rt in routes]
        expected = []
        rts = [np.asarray(rt, dtype=np.float32) for rt in routes]
        for r in range(R):
            o, k, d, q, c = contact.simulate_round(grid, nearest.ravel(), vis, tracks, r, round_ends[r], rts, route_ends, smokes)
            expected.append({"outcome": o, "step": k, "defender": d, "route": q, "censor": c})
        cases.append({"routes": routes, "routeEnds": route_ends, "smokes": smokes, "expected": expected})
    return {
        "note": "Synthetic data for Python/TypeScript parity tests. Not match data.",
        "grid": grid,
        "cells": int(N),
        "words": int(words),
        "nearest": nearest.ravel().astype(int).tolist(),
        "vis": base64.b64encode(vis.astype("<u4").tobytes()).decode(),
        "tracks": base64.b64encode(tracks.astype("<i2").tobytes()).decode(),
        "rounds": R,
        "trackSteps": n,
        "roundEnds": round_ends,
        "cases": cases,
    }


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fx = build()
    OUT.write_text(json.dumps(fx))
    outs = [e["outcome"] for c in fx["cases"] for e in c["expected"]]
    print(f"wrote {OUT}: {len(fx['cases'])} cases, outcomes {dict((o, outs.count(o)) for o in set(outs))}")
