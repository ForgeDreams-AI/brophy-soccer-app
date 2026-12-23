import { describe, expect, it } from "vitest";
import { TOUCH_DRILLS, TOUCH_GROUPS, quickSession } from "./touchDrills";

describe("built-in ball work", () => {
  it("every drill is complete and in a known group", () => {
    const groups = new Set(TOUCH_GROUPS.map((g) => g.id));
    const ids = new Set();
    for (const d of TOUCH_DRILLS) {
      expect(groups.has(d.group)).toBe(true);
      expect(ids.has(d.id)).toBe(false); ids.add(d.id);
      expect(d.min).toBeGreaterThan(0);
      expect(d.gear).toContain("Ball");
      expect(d.steps.length).toBeGreaterThan(0);
      expect(d.cues.length).toBeGreaterThan(0);
    }
    for (const g of groups) expect(TOUCH_DRILLS.some((d) => d.group === g)).toBe(true);
  });
  it("quick session takes one drill from each group", () => {
    const q = quickSession();
    expect(q.map((d) => d.group)).toEqual(["mastery", "wall", "dribbling", "turns", "juggling"]);
    expect(q.reduce((n, d) => n + d.min, 0)).toBe(16);
  });
});
