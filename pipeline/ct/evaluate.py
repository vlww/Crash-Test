"""Honest test results: everything is learned on earlier matches and scored on later ones."""

from __future__ import annotations

import json
import time

import numpy as np

from . import config, sight, tracks

T_MAX = 100.0


def split_by_date(rounds, frac: float = 0.75):
    dates = sorted({r.date for r in rounds})
    cut = dates[int(len(dates) * frac)]
    return [r for r in rounds if r.date < cut], [r for r in rounds if r.date >= cut], cut


def duel_pairs(rounds):
    """Positives (kill pairs) and negatives (other attacker-defender pairs at the same moments)."""
    pos, neg = [], []
    for r in rounds:
        pl = {p.id: p for p in r.players}
        for k in r.kills:
            t, kid, vid = k[0], k[1], k[2]
            if kid not in pl or vid not in pl or pl[kid].side == pl[vid].side:
                continue
            pos.append(k[3:7])
            for a in r.side_players("attacker"):
                for b in r.side_players("defender"):
                    if {a.id, b.id} == {kid, vid}:
                        continue
                    if (a.death is not None and a.death < t) or (b.death is not None and b.death < t):
                        continue
                    pa = tracks.position_at(a.samples, t, 1.0)
                    pb = tracks.position_at(b.samples, t, 1.0)
                    if pa and pb:
                        neg.append([pa[0], pa[1], pb[0], pb[1]])
    return np.asarray(pos).reshape(-1, 4), np.asarray(neg).reshape(-1, 4)


def pair_scores(cells, counts, P):
    a = cells.of(P[:, 0], P[:, 1])
    b = cells.of(P[:, 2], P[:, 3])
    ok = (a >= 0) & (b >= 0)
    s = np.zeros(len(P))
    s[ok] = counts[a[ok], b[ok]]
    return s


def defender_cells(cells, r, step: float = 1.0, t_max: float = T_MAX) -> np.ndarray:
    """(steps, 5) walkable cell of each defender per step; -1 unknown or dead."""
    n = int(t_max / step)
    out = np.full((n, 5), -1, dtype=np.int64)
    for k, p in enumerate(r.side_players("defender")):
        tr = tracks.track(p.samples, p.death, p.revive, n, step)
        ok = np.isfinite(tr[:, 0])
        c = np.full(n, -1, dtype=np.int64)
        c[ok] = cells.of(tr[ok, 0], tr[ok, 1])
        out[:, k] = c
    return out


def watch_counts(cells, vis: np.ndarray, rounds, step: float = 1.0, t_max: float = T_MAX):
    """For each step and cell: in how many rounds some living, known defender could see that cell."""
    n = int(t_max / step)
    W = np.zeros((n, cells.n), dtype=np.int32)
    visx = np.vstack([vis, np.zeros((1, cells.n), dtype=bool)])  # row -1 -> all False
    for r in rounds:
        dc = defender_cells(cells, r, step, t_max)
        rows = visx[dc]  # (n, 5, N)
        W += rows.any(axis=1)
    return W


def attacker_moments(cells, rounds, step: float = 2.0, horizon: float = 6.0, t_max: float = 90.0):
    """(cell, step index, fought within horizon, died within horizon) for every live attacker moment."""
    out = []
    for r in rounds:
        fights = {}
        for h in r.hits:
            if h[7] in config.GUN_SOURCES:
                fights.setdefault(h[1], []).append(h[0])
                fights.setdefault(h[2], []).append(h[0])
        for k in r.kills:
            fights.setdefault(k[1], []).append(k[0])
            fights.setdefault(k[2], []).append(k[0])
        for p in r.side_players("attacker"):
            ft = np.sort(np.asarray(fights.get(p.id, []), dtype=np.float64))
            t = 0.0
            while t < t_max:
                if p.death is not None and t >= p.death:
                    break
                if r.plant and t >= r.plant[0]:
                    break
                if ft.size and ft[0] <= t:  # first contact already happened
                    break
                pos = tracks.position_at(p.samples, t, 1.0)
                if pos:
                    c = int(cells.of(np.array([pos[0]]), np.array([pos[1]]))[0])
                    if c >= 0:
                        fought = bool(ft.size and np.any((ft > t) & (ft <= t + horizon)))
                        died = p.death is not None and t < p.death <= t + horizon
                        out.append((c, int(t), fought, died, r.key, p.id))
                t += step
    return out


def calibration(W, n_ref, moments, bins=(0, .2, .4, .6, .8, 1.0001)):
    risk = np.array([W[min(s, W.shape[0] - 1), c] / n_ref for c, s, *_ in moments])
    fought = np.array([m[2] for m in moments])
    died = np.array([m[3] for m in moments])
    rows = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        sel = (risk >= lo) & (risk < hi)
        if sel.sum():
            rows.append({"lo": lo, "hi": min(hi, 1.0), "n": int(sel.sum()),
                         "fight6": round(float(fought[sel].mean()), 3), "death6": round(float(died[sel].mean()), 3)})
    return rows, risk


def evaluate_map(mapname: str, prep: dict, log=print) -> dict:
    rounds, grid = prep["rounds"], prep["grid"]
    cells = sight.make_cells(grid, prep["coarse"])
    train, test, cut = split_by_date(rounds)
    log(f"[{mapname}] eval: train {len(train)} rounds before {cut[:10]}, test {len(test)}")
    pairs = sight.pairs_from_rounds(train)
    counts = sight.learn_counts(cells, pairs, radius=1, along=True)
    pos, neg = duel_pairs(test)
    sp, sn = pair_scores(cells, counts, pos), pair_scores(cells, counts, neg)
    res = {"map": mapname, "cut": cut, "train_rounds": len(train), "test_rounds": len(test),
           "train_pairs": int(len(pairs)), "test_duels": int(len(pos)), "test_other_pairs": int(len(neg)),
           "auc": round(sight.auc(sp, sn), 3)}
    log(f"[{mapname}] AUC {res['auc']} on {len(pos)} later duels vs {len(neg)} other pairs")
    moments = attacker_moments(cells, test)
    res["thresholds"] = {}
    for th in (3, 8, 13, 21):
        vis = counts >= th
        W = watch_counts(cells, vis, train)
        rows, risk = calibration(W, len(train), moments)
        res["thresholds"][th] = {"recall_duels": round(float(np.mean(sp >= th)), 3),
                                 "other_pairs": round(float(np.mean(sn >= th)), 3), "calibration": rows}
        log(f"  th {th}: duels {np.mean(sp >= th):.3f} other {np.mean(sn >= th):.3f} calib " +
            " ".join(f"[{r['lo']:.1f}-{r['hi']:.1f}) n={r['n']} fight6={r['fight6']}" for r in rows))
    return res
