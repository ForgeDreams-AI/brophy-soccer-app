import { describe, it, expect } from "vitest";
import { teamMetrics, resultOf, formulaFor, pairKeeperSaves } from "./teamMetrics";
import { prepareGame } from "./confidence";
import { roundPct } from "./definitions";
import { acpGame, ACP_EXPECTED as X, spatialGame, mkGame, E, M } from "./__fixtures__/synthetic";

const run = (game, events, review) => { const { norm, lineup } = prepareGame(game, events, review); return teamMetrics(norm, lineup); };

describe("teamMetrics — ACP-shaped synthetic game reproduces the published totals", () => {
  const { game, events } = acpGame();
  const t = run(game, events);
  const v = (k) => t.metrics[k].value;
  it("row count and score", () => {
    expect(events).toHaveLength(X.rows);
    expect(t.score).toEqual(X.score);
    expect(resultOf(t.score, t.shootout)).toBe("L");
  });
  it("shots by outcome, each counted once", () => {
    expect(v("shots")).toBe(X.shots);
    expect([v("shotsGoal"), v("shotsSaved"), v("shotsOff"), v("shotsBlocked")]).toEqual([X.goal, X.saved, X.off, X.blocked]);
    expect(v("shotsOnTarget")).toBe(X.onTarget);
    expect(t.metrics.shots.eventIds).toHaveLength(11);
  });
  it("their shots and shots on target (saves are their shots on target, not added twice)", () => {
    expect(v("oppShots")).toBe(X.oppShots);
    expect(v("oppShotsOnTarget")).toBe(X.oppOnTarget);
    expect(v("shotDiff")).toBe(-1);
  });
  it("passes, recoveries, losses and the retention proxy 398/520 ≈ 76.5% (77% displayed)", () => {
    expect(v("recoveries")).toBe(X.recoveries);
    expect(v("losses")).toBe(X.losses);
    const r = t.metrics.retention;
    expect([r.num, r.den]).toEqual([X.retention.num, X.retention.den]);
    expect(r.value).toBeCloseTo(76.538, 2);
    expect(roundPct(r.value)).toBe(77);
    expect(r.label).toMatch(/proxy/i);
  });
  it("corners, possession and percentages", () => {
    expect([v("corners"), v("oppCorners")]).toEqual([X.corners, X.oppCorners]);
    expect(v("possession")).toBe(X.possessionPct);
    expect(v("blockedPct")).toBeCloseTo(600 / 11, 6);
    expect(v("conversion")).toBeCloseTo(100 / 11, 6);
  });
  it("possession chains: 133, 11 ending in a shot, 122 in a loss", () => {
    expect(v("possessions")).toBe(X.possessions);
    expect(t.metrics.chainShotRate.num).toBe(11);
    expect(t.metrics.chainLossRate.num).toBe(122);
    expect(t.metrics.passesPerPossession.value).toBeCloseTo(398 / 133, 9);
    expect(t.metrics.attemptsPerPossession.value).toBeCloseTo(11 / 133, 9);
    expect(t.metrics.turnoverRate.value).toBeCloseTo(122 / 133, 9);
    expect(t.possession.startTypes).toMatchObject({ regain: 128, restart: 5 });
  });
  it("every metric names a formula the registry can explain", () => {
    for (const m of Object.values(t.metrics)) { expect(formulaFor(m.formula), m.key).toBeTruthy(); expect(m.label).toBeTruthy(); }
  });
  it("big chances are available (game is from 2026-12-15)", () => {
    expect(t.extendedTracking).toBe(true);
    expect(t.metrics.bigChances).toMatchObject({ available: true, value: 0 });
  });
});

describe("teamMetrics — spatial fixture", () => {
  it("11 attempts with valid spots → 11 mapped, including the 6 blocked", () => {
    const { game, events } = spatialGame();
    const t = run(game, events);
    expect(t.metrics.spatialCoverage).toMatchObject({ num: 11, den: 11 });
    expect(t.metrics.shotsBlocked.value).toBe(6);
    const blockedIds = new Set(t.metrics.shotsBlocked.eventIds);
    expect(t.metrics.spatialCoverage.eventIds.filter((id) => blockedIds.has(id))).toHaveLength(6);
  });
  it("invalid or missing spots are not mapped", () => {
    const t = run(mkGame(), [E("shot_on", M, { uid: "s1", x: 1.3, y: 0.1 }), E("shot_blocked", 2 * M, { uid: "s1" }), E("goal", 3 * M, { uid: "s2", x: 0.5, y: 0.1 })]);
    expect(t.metrics.spatialCoverage).toMatchObject({ num: 1, den: 3 });
  });
});

describe("teamMetrics — edge cases", () => {
  it("empty game: counts are 0, ratios unavailable (never 0%)", () => {
    const t = run(mkGame({ possession: null }), []);
    expect(t.metrics.shots.value).toBe(0);
    expect(t.metrics.onTargetPct).toMatchObject({ available: false, value: null });
    expect(t.metrics.retention.available).toBe(false);
    expect(t.metrics.possession.available).toBe(false);
    expect(t.metrics.possessions.available).toBe(false);
  });
  it("own goals: count for the score, not as attempts", () => {
    const t = run(mkGame(), [E("goal", M, { how: "own" }), E("opp_goal", 2 * M, { how: "own" }), E("goal", 3 * M, { uid: "s1" })]);
    expect(t.score).toEqual({ us: 2, them: 1 });
    expect(t.metrics.shots.value).toBe(1);
    expect(t.metrics.oppShots.value).toBe(0);
    expect(t.metrics.goalsFor.note).toMatch(/own goal/);
  });
  it("shootouts decide a level game but are never goals or shots", () => {
    const t = run(mkGame({ shootout: { kicks: [{ s: "us", ok: true }, { s: "them", ok: false }] } }), [E("goal", M, { uid: "s1" }), E("opp_goal", 2 * M)]);
    expect(t.score).toEqual({ us: 1, them: 1 });
    expect(t.shootout).toEqual({ us: 1, them: 0 });
    expect(resultOf(t.score, t.shootout)).toBe("W");
    expect(t.metrics.shots.value).toBe(1);
  });
  it("extended stats are 'not tracked' before 2026-12-15, not zero", () => {
    const t = run(mkGame({ date: "2026-11-01" }), [E("goal", M, { uid: "s1" })]);
    expect(t.metrics.bigChances).toMatchObject({ available: false, value: null });
    expect(t.metrics.bigChances.note).toMatch(/Not tracked/);
  });
  it("possession % is time based from the game doc", () => {
    expect(run(mkGame({ possession: { usMs: 3 * M, themMs: M } }), []).metrics.possession.value).toBe(75);
  });
  it("review exclusions and corrections flow through", () => {
    const ev = [E("shot_on", M, { uid: "s1", id: "a" }), E("shot_off", 2 * M, { uid: "s1", id: "b" })];
    const t = run(mkGame(), ev, { excluded: { a: "duplicate" }, corrections: { b: { set: { type: "shot_blocked" } } } });
    expect(t.metrics.shots.value).toBe(1);
    expect(t.metrics.shotsBlocked.eventIds).toEqual(["b"]);
  });
  it("their keeper's saves: a matched save is the same shot; an unmatched one is a saved attempt, shooter unknown, and is labelled", () => {
    const ev = [E("shot_on", M, { uid: "s1" }), E("opp_save", M + 5000), E("opp_save", 30 * M)];
    expect(pairKeeperSaves(ev).unmatched).toHaveLength(1);
    const t = run(mkGame(), ev);
    expect(t.metrics.shots.value).toBe(2);
    expect(t.metrics.shotsSaved.value).toBe(2);
    expect(t.metrics.shotsOnTarget.value).toBe(2);
    expect(t.metrics.shots.note).toMatch(/1 'Their keeper save'/);
  });
});
