import { describe, it, expect } from "vitest";
import { playerMetrics, playerGameLine, poolLines, linkedAssists, per80 } from "./playerMetrics";
import { prepareGame } from "./confidence";
import { mkGame, E, M, pass, won, lost, STARTERS, acpGame } from "./__fixtures__/synthetic";

const build = (specs) => {
  const pairs = specs.map(({ game, events }) => prepareGame(game, events));
  return { norms: pairs.map((p) => p.norm), lineups: pairs.map((p) => p.lineup) };
};
const G = (i, x = {}) => mkGame({ id: `g${i}`, date: `2026-12-${String(10 + i).padStart(2, "0")}`, ...x });
const ev = (i, list) => list.map((e) => ({ ...e, gameId: `g${i}` }));

describe("per-80 and percentages are pooled", () => {
  // s1 plays 80' in g1 (2 goals from 4 shots) and 20' in g2 (0 from 1).
  const { norms, lineups } = build([
    { game: G(1), events: ev(1, [E("goal", M, { uid: "s1", ts: 10 }), E("assist", M, { uid: "s2", ts: 11 }), E("goal", 2 * M, { uid: "s1" }), E("shot_off", 3 * M, { uid: "s1" }), E("shot_blocked", 4 * M, { uid: "s1" })]) },
    { game: G(2), events: ev(2, [E("sub", 20 * M, { outUid: "s1", inUid: "b1" }), E("shot_on", 5 * M, { uid: "s1" })]) },
  ]);
  const pm = playerMetrics(norms, lineups, { minMinutes: 60 });
  const p = pm.players.s1;
  it("totals, minutes, starts", () => {
    expect(p.games).toBe(2); expect(p.starts).toBe(2); expect(p.subAppearances).toBe(0);
    expect(p.minutesMs).toBe(100 * M);
    expect(p.stats.goals.total).toBe(2); expect(p.stats.shots.total).toBe(5);
  });
  it("per 80 = total × 80 ÷ pooled minutes (not the mean of per-game rates)", () => {
    expect(p.stats.goals.per80).toBeCloseTo(2 * 80 / 100, 12);
    expect(p.stats.shots.per80).toBeCloseTo(5 * 80 / 100, 12);
    expect(p.stats.goals.perGame).toBe(1);
  });
  it("percentages pooled across games, never per 80", () => {
    expect(p.pcts.conversion).toMatchObject({ num: 2, den: 5, value: 40 });
    expect(p.pcts.shotAccuracy).toMatchObject({ num: 3, den: 5, value: 60 });
    expect(p.pcts.retention).toMatchObject({ available: false, value: null });
  });
  it("assists only when linked to a goal", () => {
    expect(pm.players.s2.stats.assists.total).toBe(1);
  });
  it("sub appearance counted for the player coming on", () => {
    expect(pm.players.b1).toMatchObject({ games: 1, starts: 0, subAppearances: 1, minutesMs: 60 * M });
  });
  it("min-minutes eligibility and leaders skip tiny samples", () => {
    expect(pm.players.s1.eligibleForRanking).toBe(true);
    const tiny = build([{ game: G(3), events: ev(3, [E("sub", 75 * M, { outUid: "s3", inUid: "b2" }), E("goal", 78 * M, { uid: "b2" })]) }]);
    const t = playerMetrics(tiny.norms, tiny.lineups, { minMinutes: 60 });
    expect(t.players.b2.eligibleForRanking).toBe(false);
    expect(t.players.b2.stats.goals.per80).toBeCloseTo(1 * 80 / 5, 9);
    expect(t.leaders("goals").map((l) => l.uid)).not.toContain("b2");
  });
});

describe("game lines", () => {
  it("lone assist not counted; reported as unlinked", () => {
    const events = [E("assist", M, { uid: "s2", ts: 999 })];
    expect(linkedAssists(events)).toMatchObject({ linked: [], unlinked: [{ uid: "s2" }] });
    const { norm, lineup } = prepareGame(mkGame(), events);
    expect(playerGameLine(norm, lineup, "s2").counts.assists).toBe(0);
  });
  it("passes sent/received, recoveries, losses; self-passes ignored", () => {
    const { norm, lineup } = prepareGame(mkGame(), [won(M, "s1"), pass(M + 1, "s1", "s2"), pass(M + 2, "s2", "s1"), lost(M + 3, "s1"), E("pass", M + 4, { uid: "s3", toUid: "s3" })]);
    const l = playerGameLine(norm, lineup, "s1");
    expect(l.counts).toMatchObject({ passes: 1, received: 1, recoveries: 1, losses: 1 });
    expect(playerGameLine(norm, lineup, "s3").counts.passes).toBe(0);
  });
  it("plus/minus and on-field shots both ways use the line-up spells", () => {
    const { norm, lineup } = prepareGame(mkGame(), [E("sub", 30 * M, { outUid: "s1", inUid: "b1" }), E("goal", 10 * M, { uid: "s2" }), E("opp_goal", 50 * M), E("opp_shot", 60 * M), E("shot_off", 20 * M, { uid: "s3" })]);
    const a = playerGameLine(norm, lineup, "s1"); const b = playerGameLine(norm, lineup, "b1");
    expect([a.plusMinus, b.plusMinus]).toEqual([1, -1]);
    expect([a.counts.onShotsFor, a.counts.onShotsAgainst, b.counts.onShotsFor, b.counts.onShotsAgainst]).toEqual([2, 0, 0, 2]);
  });
  it("zero minutes: per 80 is unavailable, not infinite", () => {
    const { norm, lineup } = prepareGame(mkGame({ clock: { elapsedMs: 0 } }), [E("goal", 0, { uid: "s1" })]);
    const pooled = poolLines([playerGameLine(norm, lineup, "s1")]);
    expect(pooled.stats.goals.total).toBe(1);
    expect(pooled.stats.goals.per80).toBeNull();
    expect(per80(3, 0)).toBeNull();
  });
  it("position minutes from formation slots", () => {
    const slots = STARTERS.map((u, i) => ({ id: `sl${i}`, uid: u, label: i === 10 ? "GK" : i < 4 ? "DEF" : "MID", group: i === 10 ? "GK" : i < 4 ? "DEF" : "MID" }));
    const { norm, lineup } = prepareGame(mkGame({ slots }), [E("move", 40 * M, { uid: "s1", slotId: "sl5" })]);
    const l = playerGameLine(norm, lineup, "s1");
    expect(l.positionsMs).toEqual({ DEF: 40 * M, MID: 40 * M });
  });
});

describe("extended stats and coverage", () => {
  const { norms, lineups } = build([
    { game: G(1, { date: "2026-12-01" }), events: ev(1, [E("goal", M, { uid: "s1" })]) },
    { game: G(2, { date: "2026-12-16" }), events: ev(2, [E("tackle", M, { uid: "s1" }), E("tackle", 2 * M, { uid: "s1" })]) },
  ]);
  const p = playerMetrics(norms, lineups).players.s1;
  it("tackles per 80 use only minutes from trackable games", () => {
    expect(p.stats.tackles).toMatchObject({ total: 2, games: 1, minutesMs: 80 * M, available: true });
    expect(p.stats.tackles.per80).toBe(2);
    expect(p.coverage).toEqual({ extendedGames: 1, games: 2 });
  });
  it("no trackable game → not tracked (null), never 0", () => {
    const one = build([{ game: G(1, { date: "2026-12-01" }), events: ev(1, [E("goal", M, { uid: "s1" })]) }]);
    const s = playerMetrics(one.norms, one.lineups).players.s1.stats.tackles;
    expect(s).toMatchObject({ total: null, available: false });
  });
});

describe("windows: last 3 vs previous 3", () => {
  const specs = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ game: G(i), events: ev(i, i <= 3 ? [E("shot_off", M, { uid: "s1" })] : i === 7 ? [E("sub", 0, { outUid: "s1", inUid: "b1" })] : [E("shot_off", M, { uid: "s1" }), E("shot_off", 2 * M, { uid: "s1" })]) }));
  const { norms, lineups } = build(specs);
  const pm = playerMetrics(norms, lineups);
  it("newest three team games vs the three before, with appearances and minutes", () => {
    const w = pm.compareWindows("s1", 3);
    expect(w.recent.gameIds).toEqual(["g7", "g6", "g5"]);
    expect(w.previous.gameIds).toEqual(["g4", "g3", "g2"]);
    expect(w.recent).toMatchObject({ appearances: 2, minutesMs: 160 * M });
    expect(w.previous).toMatchObject({ appearances: 3, minutesMs: 240 * M });
    expect(w.recent.stats.shots.total).toBe(4);
    expect(w.deltaPer80.shots).toBeCloseTo(4 * 80 / 160 - 4 * 80 / 240, 12);
    expect(w.comparable).toBe(true);
  });
  it("lastN and history", () => {
    expect(pm.lastN("s1", 5).teamGames).toBe(5);
    expect(pm.players.s1.history.map((h) => h.gameId)[0]).toBe("g6"); // no minutes or events in g7
  });
  it("short seasons say so", () => {
    const few = build(specs.slice(0, 4));
    expect(playerMetrics(few.norms, few.lineups).compareWindows("s1", 3).notes[0]).toMatch(/Only 4 finished games/);
  });
  it("live games are left out unless asked", () => {
    const live = build([{ game: G(1, { status: "live" }), events: ev(1, [E("goal", M, { uid: "s1" })]) }]);
    expect(playerMetrics(live.norms, live.lineups).games).toBe(0);
    expect(playerMetrics(live.norms, live.lineups, { includeLive: true }).games).toBe(1);
  });
});

describe("ACP-shaped game: player totals add up to the team totals", () => {
  it("passes, recoveries, losses, key passes, subs", () => {
    const { game, events } = acpGame();
    const { norms, lineups } = build([{ game, events }]);
    const pm = playerMetrics(norms, lineups);
    const sum = (k) => Object.values(pm.players).reduce((n, p) => n + (p.stats[k].total || 0), 0);
    expect([sum("passes"), sum("received"), sum("recoveries"), sum("losses"), sum("keyPasses"), sum("shots"), sum("goals"), sum("assists")]).toEqual([398, 398, 128, 122, 7, 11, 1, 1]);
    expect(lineups[0].issues).toEqual([]);
    const total = Object.values(pm.players).reduce((n, p) => n + p.minutesMs, 0);
    expect(total).toBe(11 * 80 * M);
    expect(Object.values(pm.players).filter((p) => p.subAppearances > 0).length).toBe(7);
  });
});
