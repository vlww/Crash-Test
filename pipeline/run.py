"""Crash Test pipeline CLI.

    uv run python run.py extract [--maps haven,lotus,pearl,split,ascent] [--series 2748745,...] [--jobs 12] [--force]
    uv run python run.py build   [--maps haven,lotus,pearl,split,ascent]
    uv run python run.py evaluate [--maps haven]
    uv run python run.py coach   [--maps haven,lotus,pearl,split,ascent]   (coach data only; `build` also writes it)
"""

from __future__ import annotations

import argparse
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed

from ct import config
from ct.extract import cache_path, extract_series, load_games_meta, load_series_index, read_cache, write_cache


def _extract_one(sid: str, force: bool) -> tuple[str, dict, float]:
    t = time.time()
    if not force:
        rec = read_cache(sid)
        if rec is not None:
            return sid, {"cached": 1}, 0.0
    rec = extract_series(sid)
    write_cache(rec)
    return sid, rec["stats"], time.time() - t


def series_for_maps(maps: list[str] | None) -> list[str]:
    meta = load_games_meta()
    sids = {g.series_id for g in meta.values() if maps is None or g.map in maps}
    return sorted(sids)


def cmd_extract(args) -> None:
    if args.series:
        sids = args.series.split(",")
    else:
        sids = series_for_maps(args.maps.split(",") if args.maps else None)
    print(f"extracting {len(sids)} series with {args.jobs} workers -> {config.SERIES_CACHE}")
    total: Counter = Counter()
    t0 = time.time()
    done = 0
    with ProcessPoolExecutor(max_workers=args.jobs) as ex:
        futs = [ex.submit(_extract_one, s, args.force) for s in sids]
        for f in as_completed(futs):
            sid, stats, secs = f.result()
            done += 1
            for k, v in stats.items():
                if isinstance(v, (int, float)):
                    total[k] += v
            if done % 25 == 0 or done == len(sids):
                print(f"  {done}/{len(sids)}  {time.time() - t0:.0f}s", flush=True)
    keys = sorted(k for k in total if not k.startswith("hitsrc:"))
    for k in keys:
        print(f"  {k}: {total[k]}")
    srcs = sorted(((v, k[7:]) for k, v in total.items() if k.startswith("hitsrc:")), reverse=True)
    print("  hit sources:", ", ".join(f"{k}={v}" for v, k in srcs[:40]))


def main(argv=None) -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("extract")
    e.add_argument("--maps", default=",".join(config.MAPS))
    e.add_argument("--series")
    e.add_argument("--jobs", type=int, default=12)
    e.add_argument("--force", action="store_true")
    b = sub.add_parser("build")
    b.add_argument("--maps", default=",".join(config.MAPS))
    v = sub.add_parser("evaluate")
    v.add_argument("--maps", default="haven")
    c = sub.add_parser("coach")
    c.add_argument("--maps", default=",".join(config.MAPS))
    args = ap.parse_args(argv)
    if args.cmd == "extract" and not (config.DATA_DIR / "meta" / "games.csv").exists():
        sys.exit(
            f"Can't find the hackathon data at {config.DATA_DIR}.\n"
            "Clone stl-hackathon-2026-grid-starter next to this repo, or set STL_DATA_DIR to that folder "
            "(the one that contains meta/ and val/)."
        )
    if args.cmd == "extract":
        cmd_extract(args)
    elif args.cmd == "build":
        from ct.bundle import build_map

        for m in args.maps.split(","):
            build_map(m)
    elif args.cmd == "coach":
        from ct.coach import coach_map

        for m in args.maps.split(","):
            coach_map(m, config.BUILD_DIR)
    elif args.cmd == "evaluate":
        from ct.evaluate import evaluate_maps

        evaluate_maps(args.maps.split(","))


if __name__ == "__main__":
    sys.path.insert(0, str(config.ROOT / "pipeline"))
    main()
