import { describe, expect, it } from "vitest";
import type { Filters, LabStore } from "../src/lab/store";
import { decodePlan, encodePlan } from "../src/lab/share";

const filters: Filters = {
  pick: { side: "d", recent: true, buy: "full", players: ["Player One"], agents: ["Jett"], comp: null, patches: ["10.01"], weapons: [], abilities: [] },
  subset: { keys: ["round-a", "round-b"], label: "Scout finding" },
  before: { date: "2025-01-01", series: "series-a", label: "Before match" },
};

function fakeStore(routeCount = 2): LabStore {
  return {
    mapName: "haven",
    teamId: "96",
    plans: Array.from({ length: routeCount }, (_, i) => ({
      label: `Player ${i + 1}`,
      route: { leave: 3.5 + i, points: [
        { x: 1234 + i * 10, y: 5678, hold: 0 },
        { x: 2100, y: 3200, hold: 1.25 },
        { x: 4567, y: 8901, hold: 0 },
      ] },
    })),
    smokes: [
      { id: "smoke-a", x: 3456, y: 7890, r: 410, t0: 2.13, t1: 17.12 },
      { id: "smoke-b", x: 6543, y: 9876, r: 410, t0: 4.25, t1: 19.25 },
    ],
    filters,
    active: routeCount - 1,
  } as unknown as LabStore;
}

function hashFor(data: unknown): string {
  const packed = btoa(JSON.stringify(data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `#/lab?p=${packed}`;
}

describe("shared Lab plans", () => {
  it("round-trips teammates, route timing, smokes, and every filter", () => {
    const shared = decodePlan(`#/lab?p=${encodePlan(fakeStore())}`);
    expect(shared).not.toBeNull();
    expect(shared).toMatchObject({ map: "haven", teamId: "96", active: 1, filters });
    expect(shared!.routes).toHaveLength(2);
    expect(shared!.routes[0]).toEqual({
      label: "Player 1",
      route: { leave: 3.5, points: [{ x: 1230, y: 5680, hold: 0 }, { x: 2100, y: 3200, hold: 1.25 }, { x: 4570, y: 8900, hold: 0 }] },
    });
    expect(shared!.smokes).toEqual([
      { x: 3460, y: 7890, t0: 2.25, t1: 17 },
      { x: 6540, y: 9880, t0: 4.25, t1: 19.25 },
    ]);
  });

  it("opens links made before the buy filter, and rejects unknown maps", () => {
    const data = JSON.parse(atob(encodePlan(fakeStore()).replace(/-/g, "+").replace(/_/g, "/"))) as unknown[];
    const older = structuredClone(data) as unknown[][];
    (older[5] as unknown[][])[0] = (older[5] as unknown[][])[0].slice(0, 8);
    expect(decodePlan(hashFor(older))?.filters.pick.buy).toBeNull();
    const badBuy = structuredClone(data) as unknown[][];
    (badBuy[5] as unknown[][])[0][8] = "free";
    expect(decodePlan(hashFor(badBuy))).toBeNull();
    const other = structuredClone(data);
    other[1] = "nowhere";
    expect(decodePlan(hashFor(other))).toBeNull();
  });

  it("keeps a five-player plan with two smokes under 1,000 characters", () => {
    const link = `https://example.test/#/lab?p=${encodePlan(fakeStore(5))}`;
    expect(link.length).toBeLessThan(1000);
  });

  it("ignores old versions, malformed payloads, and broken routes", () => {
    const data = JSON.parse(atob(encodePlan(fakeStore()).replace(/-/g, "+").replace(/_/g, "/"))) as unknown[];
    const old = [...data];
    old[0] = 0;
    expect(decodePlan(hashFor(old))).toBeNull();

    const broken = [...data];
    broken[3] = [[3, [[1, 2]], null]];
    expect(decodePlan(hashFor(broken))).toBeNull();
    expect(decodePlan("#/lab?p=%invalid")).toBeNull();
    expect(decodePlan("#/lab?p=not-base64")).toBeNull();
    expect(decodePlan("#/lab?p=" )).toBeNull();
  });
});