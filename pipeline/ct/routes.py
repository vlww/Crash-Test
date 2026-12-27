"""Real attacker routes: matched onto walkable ground, named by callouts, grouped into presets."""

from __future__ import annotations

import heapq
import math
from collections import Counter, defaultdict

import numpy as np

from . import config
from .geo import FINE, Grid

SQ2 = math.sqrt(2.0)


class Walk:
    """A* and straight-line checks on the fine walkable grid."""

    def __init__(self, grid: Grid, fine: np.ndarray):
        self.grid = grid
        self.fine = fine
        self.nx, self.ny = fine.shape
        from scipy import ndimage

        d, (ni, nj) = ndimage.distance_transform_edt(~fine, return_indices=True)
        self.snap_i, self.snap_j, self.snap_d = ni, nj, d

    def snap(self, x: float, y: float) -> tuple[int, int]:
        i, j = self.grid.fine_idx(x, y)
        i = int(np.clip(i, 0, self.nx - 1))
        j = int(np.clip(j, 0, self.ny - 1))
        return int(self.snap_i[i, j]), int(self.snap_j[i, j])

    def astar(self, a: tuple[int, int], b: tuple[int, int], max_expand: int = 200000) -> list[tuple[int, int]] | None:
        if a == b:
            return [a]
        fine, nx, ny = self.fine, self.nx, self.ny
        bi, bj = b
        g = {a: 0.0}
        prev = {}
        h0 = _octile(a, b)
        pq = [(h0, 0.0, a)]
        n = 0
        while pq:
            f, gc, cur = heapq.heappop(pq)
            if cur == b:
                path = [cur]
                while cur in prev:
                    cur = prev[cur]
                    path.append(cur)
                return path[::-1]
            if gc > g.get(cur, math.inf):
                continue
            n += 1
            if n > max_expand:
                return None
            ci, cj = cur
            for di, dj, cost in _NEIGH:
                ni, nj = ci + di, cj + dj
                if ni < 0 or nj < 0 or ni >= nx or nj >= ny or not fine[ni, nj]:
                    continue
                if di and dj and (not fine[ci + di, cj] or not fine[ci, cj + dj]):
                    continue
                ng = gc + cost
                if ng < g.get((ni, nj), math.inf):
                    g[(ni, nj)] = ng
                    prev[(ni, nj)] = cur
                    heapq.heappush(pq, (ng + _octile((ni, nj), b), ng, (ni, nj)))
        return None

    def clear(self, x0, y0, x1, y1, step: float = 20.0) -> bool:
        L = math.hypot(x1 - x0, y1 - y0)
        m = max(2, int(L / step) + 1)
        f = np.linspace(0, 1, m)
        i, j = self.grid.fine_idx(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f)
        if (i < 0).any() or (j < 0).any() or (i >= self.nx).any() or (j >= self.ny).any():
            return False
        return bool(self.fine[i, j].all())

    def cells_to_xy(self, cells) -> np.ndarray:
        ij = np.asarray(cells)
        x, y = self.grid.fine_center(ij[:, 0], ij[:, 1])
        return np.stack([x, y], axis=1)

    def pull(self, pts: np.ndarray) -> np.ndarray:
        """String pulling: drop intermediate points while the straight line stays walkable."""
        if len(pts) <= 2:
            return pts
        out = [pts[0]]
        i = 0
        while i < len(pts) - 1:
            j = len(pts) - 1
            while j > i + 1 and not self.clear(*pts[i], *pts[j]):
                j -= 1
            out.append(pts[j])
            i = j
        return np.asarray(out)


_NEIGH = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, SQ2), (1, -1, SQ2), (-1, 1, SQ2), (-1, -1, SQ2)]


def _octile(a, b) -> float:
    dx, dy = abs(a[0] - b[0]), abs(a[1] - b[1])
    return (dx + dy) + (SQ2 - 2) * min(dx, dy)


def match_path(walk: Walk, samples: np.ndarray, t_end: float) -> np.ndarray | None:
    """Turn sparse samples (t, x, y) up to t_end into a walkable polyline with times: (n, 3)."""
    s = samples[samples[:, 0] <= t_end]
    if len(s) < 3:
        return None
    out = []
    prev_cell = None
    prev_t = None
    for t, x, y in s:
        c = walk.snap(x, y)
        if prev_cell is None:
            out.append([t, *walk.cells_to_xy([c])[0]])
        else:
            path = walk.astar(prev_cell, c, max_expand=40000)
            if path is None:
                return None
            xy = walk.cells_to_xy(path)
            if len(xy) > 2:
                xy = walk.pull(xy)
            seg = np.hypot(np.diff(xy[:, 0]), np.diff(xy[:, 1]))
            cum = np.concatenate([[0], np.cumsum(seg)])
            tot = cum[-1]
            for k in range(1, len(xy)):
                tt = prev_t + (t - prev_t) * (cum[k] / tot if tot > 0 else 1.0)
                out.append([tt, xy[k, 0], xy[k, 1]])
        prev_cell, prev_t = c, t
    return np.asarray(out)


def simplify(xy: np.ndarray, tol: float) -> np.ndarray:
    """Douglas-Peucker on a polyline; returns indices kept."""
    keep = np.zeros(len(xy), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(xy) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        p, q = xy[a], xy[b]
        d = q - p
        L = np.hypot(*d)
        seg = xy[a + 1: b]
        if L == 0:
            dist = np.hypot(seg[:, 0] - p[0], seg[:, 1] - p[1])
        else:
            dist = np.abs(d[0] * (seg[:, 1] - p[1]) - d[1] * (seg[:, 0] - p[0])) / L
        k = int(np.argmax(dist))
        if dist[k] > tol:
            m = a + 1 + k
            keep[m] = True
            stack += [(a, m), (m, b)]
    return np.nonzero(keep)[0]


def point_in_poly(x, y, poly) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xi:
                inside = not inside
    return inside


def site_of(x, y, sites, margin: float = 250.0) -> str | None:
    for s in sites:
        if point_in_poly(x, y, s["hull"]):
            return s["letter"]
        cx, cy = s["center"]
        if math.hypot(x - cx, y - cy) < margin:
            return s["letter"]
    return None


def region_sequence(walk: Walk, regions: np.ndarray, names: list[dict], path: np.ndarray, step: float = 1.0) -> list[str]:
    """Callout names visited along a timed path, in order, without repeats or brief visits."""
    t = np.arange(path[0, 0], path[-1, 0] + 1e-6, step)
    x = np.interp(t, path[:, 0], path[:, 1])
    y = np.interp(t, path[:, 0], path[:, 2])
    i, j = walk.grid.fine_idx(x, y)
    i = np.clip(i, 0, walk.nx - 1)
    j = np.clip(j, 0, walk.ny - 1)
    lab = regions[i, j]
    seq: list[list] = []
    for l in lab:
        if l < 0:
            continue
        nm = names[int(l)]["name"]
        if seq and seq[-1][0] == nm:
            seq[-1][1] += 1
        else:
            seq.append([nm, 1])
    # drop one-second blips, then merge repeats again
    seq = [s for s in seq if s[1] >= 2] or seq
    out: list[str] = []
    for nm, _n in seq:
        if not out or out[-1] != nm:
            out.append(nm)
    return out


def collect_site_paths(rounds, walk: Walk, sites, regions, names, max_t: float = 75.0, log=print):
    """Every attacker who walked onto a site alive: matched path from round start to arrival."""
    out = []
    for r in rounds:
        for p in r.side_players("attacker"):
            s = p.samples
            if len(s) < 4:
                continue
            arrive = None
            for t, x, y in s:
                if t > max_t:
                    break
                if p.death is not None and t >= p.death:
                    break
                if site_of(x, y, sites, margin=0) is not None:
                    arrive = (t, site_of(x, y, sites, margin=0))
                    break
            if arrive is None or arrive[0] < 8:
                continue
            path = match_path(walk, s, arrive[0])
            if path is None or len(path) < 2:
                continue
            seq = region_sequence(walk, regions, names, path)
            if seq and seq[0].startswith("Attacker"):
                seq = seq[1:]
            density = len(s[s[:, 0] <= arrive[0]]) / max(arrive[0], 1.0)
            out.append({"round": r.key, "team": r.attack_team, "player": p.id, "agent": p.agent, "site": arrive[1],
                        "t_site": float(arrive[0]), "seq": seq, "path": path, "density": density,
                        "date": r.date})
    return out


def route_from_path(walk: Walk, path: np.ndarray, tol: float = 140.0, speed: float = 540.0) -> dict:
    """Waypoints + timing that reproduce a real path at constant speed with holds."""
    xy = path[:, 1:3]
    t = path[:, 0]
    # leave time: first moment more than 3 m from the start
    d0 = np.hypot(xy[:, 0] - xy[0, 0], xy[:, 1] - xy[0, 1])
    k_leave = int(np.argmax(d0 > 300)) if (d0 > 300).any() else 0
    leave = float(t[max(0, k_leave - 1)])
    keep = simplify(xy, tol)
    wps = xy[keep]
    times = t[keep]
    # holds: where the real path is slower than running speed by more than 2 s between waypoints
    holds = np.zeros(len(wps))
    cur = max(leave, float(times[0]))
    for k in range(1, len(wps)):
        seg = np.hypot(*(wps[k] - wps[k - 1]))
        run = seg / speed
        real = float(times[k]) - cur
        extra = real - run
        if extra > 2.0:
            holds[k - 1] += round(extra * 2) / 2
        cur = float(times[k])
    leave += holds[0]  # waiting at the start is the same as leaving later
    holds[0] = 0.0
    return {
        "leave": round(leave * 2) / 2,
        "points": [{"x": round(float(x), 1), "y": round(float(y), 1), "hold": float(h)} for (x, y), h in zip(wps, holds)],
    }
