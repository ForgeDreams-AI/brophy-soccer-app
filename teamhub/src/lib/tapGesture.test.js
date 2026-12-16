import { describe, it, expect } from "vitest";
import { createTapTracker, DOUBLE_TAP_MS } from "./tapGesture.js";

describe("tap tracker (single = pass, double = action grid)", () => {
  it("first tap on a player is a single", () => {
    const t = createTapTracker();
    expect(t.tap("a", 1000)).toBe("single");
  });

  it("second tap on the same player inside the window is a double", () => {
    const t = createTapTracker();
    expect(t.tap("a", 1000)).toBe("single");
    expect(t.tap("a", 1000 + DOUBLE_TAP_MS)).toBe("double");
  });

  it("fast passing between different players stays single", () => {
    const t = createTapTracker();
    expect(t.tap("a", 1000)).toBe("single");
    expect(t.tap("b", 1100)).toBe("single");
    expect(t.tap("c", 1200)).toBe("single");
    expect(t.tap("a", 1300)).toBe("single");
  });

  it("same player again after the window is a new single", () => {
    const t = createTapTracker();
    expect(t.tap("a", 1000)).toBe("single");
    expect(t.tap("a", 1000 + DOUBLE_TAP_MS + 1)).toBe("single");
  });

  it("third tap after a double starts fresh", () => {
    const t = createTapTracker();
    t.tap("a", 1000);
    expect(t.tap("a", 1200)).toBe("double");
    expect(t.tap("a", 1400)).toBe("single");
    expect(t.tap("a", 1600)).toBe("double");
  });

  it("opponent tile uses its own key", () => {
    const t = createTapTracker();
    expect(t.tap("__opp__", 1000)).toBe("single");
    expect(t.tap("a", 1100)).toBe("single");
    expect(t.tap("__opp__", 1200)).toBe("single");
    expect(t.tap("__opp__", 1400)).toBe("double");
  });
});
