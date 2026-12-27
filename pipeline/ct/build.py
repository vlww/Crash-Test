"""Per-map build: clean rounds, learn walkable ground, sites, sightlines, tracks; write bundles."""

from __future__ import annotations

import json
import time
from collections import Counter

import numpy as np

from . import config, geo
from .rounds import load_map_rounds, save_map_rounds


def prepare_map(mapname: str, log=print) -> dict:
    t0 = time.time()
    rounds, why = load_map_rounds(mapname)
    log(f"[{mapname}] loaded {why['loaded']} rounds, kept {len(rounds)} structurally ({dict(why)}) {time.time()-t0:.1f}s")
    allxy = np.concatenate([geo.round_xy(r) for r in rounds])
    grid = geo.make_grid(allxy)
    # pass 1: walkable from everything, then drop rounds that do not sit on it (merged-map coordinates)
    counts, games = geo.occupancy(grid, rounds)
    m1 = geo.walkable_mask(counts, games, min_count=3, min_games=5)
    from scipy import ndimage

    m1d = ndimage.binary_dilation(m1, iterations=3)
    fr = np.array([geo.round_on_map_fraction(grid, m1d, r) for r in rounds])
    bad = fr < 0.9
    log(f"[{mapname}] on-map fraction: median {np.median(fr):.3f}; dropping {int(bad.sum())} rounds below 0.9")
    rounds = [r for r, b in zip(rounds, bad) if not b]
    # samples off the learned ground (e.g. a far-away staging area) become unknown
    dropped = 0
    for r in rounds:
        for p in r.players:
            i, j = grid.fine_idx(p.samples[:, 1], p.samples[:, 2])
            ok = (i >= 0) & (i < grid.nx) & (j >= 0) & (j < grid.ny)
            on = np.zeros(len(i), dtype=bool)
            on[ok] = m1d[i[ok], j[ok]]
            dropped += int((~on).sum())
            p.samples = p.samples[on]
    log(f"[{mapname}] dropped {dropped} off-map samples")
    grid = geo.crop_grid(grid, m1)
    counts, games = geo.occupancy(grid, rounds)
    fine = geo.walkable_mask(counts, games)
    coarse = geo.coarse_walkable(grid, fine)
    sites, site_report = geo.find_sites(mapname, rounds)
    log(f"[{mapname}] grid {grid.nx}x{grid.ny} fine, walkable fine {int(fine.sum())}, coarse {int(coarse.sum())}; sites {site_report}")
    why["off_map_rounds"] = int(bad.sum())
    why["kept"] = len(rounds)
    return {"rounds": rounds, "grid": grid, "fine": fine, "coarse": coarse, "counts": counts,
            "sites": sites, "site_report": site_report, "why": dict(why)}
