// Freezes the legacy playerRatings() (gameAnalytics.js) against the head
// coach's brief, section 7 "Legacy baseline to preserve and test". The pilot
// runs beside it and must never change it. Every game here has a clock that
// ran (elapsedMs > 0): how minutes are derived when the clock never ran is
// handled elsewhere and deliberately not frozen here.
import { describe, it, expect } from "vitest";
import { playerRatings, topRated, RATING_MIN_MINUTES } from "../gameAnalytics";

const M = 60000;
const NOW = 1.9e12;
const STARTERS = ["p", "a", "b", "c", "d", "e", "f", "g", "h", "i", "gk"];
const game = (x = {}) => ({ id: "g1", status: "final", starters: STARTERS, clock: { running: false, elapsedMs: 80 * M, half: 2 }, ...x });
let n = 0;
const E = (type, ms = 10 * M, x = {}) => { n += 1; return { id: `e${n}`, gameId: "g1", type, ms, ts: 1e12 + ms + n, half: ms >= 40 * M ? 2 : 1, ...x }; };
const many = (type, count, x = {}) => Array.from({ length: count }, (_, i) => E(type, (5 + i) * M, { uid: "p", ...x }));
const rate = (events, groupOf = {}, g = game(), uid = "p") => playerRatings(g, events, groupOf, NOW)[uid];
const r = (events, groupOf, g) => rate(events, groupOf, g)?.rating;

describe("legacy rating: start, per-row adjustments and caps", () => {
  it("starts at 6.0 for an 80-minute player with no events", () => {
    expect(r([])).toBe(6.0);
  });
  it("goal +1.00, assist +0.70 (a goal is also a shot on target but earns no extra shot credit)", () => {
    expect(r(many("goal", 1))).toBe(7.0);
    // An assist counts when it belongs to a teammate's goal (tracker writes it at goal.ts + 1).
    const goal = E("goal", 30 * M, { uid: "a" });
    expect(r([goal, { ...E("assist", 30 * M, { uid: "p" }), ts: goal.ts + 1 }])).toBe(6.7);
    // Since the A4 fix an assist with no goal is not counted (input change, formula unchanged).
    expect(r(many("assist", 1))).toBe(6.0);
    expect(r(many("goal", 2))).toBe(8.0);
  });
  it("key pass +0.15 up to 5", () => {
    expect(r(many("key_pass", 2))).toBe(6.3);
    expect(r(many("key_pass", 4))).toBe(6.6);
    expect(r(many("key_pass", 9))).toBe(r(many("key_pass", 5)));
  });
  it("big chance created +0.25 up to 4; big chance missed −0.30 uncapped", () => {
    expect(r(many("big_chance", 2))).toBe(6.5);
    expect(r(many("big_chance", 4))).toBe(7.0);
    expect(r(many("big_chance", 7))).toBe(7.0);
    expect(r(many("big_chance_missed", 1))).toBe(5.7);
    expect(r(many("big_chance_missed", 3))).toBe(5.1);
  });
  it("non-goal shot on target +0.10 up to 6, off target −0.05 up to 6", () => {
    expect(r(many("shot_on", 2))).toBe(6.2);
    expect(r(many("shot_on", 6))).toBe(6.6);
    expect(r(many("shot_on", 9))).toBe(6.6);
    expect(r([...many("goal", 1), ...many("shot_on", 6)])).toBe(7.6);
    expect(r(many("shot_off", 2))).toBe(5.9);
    expect(r(many("shot_off", 6))).toBe(5.7);
    expect(r(many("shot_off", 10))).toBe(5.7);
  });
  it("cross +0.05 up to 6, foul won +0.08 up to 5, offside −0.05 up to 4", () => {
    expect(r(many("cross", 2))).toBe(6.1);
    expect(r(many("cross", 6))).toBe(6.3);
    expect(r(many("cross", 11))).toBe(6.3);
    expect(r(many("foul_won", 5))).toBe(6.4);
    expect(r(many("foul_won", 8))).toBe(6.4);
    expect(r(many("offside", 2))).toBe(5.9);
    expect(r(many("offside", 4))).toBe(5.8);
    expect(r(many("offside", 7))).toBe(5.8);
  });
  it("recovery +0.08 and loss −0.08, each up to 8 — so 25 recoveries and 20 losses cancel (the ACP case)", () => {
    expect(r(many("won", 5))).toBe(6.4);
    expect(r(many("won", 8))).toBe(6.6);
    expect(r(many("won", 12))).toBe(6.6);
    expect(r(many("lost", 5))).toBe(5.6);
    expect(r(many("lost", 12))).toBe(5.4);
    expect(r([...many("won", 25), ...many("lost", 20)])).toBe(6.0);
  });
  it("tackles plus interceptions +0.08 with one combined cap of 8", () => {
    expect(r([...many("tackle", 3), ...many("interception", 2)])).toBe(6.4);
    expect(r([...many("tackle", 6), ...many("interception", 6)])).toBe(6.6);
  });
  it("clearances +0.05 up to 8; ground plus aerial duels +0.05 with one cap of 8", () => {
    expect(r(many("clearance", 2))).toBe(6.1);
    expect(r(many("clearance", 8))).toBe(6.4);
    expect(r(many("clearance", 12))).toBe(6.4);
    expect(r([...many("duel_won", 1), ...many("aerial_won", 1)])).toBe(6.1);
    expect(r([...many("duel_won", 6), ...many("aerial_won", 6)])).toBe(6.4);
  });
  it("10+ passes: 1.2 × (retention proxy − 0.75), limited to ±0.30; fewer than 10 passes adds nothing", () => {
    expect(r(many("pass", 9))).toBe(6.0);
    expect(r(many("pass", 10))).toBe(6.3);           // 100% → +0.30
    expect(r(many("pass", 40))).toBe(6.3);           // still capped
    expect(r([...many("pass", 15), ...many("lost", 5)])).toBe(5.6); // 75% → 0, losses −0.40
    expect(r([...many("pass", 10), ...many("lost", 10)])).toBe(5.1); // 50% → −0.30 (limit), losses −0.64
    expect(r([...many("pass", 18), ...many("lost", 2)])).toBe(6.0); // 90% → +0.18, losses −0.16
  });
  it("foul −0.10, yellow −0.30, red −1.20", () => {
    expect(r(many("foul", 1))).toBe(5.9);
    expect(r(many("yellow", 1))).toBe(5.7);
    // A red sends the player off; at the final whistle they still have 80 minutes.
    expect(r([E("red", 80 * M, { uid: "p" })])).toBe(4.8);
  });
  it("saves +0.25 up to 6 for anyone; goals conceded −0.40 only for the keeper group", () => {
    expect(r(many("save", 2))).toBe(6.5);
    expect(r(many("save", 9))).toBe(7.5);
    expect(r([E("opp_goal", 30 * M)])).toBe(6.0);
    expect(r([E("opp_goal", 30 * M)], { p: "GK" })).toBe(5.6);
  });
});

describe("legacy rating: clean sheets", () => {
  it("no goals conceded while on for 30+ minutes: GK +0.50, DEF +0.30, MID +0.15, FWD/none 0", () => {
    expect(r([], { p: "GK" })).toBe(6.5);
    expect(r([], { p: "DEF" })).toBe(6.3);
    expect(r([], { p: "MID" })).toBe(6.2); // 6.15 in floating point rounds up
    expect(r([], { p: "FWD" })).toBe(6.0);
    expect(r([])).toBe(6.0);
  });
  it("a goal conceded while on the field removes it; one conceded while off does not", () => {
    expect(r([E("opp_goal", 30 * M)], { p: "DEF" })).toBe(6.0);
    const subbedOff = [E("sub", 40 * M, { outUid: "p", inUid: "z" }), E("opp_goal", 60 * M)];
    expect(r(subbedOff, { p: "DEF" })).toBe(6.3);
  });
  it("needs 30 minutes: 29 minutes earns nothing", () => {
    const ev = [E("sub", 29 * M, { outUid: "p", inUid: "z" })];
    expect(rate(ev, { p: "DEF" })).toMatchObject({ rating: 6.0, minutes: 29 });
    const ev30 = [E("sub", 30 * M, { outUid: "p", inUid: "z" })];
    expect(r(ev30, { p: "DEF" })).toBe(6.3);
  });
});

describe("legacy rating: keepers (brief: 6.3 and 4.8)", () => {
  it("9 saves on 12 shots on target, conceding 3, nothing else, 80 minutes = 6.3", () => {
    const ev = [...many("save", 9, { uid: "gk" }), E("opp_goal", 20 * M), E("opp_goal", 50 * M), E("opp_goal", 70 * M)];
    expect(rate(ev, { gk: "GK" }, game(), "gk").rating).toBe(6.3);
  });
  it("0 saves, conceding 3 = 4.8", () => {
    const ev = [E("opp_goal", 20 * M), E("opp_goal", 50 * M), E("opp_goal", 70 * M)];
    expect(rate(ev, { gk: "GK" }, game(), "gk").rating).toBe(4.8);
  });
  it("same cases at exactly 30 minutes (end of the cameo shrink) give the same numbers", () => {
    const g = game({ clock: { running: false, elapsedMs: 30 * M, half: 1 } });
    const goals = [E("opp_goal", 5 * M), E("opp_goal", 10 * M), E("opp_goal", 15 * M)];
    expect(rate([...Array.from({ length: 9 }, (_, i) => E("save", (i + 1) * M, { uid: "gk" })), ...goals], { gk: "GK" }, g, "gk").rating).toBe(6.3);
    expect(rate(goals, { gk: "GK" }, g, "gk").rating).toBe(4.8);
  });
});

describe("legacy rating: minutes shrink and eligibility", () => {
  // One goal (+1.0) scored by a sub ("s") who came on with `m` minutes left.
  const withMinutes = (m) => {
    const on = (80 - m) * M;
    return rate([E("sub", on, { outUid: "a", inUid: "s" }), E("goal", 80 * M, { uid: "s" })], {}, game(), "s");
  };
  it.each([
    [0, 6.0, false], [10, 6.3, false], [19, 6.6, false], [20, 6.7, true],
    [29, 7.0, true], [30, 7.0, true], [80, 7.0, true],
  ])("%i minutes → %f (eligible %s)", (m, rating, eligible) => {
    const out = m === 80 ? rate([E("goal", 79 * M, { uid: "p" })]) : withMinutes(m);
    expect(out).toMatchObject({ rating, minutes: m, eligible });
  });
  it("eligibility threshold is 20 minutes and top rated skips ineligible players", () => {
    expect(RATING_MIN_MINUTES).toBe(20);
    const ev = [E("sub", 70 * M, { outUid: "a", inUid: "s" }), ...Array.from({ length: 4 }, (_, i) => E("goal", (71 + i) * M, { uid: "s" })), E("goal", 5 * M, { uid: "b" })];
    const all = playerRatings(game(), ev, {}, NOW);
    expect(all.s).toMatchObject({ minutes: 10, eligible: false });
    expect(all.s.rating).toBeGreaterThan(all.b.rating);
    expect(topRated(all).uid).toBe("b");
  });
  it("a bench player who never came on is not rated; one who came on at the whistle shows 6.0, ineligible", () => {
    expect(rate([], {}, game(), "bench")).toBeUndefined();
    expect(rate([E("sub", 80 * M, { outUid: "a", inUid: "late" })], {}, game(), "late")).toMatchObject({ rating: 6.0, minutes: 0, eligible: false });
  });
});

describe("legacy rating: clamp and rounding", () => {
  it("clamps to 4.0–10.0", () => {
    expect(r(many("big_chance_missed", 10))).toBe(4.0);
    expect(r(many("goal", 5))).toBe(10.0);
  });
  it("rounds to one decimal", () => {
    const v = r([...many("key_pass", 1), ...many("cross", 1)]); // 6.20
    expect(v).toBe(6.2);
    expect(Math.round(v * 10)).toBe(v * 10);
    expect(r(many("won", 3))).toBe(6.2); // 6.24 → 6.2
    expect(r(many("won", 4))).toBe(6.3); // 6.32 → 6.3
  });
});
