import { describe, it, expect } from "vitest";
import { seasonAnalysis, gameNumbers, windowMetrics } from "./seasonAnalysis";
import { prepareGame } from "./confidence";
import { mkGame, E, M, pass, lost, won } from "./__fixtures__/synthetic";

const G = (i, x = {}) => mkGame({ id: `g${i}`, date: `2026-12-${String(i).padStart(2, "0")}`, ...x });
const norms = (specs) => specs.map(([g, ev]) => prepareGame(g, ev.map((e) => ({ ...e, gameId: g.id }))).norm);

// A game with `s` shots (b of them blocked), `o` opponent shots, and a few
// possessions (2 possession chains: one loss, one ending in the first shot).
const game = (i, { s = 2, b = 0, o = 1, us = 0, them = 0, chains = true, x = {} } = {}) => [G(i, x), [
  ...(chains ? [won(M, "s1"), pass(M + 1000, "s1", "s2"), lost(M + 2000, "s2"), won(2 * M, "s3")] : []),
  ...Array.from({ length: s }, (_, k) => E(k < b ? "shot_blocked" : "shot_off", 3 * M + k * 1000, { uid: "s3" })),
  ...Array.from({ length: o }, (_, k) => E("opp_shot", 20 * M + k * 1000)),
  ...Array.from({ length: us }, (_, k) => E("goal", 30 * M + k * 1000, { uid: "s4" })),
  ...Array.from({ length: them }, (_, k) => E("opp_goal", 50 * M + k * 1000)),
]];

describe("season windows", () => {
  const specs = [];
  for (let i = 1; i <= 12; i++) specs.push(game(i, { s: i > 7 ? 4 : 2, b: i > 7 ? 2 : 0, us: i % 3 === 0 ? 1 : 0, them: i % 4 === 0 ? 1 : 0 }));
  const sa = seasonAnalysis(norms(specs));
  it("latest five vs the five before, newest first", () => {
    expect(sa.recent.gameIds).toEqual(["g12", "g11", "g10", "g9", "g8"]);
    expect(sa.previous.gameIds).toEqual(["g7", "g6", "g5", "g4", "g3"]);
    expect(sa.finals).toBe(12);
  });
  it("record and goals", () => {
    // g12: 1–1 D; g11 L? no: 11%3≠0, 11%4≠0 → 0–0 D; g10 D; g9 W; g8 L.
    expect(sa.recent.record).toMatchObject({ W: 1, D: 3, L: 1, goalsFor: 2, goalsAgainst: 2 });
  });
  it("pooled shot metrics with eligible match counts", () => {
    const r = sa.recent.metrics;
    // 20 shots + 2 goals (g12, g9) = 22 attempts; 10 blocked. Their attempts: 5 shots + 2 goals.
    expect(r.blockedShare).toMatchObject({ num: 10, den: 22, eligibleGames: 5 });
    expect(r.blockedShare.value).toBeCloseTo(1000 / 22, 9);
    expect(r.shotDiffPerGame.value).toBe((22 - 7) / 5);
    expect(sa.compare.blockedShare).toMatchObject({ previous: 0, recentGames: 5, previousGames: 5 });
    expect(sa.compare.blockedShare.delta).toBeCloseTo(1000 / 22, 9);
  });
  it("chance creation and turnover rate per possession (pooled)", () => {
    const r = sa.recent.metrics;
    // Each game: 2 chains (won → pass → lost; won → shot …) plus rebounds after blocked shots.
    expect(r.turnoverRate.num).toBe(5);
    expect(r.turnoverRate.den).toBe(sa.perGame.slice(0, 5).reduce((n, g) => n + g.possessions, 0));
    expect(r.shotsPerPossession.num).toBe(22);
  });
  it("possession % pools time, not an average of percentages", () => {
    const rows = [gameNumbers(prepareGame(G(1, { possession: { usMs: 30 * M, themMs: 10 * M } }), []).norm), gameNumbers(prepareGame(G(2, { possession: { usMs: 10 * M, themMs: 30 * M } }), []).norm), gameNumbers(prepareGame(G(3, { possession: { usMs: 10 * M, themMs: 10 * M } }), []).norm)];
    // mean of % would be (75 + 25 + 50) / 3 = 50; pooled = 50 / 100 = 50 (equal here) — use unequal lengths:
    rows[2].usMs = 40 * M; rows[2].themMs = 0;
    expect(windowMetrics(rows).metrics.possessionPct.value).toBeCloseTo(80 / 120 * 100, 9);
  });
});

describe("eligibility, squads and definitions", () => {
  it("matches without possession taps don't count toward per-possession metrics", () => {
    const sa = seasonAnalysis(norms([game(1), game(2, { chains: false }), game(3)]));
    expect(sa.recent.metrics.turnoverRate.eligibleGames).toBe(2);
    expect(sa.recent.metrics.onTargetPct.eligibleGames).toBe(3);
  });
  it("big chances only over games where they were tracked", () => {
    const sa = seasonAnalysis(norms([game(1, { x: { date: "2026-11-01" } }), [G(20, { date: "2026-12-20" }), [E("big_chance", M, { uid: "s1" }), E("shot_off", 2 * M, { uid: "s1" })]]]));
    expect(sa.recent.metrics.bigChancesPerGame).toMatchObject({ value: 1, eligibleGames: 1 });
    const old = seasonAnalysis(norms([game(1, { x: { date: "2026-11-01" } })]));
    expect(old.recent.metrics.bigChancesPerGame).toMatchObject({ value: null, available: false, eligibleGames: 0 });
  });
  it("never mixes squads", () => {
    expect(() => seasonAnalysis(norms([game(1), game(2, { x: { teamId: "jv" } })]))).toThrow(/one squad/);
  });
  it("only finals; short seasons are flagged; empty season is safe", () => {
    const sa = seasonAnalysis(norms([game(1), game(2, { x: { status: "live" } })]));
    expect(sa.finals).toBe(1);
    expect(sa.notes.join(" ")).toMatch(/only 1 of 5/);
    expect(sa.notes.join(" ")).toMatch(/Previous window: no games yet/);
    expect(sa.compare.onTargetPct.delta).toBeNull();
    const empty = seasonAnalysis([]);
    expect(empty.recent.metrics.onTargetPct.available).toBe(false);
  });
  it("a final with no events at all doesn't count toward shot metrics", () => {
    const sa = seasonAnalysis(norms([game(1), [G(2), []]]));
    expect(sa.recent.games).toBe(2);
    expect(sa.recent.metrics.shotDiffPerGame.eligibleGames).toBe(1);
  });
});
