import { describe, it, expect } from "vitest";
import { normalizeGame } from "./eventNormalization";
import { reconstructLineup } from "./lineups";
import { formationSlots } from "../formations";
import { pilotRatings, curveScore, composite, deriveBaselines, collectActs, shrinkRate } from "./playerRatings";
import { PILOT_CONFIG } from "./ratingConfig";

const M = 60000;
const NOW = 1.9e12;
const UIDS = ["gk", "lb", "cb1", "cb2", "rb", "dm", "cm1", "cm2", "lw", "st", "rw"];
const slots = () => formationSlots("4-3-3").map((s, i) => ({ ...s, uid: UIDS[i] }));
const game = (x = {}) => ({ id: "g1", status: "final", date: "2026-12-16", formation: "4-3-3", slots: slots(), starters: UIDS, clock: { running: false, elapsedMs: 80 * M, half: 2 }, ...x });
let n = 0;
const E = (type, ms, x = {}) => { n += 1; return { id: `e${n}`, gameId: "g1", type, ms, ts: 1e12 + (ms ?? 0) + n, half: ms >= 40 * M ? 2 : 1, ...x }; };
// `count` taps of a type, 10 s apart from `start` (never linked to each other).
const taps = (type, count, uid, start = M, x = {}) => Array.from({ length: count }, (_, i) => E(type, start + i * 10000, { uid, ...x }));
const rate = (events, g = game(), opts = {}) => {
  const norm = normalizeGame(g, events);
  return pilotRatings(norm, reconstructLineup(norm), { now: NOW, ...opts });
};

describe("curve and shrinkage", () => {
  it("6.0 at baseline, smooth, bounded, no hard caps", () => {
    expect(curveScore(0)).toBeCloseTo(6, 10);
    const zs = [-6, -2, -1, 0, 1, 2, 4, 8];
    const s = zs.map((z) => curveScore(z));
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    expect(curveScore(50)).toBeLessThan(10); expect(curveScore(-50)).toBeGreaterThan(0);
    // diminishing returns: each extra unit of z adds less
    expect(curveScore(2) - curveScore(1)).toBeLessThan(curveScore(1) - curveScore(0));
  });
  it("shrinks toward the role baseline as if K = 60 minutes were played at baseline", () => {
    expect(shrinkRate(1, 10, 0.25, 60)).toBeCloseTo((1 + 0.25 * 0.75) / (70 / 80), 12);
    expect(shrinkRate(0, 0, 0.25, 60)).toBeCloseTo(0.25, 12);
  });
});

describe("ACP case: 25 recoveries and 20 losses", () => {
  const base = (won, lost) => [
    ...taps("won", won, "cm1", 1 * M), ...taps("lost", lost, "cm1", 20 * M),
    ...taps("pass", 30, "cm1", 40 * M, { toUid: "st" }), ...taps("pass", 20, "dm", 60 * M, { toUid: "cm1" }),
  ];
  it("legacy caps make 25/20 identical to 8/8; the pilot does not cancel them", () => {
    const only = (won, lost) => rate([...taps("won", won, "cm1", 1 * M), ...taps("lost", lost, "cm1", 20 * M)]).cm1;
    expect(only(25, 20).legacy.rating).toBe(6.0);
    expect(only(8, 8).legacy.rating).toBe(6.0);
    expect(only(25, 20).score).toBeGreaterThan(only(8, 8).score);
    const a = rate(base(25, 20)).cm1; const b = rate(base(8, 8)).cm1;
    expect(a.categories.defending.score).toBeGreaterThan(b.categories.defending.score);
    expect(a.categories.defending.score).toBeGreaterThan(8);
    expect(a.categories.defending.raw.recovery).toBe(25);
    // losses judged against involvement (touches), not against recoveries
    const bs = a.categories.ballSecurity;
    expect(bs.raw).toMatchObject({ losses: 20, touches: 30 + 20 + 25 + 20 });
    expect(bs.observedRate).toBeCloseTo(20 / 95, 12);
    expect(a.score).not.toBeCloseTo(6, 1);
    expect(a.categories.defending.vsCentre).toBeGreaterThan(0);
    expect(bs.vsCentre).toBeLessThan(0);
  });
  it("the same losses hurt less with more involvement", () => {
    const few = rate([...taps("lost", 20, "cm1", M), ...taps("pass", 10, "cm1", 30 * M, { toUid: "st" })]).cm1;
    const lots = rate([...taps("lost", 20, "cm1", M), ...taps("pass", 80, "cm1", 30 * M, { toUid: "st" })]).cm1;
    expect(lots.categories.ballSecurity.score).toBeGreaterThan(few.categories.ballSecurity.score);
  });
  it("more recoveries keep adding, by less each time (no cap)", () => {
    const d = (k) => rate(taps("won", k, "cb1")).cb1.categories.defending.score;
    const [a, b, c] = [d(8), d(16), d(25)];
    expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
    expect(c - b).toBeLessThan((b - a) * (25 - 16) / (16 - 8) + 1e-9);
  });
});

describe("keeper model", () => {
  const goals = () => [E("opp_goal", 20 * M), E("opp_goal", 50 * M), E("opp_goal", 70 * M)];
  it("9 saves on 12 on target rates clearly above 0 saves on 3 (both conceded 3)", () => {
    const busy = rate([...taps("save", 9, "gk", 2 * M), ...goals()], game(), { groupOf: { gk: "GK" } }).gk;
    const idle = rate(goals(), game(), { groupOf: { gk: "GK" } }).gk;
    expect(busy.roles[0].role).toBe("GK");
    expect(busy.categories.shotStopping.raw).toEqual({ saves: 9, conceded: 3, faced: 12 });
    expect(idle.categories.shotStopping.raw).toEqual({ saves: 0, conceded: 3, faced: 3 });
    expect(busy.score - idle.score).toBeGreaterThan(1.5);
    expect(busy.legacy.rating).toBe(6.3); expect(idle.legacy.rating).toBe(4.8);
  });
  it("own goals are not shots faced; goals while another keeper is in goal are not theirs", () => {
    const k = rate([E("opp_goal", 20 * M, { how: "own" }), E("save", 30 * M, { uid: "gk" })]).gk;
    expect(k.categories.shotStopping.raw).toEqual({ saves: 1, conceded: 0, faced: 1 });
    const swap = rate([E("sub", 40 * M, { outUid: "gk", inUid: "gk2" }), E("opp_goal", 60 * M)]);
    expect(swap.gk.categories.shotStopping.supported).toBe(false);
    expect(swap.gk2.categories.shotStopping.raw.conceded).toBe(1);
  });
  it("no shots on target faced → shot stopping missing, not zero", () => {
    const k = rate([]).gk;
    expect(k.categories.shotStopping).toMatchObject({ supported: false, score: null });
    expect(k.missingCategories).toContain("shotStopping");
    // with no passes either, too little evidence: withheld, never zero
    expect(k).toMatchObject({ score: null, eligible: false });
    expect(k.reason).toMatch(/supported categories carry only/);
  });
});

describe("minutes", () => {
  // Sub "s" replaces cm2 (CM spot) with `m` minutes left and scores once.
  const withMinutes = (m) => rate([E("sub", (80 - m) * M, { outUid: "cm2", inUid: "s" }), E("goal", 80 * M, { uid: "s" })]).s;
  it("0 minutes → no score", () => {
    const r = withMinutes(0);
    expect(r).toMatchObject({ score: null, display: null, eligible: false });
    expect(r.reason).toMatch(/0 minutes/);
  });
  it.each([[10, true, false], [19, true, false], [20, true, true], [29, true, true], [30, false, true], [80, false, true]])("%i minutes: limited warning %s, eligible %s", (m, limited, eligible) => {
    const r = m === 80 ? rate([E("goal", 79 * M, { uid: "cm2" })]).cm2 : withMinutes(m);
    expect(r.minutes).toBeCloseTo(m, 9);
    expect(r.score).not.toBeNull();
    expect(r.warnings.some((w) => w.code === "limited_minutes")).toBe(limited);
    expect(r.warnings.some((w) => w.code === "not_ranked")).toBe(!eligible);
    expect(r.eligible).toBe(eligible);
    expect(r.roles[0].role).toBe("CM");
  });
  it("the same goal moves a 10-minute cameo less than an 80-minute player (shrinkage), and confidence grows with minutes", () => {
    const short = withMinutes(10); const full = rate([E("goal", 79 * M, { uid: "cm2" })]).cm2;
    expect(short.categories.finishing.observedPer80).toBeCloseTo(8, 9);
    expect(short.categories.finishing.shrunkPer80).toBeLessThan(2);
    expect(short.confidence.value).toBeLessThan(full.confidence.value);
    expect(short.confidence.level).toBe("low");
  });
  it("keeps full precision; display is one decimal", () => {
    const r = rate([E("goal", 30 * M, { uid: "st" })]).st;
    expect(r.display).toBe(Math.round(r.score * 10) / 10);
    expect(r.score).not.toBe(r.display);
    expect(r.formulaVersion).toBe("pilot-1");
  });
});

describe("linked tags count once", () => {
  it("assist + key pass + big chance for one goal = one assist act", () => {
    const goal = E("goal", 30 * M, { uid: "st" });
    const ev = [goal, { ...E("assist", 30 * M, { uid: "cm1" }), ts: goal.ts + 1 }, E("key_pass", 30 * M - 2000, { uid: "cm1" }), E("big_chance", 30 * M - 1000, { uid: "cm1" })];
    const r = rate(ev).cm1;
    expect(r.categories.creativity.raw).toEqual({ assist: 1 });
    expect(r.links).toHaveLength(1);
    expect(r.links[0].absorbed).toHaveLength(2);
    expect(r.categories.creativity.eventIds).toHaveLength(3);
  });
  it("tags more than 5 s apart are separate acts; never merged without a clock", () => {
    expect(rate([E("key_pass", 10 * M, { uid: "cm1" }), E("key_pass", 10 * M + 6000, { uid: "cm1" })]).cm1.categories.creativity.raw).toEqual({ key_pass: 2 });
    const noClock = [{ id: "x1", type: "key_pass", uid: "cm1" }, { id: "x2", type: "big_chance", uid: "cm1" }];
    expect(collectActs(normalizeGame(game(), noClock)).items.filter((i) => i.cat === "creativity")).toHaveLength(2);
  });
  it("won + tackle + duel won from one act = one recovery, no extra duel credit", () => {
    const r = rate([E("won", 10 * M, { uid: "cb1", src: "inferred" }), E("tackle", 10 * M + 1500, { uid: "cb1" }), E("duel_won", 10 * M + 2500, { uid: "cb1" })]).cb1;
    expect(r.categories.defending.raw).toEqual({ recovery: 1 });
    expect(r.categories.duels.raw).toEqual({});
  });
  it("a big chance missed linked to its shot replaces the shot's value", () => {
    const r = rate([E("shot_off", 10 * M, { uid: "st" }), E("big_chance_missed", 10 * M + 1000, { uid: "st" })]).st;
    expect(r.categories.finishing.raw).toMatchObject({ big_chance_missed: 1, attempts: 1 });
  });
  it("an assist with no goal is valued as a key pass and flagged", () => {
    const r = rate([E("assist", 10 * M, { uid: "cm1" })]).cm1;
    expect(r.categories.creativity.raw).toEqual({ key_pass: 1 });
    expect(r.warnings.map((w) => w.code)).toContain("unlinked_assist");
  });
});

describe("support, missing categories and effective weights", () => {
  it("a pre-2026-12-15 game: duels missing, weights re-spread, warning shown", () => {
    const r = rate(taps("won", 5, "cb1"), game({ date: "2026-11-01" })).cb1;
    expect(r.categories.duels).toMatchObject({ supported: false, score: null });
    expect(r.missingCategories).toContain("duels");
    expect(r.effectiveWeights.duels).toBe(0);
    expect(r.effectiveWeights.defending).toBeCloseTo(30 / 80 * 100, 9);
    expect(Object.values(r.effectiveWeights).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
    expect(r.warnings.map((w) => w.code)).toContain("extended_not_tracked");
  });
  it("duels are volume credit only and never below the centre", () => {
    const none = rate([E("goal", 5 * M, { uid: "cb2" })]).cb1.categories.duels;
    expect(none.score).toBeCloseTo(6, 9);
    const lots = rate(taps("duel_won", 20, "cb1")).cb1.categories.duels;
    expect(lots.score).toBeCloseTo(curveScore(PILOT_CONFIG.duelsMaxZ), 9);
  });
  it("no possession taps → distribution and ball security missing", () => {
    const r = rate([E("goal", 10 * M, { uid: "st" })], game({ date: "2026-11-01" })).st;
    expect(r.missingCategories).toEqual(expect.arrayContaining(["distribution", "ballSecurity", "defending", "duels"]));
    expect(r.score).not.toBeNull(); // finishing + creativity + discipline = 60% of ST weight
    const cb = rate([E("goal", 10 * M, { uid: "st" })], game({ date: "2026-11-01" })).cb1;
    expect(cb.score).toBeNull(); // only 15% of the CB weight is supported
    expect(cb.reason).toMatch(/15%/);
  });
  it("true completion only with reviewed loss causes", () => {
    const ev = [...taps("pass", 10, "cm1", M, { toUid: "st" }), E("lost", 30 * M, { uid: "cm1" })];
    expect(rate(ev).cm1.categories.distribution.completion).toBeUndefined();
    const reviewed = [...taps("pass", 10, "cm1", M, { toUid: "st" }), E("lost", 30 * M, { uid: "cm1", cause: "incomplete_pass" })];
    expect(rate(reviewed).cm1.categories.distribution.completion).toMatchObject({ attempts: 11 });
  });
});

describe("roles", () => {
  it("no position data and no roster group → withheld", () => {
    const r = rate([E("goal", 10 * M, { uid: "st" })], game({ slots: undefined }));
    expect(r.st).toMatchObject({ score: null, reason: "no position data: rating withheld" });
  });
  it("roster group fallback is used and flagged", () => {
    const r = rate([E("won", 10 * M, { uid: "cb1" })], game({ slots: undefined }), { groupOf: { cb1: "DEF" } }).cb1;
    expect(r.roles[0]).toMatchObject({ role: "DEF", fallback: true });
    expect(r.warnings.map((w) => w.code)).toContain("fallback_role");
    expect(r.score).not.toBeNull();
  });
  it("position spells are combined by minutes", () => {
    const st = slots().find((s) => s.uid === "st").id;
    const ev = [E("move", 40 * M, { uid: "cb1", slotId: st }), E("goal", 60 * M, { uid: "cb1" })];
    const r = rate(ev).cb1;
    expect(r.roles.map((x) => [x.role, Math.round(x.minutes)])).toEqual([["CB", 40], ["ST", 40]]);
    const stRole = r.roleDetail.find((x) => x.role === "ST");
    expect(stRole.categories.finishing.raw.goal).toBe(1);
    expect(r.roleDetail.find((x) => x.role === "CB").categories.finishing.raw.goal).toBeUndefined();
    expect(r.score).toBeCloseTo((r.roles[0].score + r.roles[1].score) / 2, 12);
  });
});

describe("legacy side by side, team impact, coach and composite", () => {
  it("shows the legacy rating and the difference", () => {
    const r = rate([E("goal", 10 * M, { uid: "st" })]).st;
    expect(r.legacy.rating).toBe(7.0);
    expect(r.diff).toBeCloseTo(r.score - 7.0, 12);
  });
  it("team impact is descriptive: on-field goals and shots per 80", () => {
    const ev = [E("sub", 40 * M, { outUid: "st", inUid: "s" }), E("goal", 10 * M, { uid: "lw" }), E("opp_shot", 20 * M), E("opp_goal", 60 * M)];
    const r = rate(ev);
    expect(r.st.teamImpact).toMatchObject({ goalsFor: 1, goalsAgainst: 0, shotsFor: 1, shotsAgainst: 1, score: null, descriptive: true });
    expect(r.st.teamImpact.goalDiffPer80).toBeCloseTo(2, 9);
    expect(r.s.teamImpact).toMatchObject({ goalsAgainst: 1, shotsAgainst: 1 });
  });
  it("coach score is optional and never defaults to zero; composite needs all three", () => {
    const r = rate([], game(), { coachScores: { st: 7.5, cb1: 0 } });
    expect(r.st.coach).toBe(7.5); expect(r.cb1.coach).toBeNull(); expect(r.lb.coach).toBeNull();
    expect(r.st.composite.value).toBeNull();
    expect(r.st.composite.reason).toMatch(/teamImpact/);
    expect(composite(7, 6, 8).value).toBeCloseTo((7 * 60 + 6 * 15 + 8 * 25) / 100, 12);
    expect(composite(7, 6, null)).toMatchObject({ value: null });
    expect(composite(7, 6, 0).value).not.toBeNull(); // 0 is a value on the scale; only missing is refused
    expect(composite(7, 6, 11).value).toBeNull();
  });
});

describe("baselines from earlier games", () => {
  it("never uses the match being rated; data shifts the baseline only partly", () => {
    const g0 = game({ id: "g0", date: "2026-12-10" });
    const prior = normalizeGame(g0, taps("pass", 60, "cm1", M, { toUid: "st", gameId: "g0" }));
    const current = normalizeGame(game(), []);
    const d = deriveBaselines([prior, current], { excludeGameId: "g1" });
    expect(d.games).toEqual(["g0"]);
    const fixed = PILOT_CONFIG.baselines.CM.distribution[0];
    expect(d.table.CM.distribution[0]).toBeGreaterThan(fixed);
    expect(d.table.CM.distribution[0]).toBeLessThan(60);
    expect(pilotRatings(current, reconstructLineup(current), { priorNorms: [current], now: NOW }).cm1.baselineSource.kind).toBe("fixed");
    expect(pilotRatings(current, reconstructLineup(current), { priorNorms: [prior], now: NOW }).cm1.baselineSource).toMatchObject({ kind: "fixed+prior", games: ["g0"] });
  });
});
