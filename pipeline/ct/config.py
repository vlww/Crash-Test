"""Paths and constants shared by the pipeline."""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("STL_DATA_DIR", ROOT.parent / "stl-hackathon-2026-grid-starter")).resolve()
OUT_DIR = Path(os.environ.get("CT_OUT_DIR", ROOT / "data")).resolve()
CACHE_DIR = OUT_DIR / "cache"
SERIES_CACHE = CACHE_DIR / "series"
BUILD_DIR = OUT_DIR / "build"

# Bump when the per-series extract format or logic changes; stale cache files are rebuilt.
EXTRACT_VERSION = 4

MAPS = ("haven", "lotus", "pearl", "split", "ascent")

CLOUD9_TEAMS = {"79": "Cloud9", "3429": "Cloud9 GC"}

# Grid cell for sightlines, in game units (cm).
CELL = 150.0

# A defender's position counts as known only within this many seconds of a real sample.
KNOWN_WINDOW = 4.0

# Simulation step in seconds.
STEP = 0.25

GUN_SOURCES = {
    "classic", "shorty", "frenzy", "ghost", "sheriff", "stinger", "spectre", "bucky", "judge",
    "bulldog", "guardian", "phantom", "vandal", "marshal", "outlaw", "operator", "ares", "odin",
}
