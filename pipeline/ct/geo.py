"""Learn a map's shape from where players stood.

Two aligned grids:
  fine   50 cm   walkable ground, outline, routing
  coarse 150 cm  sightline cells (3 x 3 fine cells each)
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy import ndimage
from skimage import measure

from . import config

FINE = 50.0
K = int(round(config.CELL / FINE))  # fine cells per coarse cell side (3)

CALLOUTS = json.loads((Path(__file__).parent / "callouts.json").read_text())["maps"]


@dataclass
class Grid:
    x0: float
    y0: float
    nx: int  # fine cells along x
    ny: int

    @property
    def cnx(self) -> int:
        return self.nx // K

    @property
    def cny(self) -> int:
        return self.ny // K

    def fine_idx(self, x, y):
        i = np.floor((np.asarray(x) - self.x0) / FINE).astype(np.int64)
        j = np.floor((np.asarray(y) - self.y0) / FINE).astype(np.int64)
        return i, j

    def coarse_idx(self, x, y):
        i = np.floor((np.asarray(x) - self.x0) / config.CELL).astype(np.int64)
        j = np.floor((np.asarray(y) - self.y0) / config.CELL).astype(np.int64)
        return i, j

    def fine_center(self, i, j):
        return self.x0 + (np.asarray(i) + 0.5) * FINE, self.y0 + (np.asarray(j) + 0.5) * FINE

    def coarse_center(self, i, j):
        return self.x0 + (np.asarray(i) + 0.5) * config.CELL, self.y0 + (np.asarray(j) + 0.5) * config.CELL


def make_grid(all_xy: np.ndarray, pad: float = 600.0) -> Grid:
    lo = np.percentile(all_xy, 0.05, axis=0) - pad
    hi = np.percentile(all_xy, 99.95, axis=0) + pad
    x0 = np.floor(lo[0] / config.CELL) * config.CELL
    y0 = np.floor(lo[1] / config.CELL) * config.CELL
    nx = int(np.ceil((hi[0] - x0) / config.CELL)) * K
    ny = int(np.ceil((hi[1] - y0) / config.CELL)) * K
    return Grid(float(x0), float(y0), nx, ny)


def crop_grid(grid: Grid, mask: np.ndarray, pad_cells: int = 12) -> Grid:
    """A tighter grid around the walkable mask, aligned to coarse cells."""
    ii, jj = np.nonzero(mask)
    x_lo, y_lo = grid.fine_center(ii.min(), jj.min())
    x_hi, y_hi = grid.fine_center(ii.max(), jj.max())
    pad = pad_cells * FINE
    x0 = np.floor((x_lo - pad) / config.CELL) * config.CELL
    y0 = np.floor((y_lo - pad) / config.CELL) * config.CELL
    nx = int(np.ceil((x_hi + pad - x0) / config.CELL)) * K
    ny = int(np.ceil((y_hi + pad - y0) / config.CELL)) * K
    return Grid(float(x0), float(y0), nx, ny)


def round_xy(r) -> np.ndarray:
    return np.concatenate([p.samples[:, 1:3] for p in r.players if len(p.samples)], axis=0)


def occupancy(grid: Grid, rounds, games_min: int = 3) -> tuple[np.ndarray, np.ndarray]:
    """Fine-grid sample counts and the number of distinct games that stood in each cell."""
    counts = np.zeros((grid.nx, grid.ny), dtype=np.int32)
    gamecells: dict[str, set] = {}
    for r in rounds:
        xy = round_xy(r)
        i, j = grid.fine_idx(xy[:, 0], xy[:, 1])
        ok = (i >= 0) & (i < grid.nx) & (j >= 0) & (j < grid.ny)
        i, j = i[ok], j[ok]
        np.add.at(counts, (i, j), 1)
        gamecells.setdefault(r.game_id, set()).update((i * grid.ny + j).tolist())
    games = np.zeros(grid.nx * grid.ny, dtype=np.int32)
    for cells in gamecells.values():
        games[np.fromiter(cells, dtype=np.int64)] += 1
    return counts, games.reshape(grid.nx, grid.ny)


def walkable_mask(counts: np.ndarray, games: np.ndarray, min_count: int = 3, min_games: int = 3) -> np.ndarray:
    m = (counts >= min_count) & (games >= min_games)
    # fill pinholes (1-2 cells) but keep real obstacles
    holes = ndimage.binary_fill_holes(m) & ~m
    lab, n = ndimage.label(holes)
    if n:
        sizes = ndimage.sum(holes, lab, index=np.arange(1, n + 1))
        small = np.isin(lab, np.nonzero(sizes <= 2)[0] + 1)
        m |= small
    lab, n = ndimage.label(m)
    if n:
        sizes = ndimage.sum(m, lab, index=np.arange(1, n + 1))
        keep = np.isin(lab, np.nonzero(sizes >= 200)[0] + 1)
        m &= keep
    return m


def round_on_map_fraction(grid: Grid, mask: np.ndarray, r) -> float:
    xy = round_xy(r)
    i, j = grid.fine_idx(xy[:, 0], xy[:, 1])
    ok = (i >= 0) & (i < grid.nx) & (j >= 0) & (j < grid.ny)
    hit = np.zeros(len(i), dtype=bool)
    hit[ok] = mask[i[ok], j[ok]]
    return float(hit.mean()) if len(hit) else 0.0


def coarse_walkable(grid: Grid, fine: np.ndarray, min_fine: int = 2) -> np.ndarray:
    nx, ny = grid.cnx, grid.cny
    f = fine[: nx * K, : ny * K].reshape(nx, K, ny, K).sum(axis=(1, 3))
    return f >= min_fine


def outline(grid: Grid, fine: np.ndarray, sigma: float = 1.0, tol: float = 0.45) -> list[list[list[float]]]:
    """Smooth vector outline of the walkable mask, as world-coordinate rings (outer and holes)."""
    pad = np.pad(fine.astype(np.float32), 2)
    sm = ndimage.gaussian_filter(pad, sigma)
    rings = []
    for c in measure.find_contours(sm, 0.5):
        if len(c) < 8:
            continue
        c = measure.approximate_polygon(c, tolerance=tol)
        if len(c) < 4:
            continue
        xs = grid.x0 + (c[:, 0] - 2 + 0.5) * FINE
        ys = grid.y0 + (c[:, 1] - 2 + 0.5) * FINE
        area = 0.5 * np.sum(xs[:-1] * ys[1:] - xs[1:] * ys[:-1])
        if abs(area) < (FINE * FINE) * 6:
            continue
        rings.append([[round(float(x), 1), round(float(y), 1)] for x, y in zip(xs, ys)])
    return rings


def find_sites(mapname: str, rounds) -> tuple[list[dict], dict]:
    """Bomb sites from plant positions, lettered by the nearest public 'Site' callout."""
    plants = np.array([[r.plant[2], r.plant[3]] for r in rounds if r.plant], dtype=np.float64)
    calls = [c for c in CALLOUTS[mapname]["callouts"] if c["region"] == "Site" and c["super"] in ("A", "B", "C")]
    cxy = np.array([[c["x"], c["y"]] for c in calls])
    d = np.linalg.norm(plants[:, None, :] - cxy[None, :, :], axis=2)
    nearest = d.argmin(axis=1)
    sites = []
    report = {"plants": int(len(plants))}
    for k, c in enumerate(calls):
        pts = plants[nearest == k]
        if len(pts) < 10:
            continue
        med = np.median(pts, axis=0)
        dist = np.linalg.norm(pts - med, axis=1)
        core = pts[dist <= np.percentile(dist, 95)]
        hull = _hull(core)
        sites.append({
            "letter": c["super"],
            "center": [round(float(med[0]), 1), round(float(med[1]), 1)],
            "hull": [[round(float(x), 1), round(float(y), 1)] for x, y in hull],
            "plants": int(len(pts)),
        })
        report[c["super"]] = {
            "plants": int(len(pts)),
            "median_plant_to_callout_m": round(float(np.median(d[nearest == k, k])) / 100, 1),
        }
    # second-nearest margin: how unambiguous the lettering is
    srt = np.sort(d, axis=1)
    report["median_margin_m"] = round(float(np.median(srt[:, 1] - srt[:, 0])) / 100, 1)
    return sites, report


def _hull(pts: np.ndarray) -> np.ndarray:
    from scipy.spatial import ConvexHull

    if len(pts) < 3:
        return pts
    h = ConvexHull(pts)
    return pts[h.vertices]


def callout_regions(mapname: str, grid: Grid, fine: np.ndarray) -> tuple[np.ndarray, list[dict]]:
    """Label each walkable fine cell with the nearest callout (Euclidean), for naming routes."""
    calls = CALLOUTS[mapname]["callouts"]
    cxy = np.array([[c["x"], c["y"]] for c in calls])
    ii, jj = np.nonzero(fine)
    wx, wy = grid.fine_center(ii, jj)
    d = (wx[:, None] - cxy[None, :, 0]) ** 2 + (wy[:, None] - cxy[None, :, 1]) ** 2
    lab = np.full(fine.shape, -1, dtype=np.int16)
    lab[ii, jj] = d.argmin(axis=1).astype(np.int16)
    names = [{"name": _callout_name(c), "super": c["super"], "region": c["region"], "x": c["x"], "y": c["y"]} for c in calls]
    return lab, names


def _callout_name(c: dict) -> str:
    s, r = c["super"], c["region"]
    if s in ("Attacker Side", "Defender Side"):
        return f"{s.split()[0]} {r}"
    if s == "Mid":
        return f"Mid {r}"
    return f"{s} {r}"
