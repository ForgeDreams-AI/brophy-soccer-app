import { describe, it, expect } from "vitest";
import { matchDiagnosis, MIN_BASELINE_GAMES, DIAGNOSIS_METRICS } from "./matchDiagnosis";
import { prepareGame } from "./confidence";
import { mkGame, E, M, pass, lost, won, acpGame } from "./__fixtures__/synthetic";

const S = 1000;
const G = (i, x = {}) => mkGame({ id: `g${i}`, date: `2026-12-${String(i).padStart(2, "0")}`, ...x });
const prep = (g, ev) => prepareGame(g, ev.map((e) => ({ ...e, gameId: g.id })));
// A "normal" earlier game: 8 shots (2 blocked, 3 on target), 6 opponent shots.
const usual = (i) => prep(G(i), [
  ...Array.from({ length: 8 }, (_, k) => E(k < 2 ? "shot_blocked" : k < 5 ? "shot_on" : "shot_off", (k + 1) * 5 * M, { uid: "s3" })),
  ...Array.from({ length: 6 }, (_, k) => E("opp_shot", (k + 1) * 6 * M + 30 * S)),
]).norm;

describe("observations vs the team's own baseline", () => {
  const prior = [1, 2, 3, 4].map(usual);
  // This match: 16 shots, 10 blocked, 2 on target; 6 opponent shots.
  const cur = prep(G(10), [
    ...Array.from({ length: 16 }, (_, k) => E(k < 10 ? "shot_blocked" : k < 12 ? "shot_on" : "shot_off", (k + 1) * 4 * M, { uid: "s3", id: `x${k}` })),
    ...Array.from({ length: 6 }, (_, k) => E("opp_shot", (k + 1) * 6 * M + 30 * S)),
  ]);
  const d = matchDiagnosis(cur.norm, cur.lineup, [...prior, cur.norm]);
  it("at most three, ranked, each with evidence and event ids", () => {
    expect(d.observations.length).toBeGreaterThan(0);
    expect(d.observations.length).toBeLessThanOrEqual(3);
    for (const o of d.observations) {
      expect(["strength", "concern"]).toContain(o.kind);
      expect(o.evidence.baselineGames).toBe(4);   // this match excluded from its own baseline
      expect(o.evidence.eventIds.length).toBeGreaterThan(0);
      expect(o.text).not.toMatch(/because|due to|hudl|video/i);
    }
  });
  it("blocked share is a concern with the right numbers", () => {
    const o = d.observations.find((x) => x.evidence.metric === "blockedPct");
    expect(o.kind).toBe("concern");
    expect(o.evidence).toMatchObject({ value: 62.5, baseline: 25, num: 10, den: 16 });
    expect(o.text).toBe("63% shots blocked (10 of 16) — higher than the average of 25% over the previous 4 games.");
    expect(o.evidence.minutes[0]).toBe("04:00");
  });
  it("more shots is a strength; unchanged opponent shots are not mentioned", () => {
    expect(d.observations.find((x) => x.evidence.metric === "shots").kind).toBe("strength");
    expect(d.observations.find((x) => x.evidence.metric === "oppShots")).toBeUndefined();
  });
  it("differences under the documented threshold are not reported", () => {
    const same = usual(11);
    const lu = prepareGame(same.game, []).lineup;
    expect(matchDiagnosis(same, lu, prior).observations).toEqual([]);
    expect(DIAGNOSIS_METRICS.blockedPct.abs).toBe(15);
  });
  it(`fewer than ${MIN_BASELINE_GAMES} earlier finals → no baseline claims`, () => {
    const two = matchDiagnosis(cur.norm, cur.lineup, prior.slice(0, 2));
    expect(two.observations).toEqual([]);
    expect(two.baselineNote).toMatch(/Fewer than 3/);
    expect(two.skipped.find((s) => s.metric === "shots").reason).toMatch(/only 2 earlier/);
    const live = prior.map((n) => ({ ...n, meta: { ...n.meta, final: false } }));
    expect(matchDiagnosis(cur.norm, cur.lineup, live).observations).toEqual([]);
  });
  it("small denominators in this match are not judged", () => {
    const few = prep(G(12), [E("shot_blocked", M, { uid: "s1" }), E("shot_blocked", 2 * M, { uid: "s1" })]);
    const r = matchDiagnosis(few.norm, few.lineup, prior);
    expect(r.observations.find((o) => o.evidence.metric === "blockedPct")).toBeUndefined();
    expect(r.skipped.find((s) => s.metric === "blockedPct").reason).toMatch(/too few/);
  });
});

describe("film questions and key moments", () => {
  const ev = [
    won(10 * M, "s1"), pass(10 * M + 2 * S, "s1", "s2"), lost(10 * M + 4 * S, "s2"),
    E("opp_shot", 10 * M + 12 * S),
    won(20 * M, "s5"), lost(20 * M + 3 * S, "s5"), E("opp_goal", 20 * M + 21 * S),
    pass(30 * M, "s1", "s2"), pass(30 * M + S, "s2", "s3"), pass(30 * M + 2 * S, "s3", "s4"), pass(30 * M + 3 * S, "s4", "s6"), pass(30 * M + 4 * S, "s6", "s7"), E("shot_off", 30 * M + 6 * S, { uid: "s7" }),
    E("goal", 50 * M, { uid: "s9", ts: 1 }), E("red", 60 * M, { uid: "s4" }),
    E("shot_blocked", 61 * M, { uid: "s1" }), E("shot_blocked", 62 * M, { uid: "s1" }), E("shot_blocked", 63 * M, { uid: "s1" }),
  ];
  const { norm, lineup } = prep(G(5), ev);
  const d = matchDiagnosis(norm, lineup, []);
  it("conceded goal after a recent loss gets a factual question with both events", () => {
    const q = d.filmQuestions.find((f) => f.clock === "20:21");
    expect(q.text).toBe("Their goal at 20:21 came 18 s after we lost the ball (Player 5 at 20:03). What happened in between?");
    expect(q.eventIds).toHaveLength(2);
  });
  it("a loss followed by their shot within 15 s", () => {
    const q = d.filmQuestions.find((f) => f.clock === "10:04");
    expect(q.text).toMatch(/We lost the ball at 10:04 \(Player 2\) and they had a shot 8 s later/);
  });
  it("blocked shots cluster", () => {
    expect(d.filmQuestions.some((f) => /3 of our 5 shots were blocked \(61:00, 62:00, 63:00\)/.test(f.text))).toBe(true);
  });
  it("key moments in clock order with running score", () => {
    expect(d.keyMoments.map((k) => [k.clock, k.text])).toEqual([
      ["20:21", "Goal conceded (0–1)"],
      ["30:06", "Move of 5 passes ending in a shot"],
      ["50:00", "Goal — Player 9 (1–1)"],
      ["60:00", "Red card — Player 4"],
    ]);
  });
  it("no clock → no invented times", () => {
    const g = prep(G(6, { clock: { elapsedMs: 0 } }), [E("opp_goal", 0)]);
    const r = matchDiagnosis(g.norm, g.lineup, []);
    expect(r.filmQuestions[0]).toMatchObject({ clock: null, text: "What led to their goal (time not recorded)?" });
    expect(r.clockNote).toMatch(/unavailable/);
  });
  it("runs on the ACP-shaped game", () => {
    const { game, events } = acpGame();
    const p = prepareGame(game, events);
    const r = matchDiagnosis(p.norm, p.lineup, []);
    expect(r.keyMoments.filter((k) => /Goal/.test(k.text))).toHaveLength(4);
    expect(r.filmQuestions.length).toBeLessThanOrEqual(6);
  });
});
