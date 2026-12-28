import { describe, expect, it } from "vitest";
import { describeChange, regionsAlong } from "../src/lab/describe";
import type { MapData, Route, Smoke } from "../src/engine/types";

// a made-up map: three places along a line, and one off to the side (no match data)
const map = {
  callouts: [
    { name: "Attacker Spawn", super: "Attacker Side", region: "Spawn", x: 0, y: 0 },
    { name: "C Long", super: "C", region: "Long", x: 2000, y: 0 },
    { name: "C Lobby", super: "C", region: "Lobby", x: 4000, y: 0 },
    { name: "C Site", super: "C", region: "Site", x: 6000, y: 0 },
    { name: "C Garage", super: "C", region: "Garage", x: 4000, y: 2500 },
  ],
} as unknown as MapData;

const path = (...pts: [number, number][]) => new Float64Array(pts.flat());
const route = (leave: number, holds: [number, number, number][]): Route => ({ leave, points: holds.map(([x, y, hold]) => ({ x, y, hold })) });
const straight = path([0, 0], [6000, 0]);
const base = route(5, [[0, 0, 0], [3000, 0, 0], [6000, 0, 0]]);

describe("what changed, in words", () => {
  it("says when you leave later or sooner, and ignores a second or less", () => {
    expect(describeChange(map, base, straight, { ...base, leave: 11 }, straight)).toEqual(["Leave 6 seconds later"]);
    expect(describeChange(map, base, straight, { ...base, leave: 2 }, straight)).toEqual(["Leave 3 seconds sooner"]);
    expect(describeChange(map, base, straight, { ...base, leave: 6 }, straight)).toEqual(["No change: your plan was already the best variation found"]);
  });
  it("adds up waits at the same place, and says when a wait goes", () => {
    const b = route(5, [[0, 0, 0], [3900, 0, 2], [4100, 0, 3], [6000, 0, 0]]);
    expect(describeChange(map, base, straight, b, straight)).toEqual(["Wait 5 seconds at C Lobby"]);
    const a = route(5, [[0, 0, 0], [2000, 0, 4], [6000, 0, 0]]);
    expect(describeChange(map, a, straight, base, straight)).toEqual(["Don't stop at C Long"]);
  });
  it("names the places a new path goes through instead", () => {
    const around = path([0, 0], [2000, 0], [3000, 3500], [5000, 3500], [6000, 0]);
    expect(describeChange(map, base, straight, base, around)[0]).toBe("Go through C Garage instead of C Lobby");
  });
  it("says how much wider a path goes through the same places", () => {
    const wide = path([0, 0], [3000, 600], [6000, 0]);
    expect(describeChange(map, base, straight, base, wide)[0]).toMatch(/^Go 6 m wider near C (Long|Lobby)$/);
  });
  it("lists the search's smokes in time order, two at the same place and time as one line", () => {
    const sm = (id: string, x: number, t0: number): Smoke => ({ id, x, y: 0, r: 410, t0, t1: t0 + 15 });
    const lines = describeChange(map, base, straight, { ...base, leave: 11 }, straight, [sm("auto2", 6000, 20), sm("auto1", 6000, 20), sm("mine", 2000, 5)]);
    expect(lines).toEqual(["Leave 6 seconds later", "Two smokes C Site 20 s in"]);
    const two = describeChange(map, base, straight, base, straight, [sm("auto1", 6000, 25), sm("auto2", 2000, 8)]);
    expect(two).toEqual(["Smoke C Long 8 s in", "Smoke C Site 25 s in"]);
  });
});

describe("places along a path", () => {
  it("come in order, start at spawn and skip a one-off blip", () => {
    expect(regionsAlong(map, straight)).toEqual(["spawn", "C Long", "C Lobby", "C Site"]);
  });
});
