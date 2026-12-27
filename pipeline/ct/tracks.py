"""Player positions over time from irregular samples."""

from __future__ import annotations

import numpy as np

from . import config

DEAD = -32767
UNKNOWN = -32768


def position_at(samples: np.ndarray, t: float, window: float = config.KNOWN_WINDOW):
    """Linear interpolation between the samples around t. Returns (x, y, gap) or None.

    gap is the distance in seconds to the nearest real sample; None when that exceeds window.
    """
    if len(samples) == 0:
        return None
    ts = samples[:, 0]
    k = int(np.searchsorted(ts, t))
    if k == 0:
        gap = ts[0] - t
        return (samples[0, 1], samples[0, 2], gap) if gap <= window else None
    if k >= len(ts):
        gap = t - ts[-1]
        return (samples[-1, 1], samples[-1, 2], gap) if gap <= window else None
    t0, t1 = ts[k - 1], ts[k]
    gap = min(t - t0, t1 - t)
    if gap > window:
        return None
    w = 0.0 if t1 == t0 else (t - t0) / (t1 - t0)
    x = samples[k - 1, 1] * (1 - w) + samples[k, 1] * w
    y = samples[k - 1, 2] * (1 - w) + samples[k, 2] * w
    return x, y, gap


def track(samples: np.ndarray, death: float | None, revive: float | None, n_steps: int,
          step: float = config.STEP, window: float = config.KNOWN_WINDOW) -> np.ndarray:
    """Positions at t = 0, step, 2*step, ... as an (n_steps, 2) float array.

    Rows are NaN where unknown (no sample within window) and -inf after death.
    """
    out = np.full((n_steps, 2), np.nan)
    if len(samples) == 0:
        return out
    t = np.arange(n_steps) * step
    ts, xs, ys = samples[:, 0], samples[:, 1], samples[:, 2]
    k = np.searchsorted(ts, t)
    kp = np.clip(k - 1, 0, len(ts) - 1)
    kn = np.clip(k, 0, len(ts) - 1)
    gp = np.where(k > 0, t - ts[kp], np.inf)
    gn = np.where(k < len(ts), ts[kn] - t, np.inf)
    gap = np.minimum(gp, gn)
    span = ts[kn] - ts[kp]
    w = np.where((k > 0) & (k < len(ts)) & (span > 0), (t - ts[kp]) / np.where(span > 0, span, 1), np.where(k <= 0, 1.0, 0.0))
    x = xs[kp] * (1 - w) + xs[kn] * w
    y = ys[kp] * (1 - w) + ys[kn] * w
    known = gap <= window
    out[known, 0] = x[known]
    out[known, 1] = y[known]
    if death is not None:
        dead = t >= death
        if revive is not None:
            dead &= t < revive
        out[dead] = -np.inf
    return out
