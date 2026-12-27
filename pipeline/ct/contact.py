"""Reference implementation of the contact rule (must match web/src/engine/contact.ts).

Inputs use the browser bundle's formats:
  vis      (N, words) uint32 rows: bit (b & 31) of word (b >> 5) in row a means a sees b
  nearest  (cnx * cny) int16: coarse cell -> walkable cell index or -1
  tracks   (rounds, 10, n, 2) int16 decimetres from the grid origin; defenders are players 0..4
  routes   list of (steps, 2) float32 attacker positions every STEP seconds
"""

from __future__ import annotations

import math

import numpy as np

STEP = 0.25


def cell_at(grid: dict, nearest: np.ndarray, x: float, y: float) -> int:
    i = math.floor((x - grid["x0"]) / grid["cell"])
    j = math.floor((y - grid["y0"]) / grid["cell"])
    if i < 0 or j < 0 or i >= grid["cnx"] or j >= grid["cny"]:
        return -1
    return int(nearest[i * grid["cny"] + j])


def vis_bit(vis: np.ndarray, a: int, b: int) -> bool:
    return bool((int(vis[a, b >> 5]) >> (b & 31)) & 1)


def seg_hits_circle(ax, ay, bx, by, cx, cy, r) -> bool:
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = ((cx - ax) * dx + (cy - ay) * dy) / L2 if L2 > 0 else 0.0
    t = min(1.0, max(0.0, t))
    px, py = ax + dx * t - cx, ay + dy * t - cy
    return px * px + py * py < r * r


def simulate_round(grid, nearest, vis, tracks, r, round_end, routes, route_ends, smokes,
                   track_step=0.5, unknown=-32768, dead=-32767):
    """Returns (outcome, step, defender, route)."""
    n = tracks.shape[2]
    ratio = track_step / STEP
    cells = [[cell_at(grid, nearest, float(p[0]), float(p[1])) for p in rt] for rt in routes]
    max_steps = max(len(rt) for rt in routes)
    for k in range(max_steps):
        t = k * STEP
        if t > round_end:
            break
        s = int(math.floor(k / ratio))
        if s >= n:
            break
        for q, rt in enumerate(routes):
            if k >= len(rt):
                continue
            ca = cells[q][k]
            if ca < 0:
                continue
            for d in range(5):
                xv, yv = int(tracks[r, d, s, 0]), int(tracks[r, d, s, 1])
                if xv in (unknown, dead):
                    continue
                dx = grid["x0"] + xv * 10
                dy = grid["y0"] + yv * 10
                cd = cell_at(grid, nearest, dx, dy)
                if cd < 0 or not vis_bit(vis, ca, cd):
                    continue
                ax, ay = float(rt[k][0]), float(rt[k][1])
                if any(sm["t0"] <= t < sm["t1"] and seg_hits_circle(ax, ay, dx, dy, sm["x"], sm["y"], sm["r"]) for sm in smokes):
                    continue
                return "crash", k, d, q
    return ("short" if max(route_ends) > round_end else "clean"), -1, -1, -1
