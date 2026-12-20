import { describe, it, expect } from "vitest";
import { normalizeGame, applyReview, sourceOf, periodOf } from "./eventNormalization";
import { reconstructLineup, toMinutes } from "./lineups";
import { isAttempt, isOnTarget, ratio, pctOf, FORMULAS } from "./definitions";

const S = ["a","b","c","d","e","f","g","h","i","j","gk"];
const M = 60000;
const game = (x = {}) => ({ id: "g1", status: "final", date: "2026-12-16", starters: S, clock: { running: false, elapsedMs: 80 * M, half: 2 }, ...x });
const E = (type, ms, x = {}) => ({ id: `${type}${ms}${x.uid || ""}${x.inUid || ""}`, gameId: "g1", type, ms, ts: 1e12 + ms, half: ms >= 40 * M ? 2 : 1, ...x });

describe("definitions", () => {
  it("own goals are goals but not attempts; goals are on target", () => {
    expect(isAttempt({ type: "goal" })).toBe(true);
    expect(isAttempt({ type: "goal", how: "own" })).toBe(false);
    expect(isOnTarget({ type: "goal" })).toBe(true);
    expect(isOnTarget({ type: "shot_blocked" })).toBe(false);
  });
  it("zero denominators are unavailable, not zero", () => {
    expect(ratio(3, 0)).toBeNull(); expect(pctOf(1, 4)).toBe(25);
    for (const f of Object.values(FORMULAS)) { expect(f.label).toBeTruthy(); expect(f.def).toBeTruthy(); }
  });
});

describe("normalisation", () => {
  it("orders by clock, line-up changes first, keeps every event", () => {
    const n = normalizeGame(game(), [E("goal", 10 * M, { uid: "b" }), E("sub", 10 * M, { outUid: "a", inUid: "z" }), E("pass", 5 * M, { uid: "a", toUid: "b", prevSide: "us" })]);
    expect(n.events.map((e) => e.type)).toEqual(["pass", "sub", "goal"]);
    expect(n.events[0].src).toBe("inferred");
    expect(n.events[2].src).toBe("manual");
  });
  it("drops events from other games only", () => {
    const n = normalizeGame(game(), [E("goal", 1, { uid: "a" }), { ...E("goal", 2, { uid: "a" }), gameId: "g2" }]);
    expect(n.events).toHaveLength(1);
  });
  it("review corrections apply on a copy and keep the original; exclusions are listed not lost", () => {
    const raw = [E("shot_on", 5 * M, { uid: "a" }), E("goal", 6 * M, { uid: "b" })];
    const review = { corrections: { [raw[0].id]: { set: { uid: "c" } } }, excluded: { [raw[1].id]: "duplicate" }, added: [{ id: "x1", type: "shot_off", ms: 7 * M, uid: "d" }] };
    const n = normalizeGame(game(), raw, review);
    expect(raw[0].uid).toBe("a");
    expect(n.events.find((e) => e.id === raw[0].id)).toMatchObject({ uid: "c", corrected: true, original: { uid: "a" } });
    expect(n.excluded.map((e) => e.id)).toEqual([raw[1].id]);
    expect(n.events.find((e) => e.id === "x1").src).toBe("review");
    expect(applyReview(raw, null).events).toHaveLength(2);
  });
  it("invalid spots are not spots; coverage counts mapped/total", () => {
    const n = normalizeGame(game(), [E("shot_on", 1, { uid: "a", x: 0.5, y: 0.1 }), E("shot_off", 2, { uid: "a", x: 1.4, y: 0.1 }), E("shot_blocked", 3, { uid: "a" })]);
    expect(n.meta.coverage.spots).toEqual({ mapped: 1, total: 3 });
  });
  it("a clock that never ran makes the end unknown", () => {
    const n = normalizeGame(game({ clock: { elapsedMs: 0 } }), [E("goal", 0, { uid: "a" })]);
    expect(n.meta.endKnown).toBe(false);
  });
  it("period falls back to the clock for unstamped events; source falls back sensibly", () => {
    expect(periodOf({ ms: 50 * M })).toBe(2); expect(periodOf({ half: 3, ms: 85 * M })).toBe(3);
    expect(sourceOf({ type: "won" })).toBe("manual"); expect(sourceOf({ type: "goal", src: "review" })).toBe("review");
  });
  it("extended tracking only from 2026-12-15 or when such taps exist", () => {
    expect(normalizeGame(game({ date: "2026-12-01" }), []).meta.extendedTracking).toBe(false);
    expect(normalizeGame(game({ date: "2026-12-01" }), [E("tackle", 1, { uid: "a" })]).meta.extendedTracking).toBe(true);
  });
});

describe("line-up reconstruction", () => {
  const L = (ev, g = game()) => reconstructLineup(normalizeGame(g, ev));
  it("starters play the whole game: 11 × 80 minutes", () => {
    const r = L([]);
    expect(toMinutes(r.minutesMs.a)).toBe(80);
    expect(Object.values(r.minutesMs).reduce((a, b) => a + b, 0)).toBe(11 * 80 * M);
  });
  it("sub and re-entry add up exactly", () => {
    const r = L([E("sub", 20 * M, { outUid: "a", inUid: "z" }), E("sub", 50 * M, { outUid: "z", inUid: "a" })]);
    expect(toMinutes(r.minutesMs.a)).toBe(50); expect(toMinutes(r.minutesMs.z)).toBe(30);
    expect(r.issues).toEqual([]);
  });
  it("simultaneous subs at the same clock time", () => {
    const r = L([E("sub", 40 * M, { outUid: "a", inUid: "y" }), E("sub", 40 * M, { outUid: "b", inUid: "z" })]);
    expect(toMinutes(r.minutesMs.y)).toBe(40); expect(toMinutes(r.minutesMs.b)).toBe(40);
  });
  it("subbing off a bench player is flagged and doesn't make 12", () => {
    const r = L([E("sub", 10 * M, { outUid: "bench1", inUid: "bench2" })]);
    expect(r.minutesMs.bench2).toBeUndefined();
    expect(r.issues.map((i) => i.code)).toContain("sub_out_not_on_field");
  });
  it("a red card leaves 10; replacing the sent-off player is flagged", () => {
    const r = L([E("red", 10 * M, { uid: "a" }), E("sub", 20 * M, { outUid: "a", inUid: "z" })]);
    expect(toMinutes(r.minutesMs.a)).toBe(10); expect(r.minutesMs.z).toBeUndefined();
    expect(r.issues.map((i) => i.code)).toContain("sub_for_sent_off");
  });
  it("a 12th player coming on with nobody off is flagged", () => {
    const r = L([E("sub", 10 * M, { outUid: "__none__", inUid: "z" })]);
    expect(r.issues.map((i) => i.code)).toContain("more_than_11");
  });
  it("overtime and early endings use the real end of the clock", () => {
    expect(toMinutes(L([], game({ clock: { elapsedMs: 100 * M, half: 4 } })).minutesMs.a)).toBe(100);
    expect(toMinutes(L([], game({ clock: { elapsedMs: 62 * M, half: 2 } })).minutesMs.a)).toBe(62);
  });
  it("onAt answers who was on the field at a moment (a goal at the sub moment belongs to the player going off)", () => {
    const r = L([E("sub", 20 * M, { outUid: "a", inUid: "z" })]);
    expect(r.onAt("a", 20 * M)).toBe(true); expect(r.onAt("z", 20 * M)).toBe(false); expect(r.onAt("z", 21 * M)).toBe(true);
  });
});

describe("game order", () => {
  it("orders a same-day doubleheader by creation time, not by id", async () => {
    const { compareGamesDesc } = await import("./definitions");
    const early = { id: "zzz", date: "2026-12-19", createdAt: { seconds: 100 } };
    const late = { id: "aaa", date: "2026-12-19", createdAt: { seconds: 200 } };
    const older = { id: "mmm", date: "2026-12-18", createdAt: { seconds: 999 } };
    expect([early, older, late].sort(compareGamesDesc).map((g) => g.id)).toEqual(["aaa", "zzz", "mmm"]);
  });
});
