import { describe, it, expect } from "vitest";
import { epley1RM, detectPRs, resolveLoad, seedLogSets } from "./lifting";

describe("estimated 1RM and PRs", () => {
  it("a single rep is the max itself, not an estimate above it", () => {
    expect(epley1RM(225, 1)).toBe(225);
    expect(epley1RM(225, 5)).toBe(263);
    expect(epley1RM("", 5)).toBe(0);
  });
  it("matching your max for one rep is not a new PR", () => {
    const maxes = { squat: { value: 225, unit: "lb" } };
    expect(detectPRs([{ exerciseId: "squat", name: "Squat", sets: [{ weight: 225, reps: 1 }] }], maxes)).toEqual([]);
    expect(detectPRs([{ exerciseId: "squat", name: "Squat", sets: [{ weight: 230, reps: 1 }] }], maxes)).toHaveLength(1);
  });
});

describe("percent loads", () => {
  it("resolves off the athlete's max and never shows NaN", () => {
    expect(resolveLoad({ loadMode: "percent", pct: "70%", exerciseId: "s" }, { s: { value: 200 } })).toMatchObject({ resolved: 140, unit: "lb" });
    expect(resolveLoad({ loadMode: "percent", pct: "heavy" }).weight).toBe("heavy%");
    expect(seedLogSets({ sets: "3", reps: "8-10", loadMode: "percent", pct: "70", exerciseId: "s" }, { s: { value: 200 } })).toEqual([
      { weight: "140", reps: "8", rpe: "" }, { weight: "140", reps: "8", rpe: "" }, { weight: "140", reps: "8", rpe: "" },
    ]);
  });
});
