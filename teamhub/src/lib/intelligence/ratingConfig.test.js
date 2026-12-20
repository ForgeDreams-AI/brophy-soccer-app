import { describe, it, expect } from "vitest";
import { PILOT_CONFIG, CATEGORIES, OUTFIELD_ROLES, ROLE_LABEL, validateWeights, weightsFor, baselinesFor, roleFor, bandFor } from "./ratingConfig";

describe("pilot config", () => {
  it("is versioned and valid: every role column totals 100, keeper separate", () => {
    expect(PILOT_CONFIG.version).toBe("pilot-1");
    expect(validateWeights(PILOT_CONFIG)).toEqual([]);
    for (const r of OUTFIELD_ROLES) expect(Object.keys(PILOT_CONFIG.weights[r]).sort()).toEqual([...CATEGORIES].sort());
    expect(Object.values(PILOT_CONFIG.gk.weights).reduce((a, b) => a + b, 0)).toBe(100);
    expect(PILOT_CONFIG.minMinutes).toBe(20);
  });
  it("matches the brief's weight table", () => {
    expect(PILOT_CONFIG.weights.CB).toEqual({ finishing: 5, creativity: 5, distribution: 20, ballSecurity: 15, defending: 30, duels: 20, discipline: 5 });
    expect(PILOT_CONFIG.weights.ST).toEqual({ finishing: 40, creativity: 15, distribution: 5, ballSecurity: 15, defending: 5, duels: 15, discipline: 5 });
    expect(PILOT_CONFIG.weights.CAM.creativity).toBe(30);
    expect(PILOT_CONFIG.weights.W.finishing).toBe(25);
    expect(ROLE_LABEL.FB).toBe("FB / wingback fallback");
  });
  it("validateWeights reports columns that are not 100, unknown categories, negatives and missing roles", () => {
    const bad = { ...PILOT_CONFIG, weights: { ...PILOT_CONFIG.weights, CB: { ...PILOT_CONFIG.weights.CB, defending: 31 }, ST: { ...PILOT_CONFIG.weights.ST, pace: 0 } } };
    const errs = validateWeights(bad);
    expect(errs.some((e) => e.startsWith("CB: weights total 101"))).toBe(true);
    expect(errs.some((e) => e.includes('unknown category "pace"'))).toBe(true);
    const neg = { ...PILOT_CONFIG, weights: { ...PILOT_CONFIG.weights, CM: { ...PILOT_CONFIG.weights.CM, finishing: -10, creativity: 40 } } };
    expect(validateWeights(neg).some((e) => e.includes("must be a number ≥ 0"))).toBe(true);
    const rest = Object.fromEntries(Object.entries(PILOT_CONFIG.weights).filter(([k]) => k !== "W"));
    expect(validateWeights({ ...PILOT_CONFIG, weights: rest })).toContain("W: missing role");
    expect(validateWeights({ ...PILOT_CONFIG, gk: { ...PILOT_CONFIG.gk, weights: { shotStopping: 50 } } }).some((e) => e.startsWith("GK: weights total 50"))).toBe(true);
    expect(validateWeights({ ...PILOT_CONFIG, version: "" })).toContain("config: missing version");
  });
  it("DEF generic = average of CB and FB columns and still totals 100", () => {
    const d = weightsFor("DEF");
    expect(d.defending).toBe(27.5);
    expect(Object.values(d).reduce((a, b) => a + b, 0)).toBe(100);
    expect(baselinesFor("DEF").distribution[0]).toBe(12);
    expect(weightsFor("XX")).toBeNull();
  });
});

describe("role mapping", () => {
  it.each([
    ["GK", "GK", "GK", false], ["CB", "DEF", "CB", false], ["LCB", "DEF", "CB", false], ["LB", "DEF", "FB", false], ["RB", "DEF", "FB", false],
    ["LWB", "DEF", "FB", true], ["DM", "MID", "CDM", false], ["CM", "MID", "CM", false], ["LM", "MID", "W", false], ["RM", "MID", "W", false],
    ["AM", "MID", "CAM", false], ["LW", "FWD", "W", false], ["RW", "FWD", "W", false], ["ST", "FWD", "ST", false],
  ])("%s (%s) → %s", (label, group, role, fallback) => {
    expect(roleFor(label, group)).toMatchObject({ role, fallback, source: "label" });
  });
  it("wide midfielders are documented as wingers", () => {
    expect(roleFor("LM", "MID").note).toMatch(/winger/);
  });
  it("no label → group fallback (marked), unknown → withheld", () => {
    expect(roleFor(null, "DEF")).toMatchObject({ role: "DEF", fallback: true, source: "group" });
    expect(roleFor("", "MID")).toMatchObject({ role: "CM", fallback: true });
    expect(roleFor(undefined, "FWD")).toMatchObject({ role: "ST", fallback: true });
    expect(roleFor(null, "GK")).toMatchObject({ role: "GK", fallback: false });
    expect(roleFor(null, null)).toMatchObject({ role: null, source: null });
    expect(roleFor("??", "")).toMatchObject({ role: null });
  });
});

describe("bands (provisional, uncalibrated)", () => {
  it.each([[10, "Exceptional"], [9.5, "Exceptional"], [9.4, "Outstanding"], [8.0, "Excellent"], [7.9, "Very good"], [7.0, "Good"], [6.9, "Average"], [6.5, "Average"], [6.4, "Below average"], [6.0, "Below average"], [5.9, "Poor"], [5.0, "Poor"], [4.9, "Very poor"], [0, "Very poor"]])("%f → %s", (v, label) => {
    expect(bandFor(v)).toBe(label);
  });
  it("no score, no band; flagged as not calibrated", () => {
    expect(bandFor(null)).toBeNull();
    expect(PILOT_CONFIG.bandsCalibrated).toBe(false);
  });
});
