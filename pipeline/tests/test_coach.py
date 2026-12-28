"""The coach data on small made-up inputs (no match data)."""

from __future__ import annotations

import numpy as np

from ct import geo
from ct.coach import _guns, _holder_at, walk_field
from ct.rounds import Player


class Grid:
    """A walkable grid with a wall across the middle and a gap at one end."""

    def __init__(self):
        self.fine = np.ones((20, 20), dtype=bool)
        self.fine[10, 0:17] = False  # the wall: row 10, open at j = 17..19

    def snap(self, x: float, y: float):
        return int(x // geo.FINE), int(y // geo.FINE)


def player(name, weapons=(), pickups=(), death=None):
    return Player(id=name, name=name, team="t", side="defender", agent="jett", weapons=list(weapons), samples=np.zeros((0, 3)),
                  death=death, revive=None, pickups=list(pickups))


def test_walking_distance_goes_around_walls():
    g = Grid()
    d = walk_field(g, 0.0, 0.0)
    step = geo.FINE / 100
    # straight along the open side: 19 cells
    assert abs(d[0, 19] - 19 * step) < 1e-6
    # across the wall you have to walk round the gap, much further than the straight 11 cells
    assert d[11, 0] > 30 * step
    assert not np.isfinite(d[10, 5])  # the wall itself


def test_who_holds_the_operator_when():
    buyer = player("a", weapons=["operator", "sheriff"], death=20.0)
    picker = player("b", weapons=["vandal"], pickups=[(25.0, "operator")])
    other = player("c", weapons=["phantom"])
    team = [buyer, picker, other]
    assert _holder_at(team, "operator", 5.0) is buyer
    assert _holder_at(team, "operator", 22.0) is None  # the buyer died, nobody has picked it up yet
    assert _holder_at(team, "operator", 30.0) is picker
    assert _guns(picker) == ["operator", "vandal"]
