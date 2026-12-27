"""The committed fixture must match the Python reference exactly (the TS test checks the same file)."""

import json
from pathlib import Path

from make_contact_fixture import OUT, build


def test_fixture_matches_reference():
    committed = json.loads(Path(OUT).read_text())
    fresh = build()
    assert committed["cases"] == json.loads(json.dumps(fresh["cases"]))


def test_fixture_covers_every_outcome():
    fx = json.loads(Path(OUT).read_text())
    outcomes = {e["outcome"] for c in fx["cases"] for e in c["expected"]}
    assert outcomes == {"crash", "clean", "short"}
    assert any(c["smokes"] for c in fx["cases"])
    assert any(len(c["routes"]) == 2 for c in fx["cases"])


def test_smoke_blocks_line():
    from ct.contact import seg_hits_circle

    assert seg_hits_circle(0, 0, 1000, 0, 500, 100, 200)
    assert not seg_hits_circle(0, 0, 1000, 0, 500, 300, 200)
    assert seg_hits_circle(0, 0, 0, 0, 50, 0, 100)  # attacker standing inside the smoke
