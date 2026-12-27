"""Learn who can see whom from real kills and gun hits.

Walkable ground is split into 1.5 m cells. Every kill or gun hit between two players is
evidence that the two cells could see each other. Optionally the evidence is spread
along the shot: points on a clear line of sight also see each other.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage

from . import config
from .geo import Grid


@dataclass
class Cells:
    """Index of walkable coarse cells plus a lookup from any coarse cell to the nearest walkable one."""

    grid: Grid
    walk: np.ndarray  # (cnx, cny) bool
    index: np.ndarray  # (cnx, cny) int32, -1 if not walkable
    nearest: np.ndarray  # (cnx, cny) int32: index of nearest walkable cell (within 2 cells) or -1
    ij: np.ndarray  # (N, 2) coarse coordinates of each walkable cell

    @property
    def n(self) -> int:
        return len(self.ij)

    def of(self, x, y) -> np.ndarray:
        i, j = self.grid.coarse_idx(x, y)
        ok = (i >= 0) & (i < self.grid.cnx) & (j >= 0) & (j < self.grid.cny)
        out = np.full(np.shape(i), -1, dtype=np.int64)
        out[ok] = self.nearest[i[ok], j[ok]]
        return out


def make_cells(grid: Grid, coarse: np.ndarray, max_snap: float = 2.0) -> Cells:
    index = np.full(coarse.shape, -1, dtype=np.int32)
    ii, jj = np.nonzero(coarse)
    index[ii, jj] = np.arange(len(ii), dtype=np.int32)
    dist, (ni, nj) = ndimage.distance_transform_edt(~coarse, return_indices=True)
    nearest = index[ni, nj]
    nearest[dist > max_snap] = -1
    return Cells(grid, coarse, index, nearest.astype(np.int32), np.stack([ii, jj], axis=1))


def pairs_from_rounds(rounds, use_hits: bool = True) -> np.ndarray:
    """(n, 4) shooter x, y, target x, y from kills and gun hits."""
    rows = []
    for r in rounds:
        for k in r.kills:
            if k[7] in config.GUN_SOURCES or k[7] is None:
                rows.append(k[3:7])
        if use_hits:
            for h in r.hits:
                if h[7] in config.GUN_SOURCES:
                    rows.append(h[3:7])
    return np.asarray(rows, dtype=np.float64).reshape(-1, 4)


def _neighbourhood(cells: Cells, c: np.ndarray, radius: int) -> list[np.ndarray]:
    """For each walkable cell index in c, the walkable cells within a Chebyshev radius (incl. itself)."""
    if radius == 0:
        return [np.array([x]) for x in c]
    out = []
    for x in c:
        i, j = cells.ij[x]
        sub = cells.index[max(0, i - radius): i + radius + 1, max(0, j - radius): j + radius + 1]
        out.append(sub[sub >= 0])
    return out


def learn_counts(cells: Cells, pairs: np.ndarray, radius: int = 1, along: bool = True,
                 seg_step: float = 75.0, chunk: int = 20000) -> np.ndarray:
    """Symmetric (N, N) evidence counts (uint16, saturating)."""
    n = cells.n
    total = np.zeros(n * n, dtype=np.uint32)
    ca = cells.of(pairs[:, 0], pairs[:, 1])
    cb = cells.of(pairs[:, 2], pairs[:, 3])
    ok = (ca >= 0) & (cb >= 0)
    pairs, ca, cb = pairs[ok], ca[ok], cb[ok]
    nb_cache: dict[int, np.ndarray] = {}

    def nb(x: int) -> np.ndarray:
        v = nb_cache.get(x)
        if v is None:
            v = _neighbourhood(cells, np.array([x]), radius)[0]
            nb_cache[x] = v
        return v

    buf: list[np.ndarray] = []
    size = 0
    for k in range(len(pairs)):
        A = nb(int(ca[k]))
        B = nb(int(cb[k]))
        if along:
            ax, ay, bx, by = pairs[k]
            L = np.hypot(bx - ax, by - ay)
            m = max(2, int(L / seg_step) + 1)
            f = np.linspace(0, 1, m)
            seg = cells.of(ax + (bx - ax) * f, ay + (by - ay) * f)
            seg = np.unique(seg[seg >= 0])
            # endpoints' neighbourhoods see every cell on the shot line; cells on the line see each other
            S = np.unique(np.concatenate([A, B, seg]))
            left = np.concatenate([A, B])
            idx = (left[:, None] * n + S[None, :]).ravel()
            idx2 = (seg[:, None] * n + seg[None, :]).ravel()
            idx = np.concatenate([idx, idx2])
        else:
            idx = (A[:, None] * n + B[None, :]).ravel()
        buf.append(np.unique(idx))  # one vote per event per cell pair
        size += len(buf[-1])
        if size > chunk * 200:
            total += np.bincount(np.concatenate(buf), minlength=n * n).astype(np.uint32)
            buf, size = [], 0
    if buf:
        total += np.bincount(np.concatenate(buf), minlength=n * n).astype(np.uint32)
    m = total.reshape(n, n)
    m = m + m.T
    return np.minimum(m, 65535).astype(np.uint16)


def auc(pos: np.ndarray, neg: np.ndarray) -> float:
    """Probability that a random positive scores higher than a random negative (ties count half)."""
    allv = np.concatenate([pos, neg])
    order = np.argsort(allv, kind="mergesort")
    ranks = np.empty(len(allv))
    sv = allv[order]
    # average ranks for ties
    i = 0
    r = np.arange(1, len(allv) + 1, dtype=np.float64)
    while i < len(sv):
        j = i
        while j + 1 < len(sv) and sv[j + 1] == sv[i]:
            j += 1
        r[i: j + 1] = (i + j + 2) / 2
        i = j + 1
    ranks[order] = r
    rp = ranks[: len(pos)].sum()
    return float((rp - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def to_bits(vis: np.ndarray) -> np.ndarray:
    """Pack a boolean (N, N) matrix into rows of uint32 words: bit k of word w is column 32*w + k."""
    n = vis.shape[0]
    words = (n + 31) // 32
    padded = np.zeros((n, words * 32), dtype=np.uint64)
    padded[:, : vis.shape[1]] = vis
    shifts = np.arange(32, dtype=np.uint64)
    return (padded.reshape(n, words, 32) << shifts).sum(axis=2).astype(np.uint32)


def exposure_counts(cells: Cells, rounds, step: float = 0.5, window: float = 1.0) -> np.ndarray:
    """Seconds that an attacker and a defender spent in each pair of cells, both alive and known,
    during the action phase. Symmetric (N, N) float32."""
    from .tracks import track

    n = cells.n
    total = np.zeros(n * n, dtype=np.float64)
    buf = []
    size = 0
    for r in rounds:
        steps = int(min(r.end, 100.0) / step) + 1
        att, dfn = [], []
        for p in r.players:
            tr = track(p.samples, p.death, p.revive, steps, step, window)
            ok = np.isfinite(tr[:, 0])
            c = np.full(steps, -1, dtype=np.int64)
            c[ok] = cells.of(tr[ok, 0], tr[ok, 1])
            (att if p.side == "attacker" else dfn).append(c)
        if not att or not dfn:
            continue
        A = np.stack(att, axis=1)  # (steps, 5)
        D = np.stack(dfn, axis=1)
        a = np.repeat(A, D.shape[1], axis=1)
        d = np.tile(D, (1, A.shape[1]))
        ok = (a >= 0) & (d >= 0)
        idx = (a[ok] * n + d[ok])
        buf.append(idx)
        size += len(idx)
        if size > 5_000_000:
            total += np.bincount(np.concatenate(buf), minlength=n * n)
            buf, size = [], 0
    if buf:
        total += np.bincount(np.concatenate(buf), minlength=n * n)
    E = total.reshape(n, n) * step
    return (E + E.T).astype(np.float32)


def neighbour_matrix(cells: Cells, radius: int = 1):
    """Sparse (N, N) 0/1 matrix linking each walkable cell to walkable cells within radius."""
    from scipy import sparse

    rows, cols = [], []
    for k, (i, j) in enumerate(cells.ij):
        sub = cells.index[max(0, i - radius): i + radius + 1, max(0, j - radius): j + radius + 1]
        nb = sub[sub >= 0]
        rows.extend([k] * len(nb))
        cols.extend(nb.tolist())
    return sparse.csr_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(cells.n, cells.n))


def spread(cells: Cells, M: np.ndarray, radius: int = 1) -> np.ndarray:
    """Spread a pair matrix over each endpoint's neighbourhood (same smoothing as the fight evidence)."""
    A = neighbour_matrix(cells, radius)
    return np.asarray((A @ (A @ M.astype(np.float32)).T).T, dtype=np.float32)


# Chosen on Haven's earlier matches (see docs/decisions.md): enough fights, and enough fights per
# second that opponents spent in those two cells.
MIN_FIGHTS_PER_150K = 8
MIN_RATE = 0.1  # fight events per second of exposure
RATE_PRIOR = 10.0  # seconds added to exposure so rarely visited pairs are not over-trusted


def learn_vis(cells: Cells, rounds) -> dict:
    pairs = pairs_from_rounds(rounds)
    F = learn_counts(cells, pairs, radius=1, along=True).astype(np.float32)
    E = exposure_counts(cells, rounds)
    Es = spread(cells, E)
    tau = max(2, int(round(MIN_FIGHTS_PER_150K * len(pairs) / 150000)))
    rate = F / (Es + RATE_PRIOR)
    vis = (F >= tau) & (rate >= MIN_RATE)
    np.fill_diagonal(vis, True)
    return {"vis": vis, "F": F, "Es": Es, "rate": rate, "tau": tau, "shots": int(len(pairs)),
            "exposure_hours": float(E.sum() / 2 / 3600)}
