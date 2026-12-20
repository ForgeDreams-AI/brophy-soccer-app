import { describe, it, expect } from "vitest";
import { possessionChains, possessionAnalysis, pooledBuckets, bucketOf } from "./possessionAnalysis";
import { normalizeGame } from "./eventNormalization";
import { mkGame, E, M, pass, won, lost, acpGame } from "./__fixtures__/synthetic";

const chains = (ev, g = mkGame()) => possessionChains(normalizeGame(g, ev));
const S = 1000;

describe("possession chains", () => {
  it("acceptance drill: #4 → #6 → #10 → Blocked is one chain, 2 passes, ending in a shot", () => {
    const c = chains([pass(10 * S, "s4", "s6"), pass(12 * S, "s6", "s10"), E("shot_blocked", 14 * S, { uid: "s10" })]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ passes: 2, outcome: "shot", startType: "restart", players: ["s4", "s6", "s10"], durationMs: 4 * S });
  });
  it("#4 → opponent → #6: a loss ends the chain, the recovery starts a new one, no pass across", () => {
    const c = chains([pass(S, "s2", "s4"), lost(3 * S, "s4"), won(9 * S, "s6"), pass(11 * S, "s6", "s7")]);
    expect(c.map((x) => [x.outcome, x.startType, x.passes])).toEqual([["loss", "restart", 1], ["period_end", "regain", 1]]);
  });
  it("a tap right after our blocked shot starts a 'rebound' chain; the first shot isn't counted twice", () => {
    const c = chains([pass(S, "s1", "s2"), E("shot_blocked", 2 * S, { uid: "s2" }), E("shot_on", 3 * S, { uid: "s3" })]);
    expect(c.map((x) => [x.outcome, x.startType])).toEqual([["shot", "restart"], ["shot", "rebound"]]);
    expect(possessionAnalysis(normalizeGame(mkGame(), [pass(S, "s1", "s2"), E("shot_blocked", 2 * S, { uid: "s2" }), E("shot_on", 3 * S, { uid: "s3" })])).endingInShot).toBe(2);
  });
  it("after a saved shot the next chain start is 'unknown' (keeper may have it)", () => {
    const c = chains([E("shot_on", S, { uid: "s2" }), pass(5 * S, "s3", "s4")]);
    expect(c[1].startType).toBe("unknown");
  });
  it("dead ball, set pieces, fouls and subs are stoppages", () => {
    for (const t of ["dead", "corner", "foul_won", "opp_foul", "offside"]) {
      const c = chains([pass(S, "s1", "s2"), E(t, 2 * S, { uid: t === "foul_won" || t === "offside" ? "s2" : undefined }), pass(3 * S, "s2", "s3")]);
      expect(c.map((x) => x.outcome), t).toEqual(["stoppage", "period_end"]);
      expect(c[1].startType).toBe("restart");
    }
    const c = chains([pass(S, "s1", "s2"), E("sub", 2 * S, { outUid: "s5", inUid: "b1" }), pass(3 * S, "s2", "s3")]);
    expect(c[0].outcome).toBe("stoppage");
  });
  it("a broken carrier sequence (missed tap / dead-ball clear without an event) starts a new chain", () => {
    const c = chains([pass(S, "s1", "s2"), pass(2 * S, "s7", "s8")]);
    expect(c.map((x) => [x.outcome, x.startType])).toEqual([["unknown", "restart"], ["period_end", "unknown"]]);
  });
  it("an opponent tap without a Lost tap ends the chain as 'unknown', never as a loss", () => {
    const c = chains([pass(S, "s1", "s2"), E("opp_shot", 5 * S), won(8 * S, "s3")]);
    expect(c[0].outcome).toBe("unknown");
    expect(c[1].startType).toBe("regain");
  });
  it("period boundaries close the chain; no pass across halftime", () => {
    const c = chains([pass(39 * M, "s1", "s2"), pass(40 * M + S, "s2", "s3")]);
    expect(c.map((x) => [x.period, x.outcome])).toEqual([[1, "period_end"], [2, "period_end"]]);
  });
  it("goal ends a chain; the assist logged with it belongs to the chain", () => {
    const g = E("goal", 5 * S, { uid: "s2", ts: 500 });
    const a = E("assist", 5 * S, { uid: "s1", ts: 501, id: "ast" });
    const c = chains([pass(S, "s1", "s2"), g, a]);
    expect(c[0].outcome).toBe("goal");
    expect(c[0].eventIds).toContain("ast");
  });
  it("durations only with a running clock", () => {
    const c = chains([pass(0, "s1", "s2"), E("shot_off", 0, { uid: "s2" })], mkGame({ clock: { elapsedMs: 0 } }));
    expect(c[0].durationMs).toBeNull();
  });
  it("legacy events without prevSide still form chains", () => {
    const c = chains([E("pass", S, { uid: "s1", toUid: "s2" }), E("lost", 2 * S, { uid: "s2" })]);
    expect(c[0]).toMatchObject({ passes: 1, outcome: "loss" });
  });
});

describe("pass buckets", () => {
  it("bucket edges", () => {
    expect([0, 1, 2, 3, 4, 6, 7, 10, 11, 30].map(bucketOf)).toEqual(["0-1", "0-1", "2-3", "2-3", "4-6", "4-6", "7-10", "7-10", "11+", "11+"]);
  });
  it("ACP-shaped game: volumes add up to 133 chains with 11 shots and 1 goal", () => {
    const { game, events } = acpGame();
    const a = possessionAnalysis(normalizeGame(game, events));
    expect(a.buckets.reduce((n, b) => n + b.chains, 0)).toBe(133);
    expect(a.buckets.reduce((n, b) => n + b.shots, 0)).toBe(11);
    expect(a.buckets.reduce((n, b) => n + b.goals, 0)).toBe(1);
    expect(a.passes).toBe(398);
    for (const b of a.buckets) if (b.chains) expect(b.shotRate).toBeCloseTo(b.shots / b.chains, 12);
    expect(a.durationCoverage.known).toBe(133);
    const pooled = pooledBuckets([a, a]);
    expect(pooled.reduce((n, b) => n + b.chains, 0)).toBe(266);
  });
  it("empty game: no chains, rates unavailable", () => {
    const a = possessionAnalysis(normalizeGame(mkGame(), []));
    expect(a.count).toBe(0);
    expect(a.avgPasses).toBeNull();
    expect(a.buckets.every((b) => b.shotRate === null)).toBe(true);
  });
});
