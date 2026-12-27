import { describe, expect, it } from "vitest";
import { priorMask } from "../src/engine/prior";

describe("Black Box never sees the future", () => {
  const rounds = [
    { date: "2025-03-01T10:00:00Z", series: "1" },
    { date: "2025-03-08T10:00:00Z", series: "2" },
    { date: "2025-03-08T23:00:00Z", series: "3" }, // same day as the match, later in the day
    { date: "2025-03-08T09:00:00Z", series: "9" }, // the match itself
    { date: "2025-04-01T10:00:00Z", series: "4" },
  ];
  it("keeps only rounds from earlier days and other series", () => {
    expect([...priorMask(rounds, "2025-03-08T09:00:00Z", "9")]).toEqual([1, 0, 0, 0, 0]);
  });
  it("excludes the match's own series even if its date were earlier", () => {
    expect([...priorMask([{ date: "2025-01-01T00:00:00Z", series: "9" }], "2025-03-08T09:00:00Z", "9")]).toEqual([0]);
  });
});
