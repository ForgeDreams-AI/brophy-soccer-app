import { describe, it, expect } from "vitest";
import { normalizeGame } from "./eventNormalization";
import { reconstructLineup } from "./lineups";
import { validateGame, VALIDATION_CODES } from "./dataValidation";

const S = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "gk"];
const M = 60000;
const game = (x = {}) => ({ id: "g1", status: "final", date: "2026-12-16", starters: S, roster: { a: { name: "Alex" }, b: { name: "Ben" } }, clock: { running: false, elapsedMs: 80 * M, half: 2 }, ...x });
let n = 0;
const E = (type, ms, x = {}) => ({ id: `e${++n}`, gameId: "g1", type, ms, ts: 1e12 + (ms ?? 0), half: ms >= 40 * M ? 2 : 1, ...x });
const run = (g, ev) => validateGame(normalizeGame(g, ev));
const codes = (r) => r.issues.map((i) => i.code);
const one = (r, code) => r.issues.find((i) => i.code === code);

describe("validateGame", () => {
  it("a clean game has no issues", () => {
    const ev = [E("pass", 1 * M, { uid: "a", toUid: "b" }), E("goal", 2 * M, { uid: "b", x: 0.5, y: 0.1 }), E("assist", 2 * M, { uid: "a" }), E("opp_goal", 50 * M)];
    ev[2].ts = ev[1].ts + 1;
    const r = run(game(), ev);
    expect(r.issues).toEqual([]);
    expect(r.counts).toMatchObject({ error: 0, warning: 0, info: 0, total: 0 });
  });

  it("every code has a severity and a title", () => {
    for (const v of Object.values(VALIDATION_CODES)) { expect(["error", "warning", "info"]).toContain(v.severity); expect(v.title).toBeTruthy(); }
  });

  it("never mutates its inputs", () => {
    const g = game();
    const ev = [E("goal", 95 * M, { uid: "a" }), E("pass", M, { uid: "a", toUid: "a" }), E("sub", 10 * M, { outUid: "zz", inUid: "y" })];
    const norm = normalizeGame(g, ev);
    const before = JSON.stringify({ g, ev, events: norm.events, meta: norm.meta });
    validateGame(norm);
    expect(JSON.stringify({ g, ev, events: norm.events, meta: norm.meta })).toBe(before);
  });

  it("duplicate_id: the same event id twice (error), flagged not removed", () => {
    const e = E("shot_on", 5 * M, { uid: "a" });
    const r = run(game(), [e, { ...e }]);
    expect(one(r, "duplicate_id")).toMatchObject({ severity: "error", eventIds: [e.id, e.id] });
  });

  it("duplicate_goal: same scorer within 2 s is an error; duplicate_event for other stats", () => {
    const r = run(game(), [E("goal", 10 * M, { uid: "a" }), E("goal", 10 * M + 1000, { uid: "a" }), E("won", 20 * M, { uid: "b" }), E("won", 20 * M + 500, { uid: "b" })]);
    expect(one(r, "duplicate_goal")).toMatchObject({ severity: "error", ms: 10 * M });
    expect(one(r, "duplicate_goal").eventIds).toHaveLength(2);
    expect(one(r, "duplicate_event")).toMatchObject({ severity: "warning" });
    expect(one(r, "duplicate_goal").message).toMatch(/Alex/);
  });

  it("no duplicate for different players, > 2 s apart, or same clock minute typed in later", () => {
    const later = E("goal", 0, { uid: "a" }); later.ts += 30000; // clock stopped, typed 30 s later
    const r = run(game(), [E("goal", 10 * M, { uid: "a" }), E("goal", 10 * M + 500, { uid: "b" }), E("goal", 10 * M + 5000, { uid: "a" }), E("goal", 0, { uid: "a" }), later]);
    expect(codes(r)).not.toContain("duplicate_goal");
  });

  it("negative_clock and missing_clock", () => {
    const r = run(game(), [E("shot_off", -5000, { uid: "a" }), E("corner", null)]);
    expect(one(r, "negative_clock").severity).toBe("error");
    expect(one(r, "missing_clock").severity).toBe("info");
  });

  it("after_final_whistle and goal_after_whistle (warning; the goal still counts)", () => {
    const r = run(game(), [E("goal", 95 * M, { uid: "a" }), E("corner", 85 * M), E("foul", 80 * M + 500, { uid: "b" })]);
    expect(one(r, "goal_after_whistle")).toMatchObject({ severity: "warning", ms: 95 * M });
    expect(one(r, "goal_after_whistle").message).toMatch(/still counts/);
    expect(one(r, "after_final_whistle").ms).toBe(85 * M);
    expect(r.issues.filter((i) => i.code === "after_final_whistle")).toHaveLength(1); // 0.5 s past is within tolerance
  });

  it("no after-whistle check when the clock never ran; clock_never_ran is info", () => {
    const r = run(game({ clock: { running: false, elapsedMs: 0 } }), [E("goal", 0, { uid: "a" })]);
    expect(codes(r)).not.toContain("goal_after_whistle");
    expect(one(r, "clock_never_ran").severity).toBe("info");
  });

  it("missing_event_id, missing_player, pass_without_receiver, self_pass", () => {
    const noId = E("shot_on", M, { uid: "a" }); delete noId.id;
    const r = run(game(), [noId, E("tackle", 2 * M), E("pass", 3 * M, { uid: "a" }), E("pass", 4 * M, { uid: "b", toUid: "b" }), E("goal", 5 * M, { how: "own" })]);
    expect(one(r, "missing_event_id").severity).toBe("warning");
    expect(r.issues.filter((i) => i.code === "missing_player")).toHaveLength(1); // own goal by them needs no player
    expect(one(r, "pass_without_receiver").severity).toBe("warning");
    expect(one(r, "self_pass")).toMatchObject({ severity: "error" });
  });

  it("invalid_spot: present but outside 0..1, or only half there", () => {
    const r = run(game(), [E("shot_on", M, { uid: "a", x: 1.4, y: 0.2 }), E("shot_off", 2 * M, { uid: "a", x: 0.4 }), E("goal", 3 * M, { uid: "a", x: 0.5, y: 0.1 }), E("shot_off", 4 * M, { uid: "a" })]);
    expect(r.issues.filter((i) => i.code === "invalid_spot")).toHaveLength(2);
  });

  it("off_field_event: a bench player credited with a stat; subs and cards are fine", () => {
    const r = run(game(), [E("shot_on", 5 * M, { uid: "z" }), E("sub", 10 * M, { outUid: "a", inUid: "z" }), E("shot_on", 10 * M, { uid: "z" }), E("pass", 20 * M, { uid: "b", toUid: "a" }), E("yellow", 30 * M, { uid: "q" })]);
    const off = r.issues.filter((i) => i.code === "off_field_event");
    expect(off.map((i) => i.ms)).toEqual([5 * M, 20 * M]); // z before coming on; a (receiver) after going off
  });

  it("bad subs and more than 11 come from the line-up reconstruction", () => {
    const r = run(game(), [
      E("sub", 5 * M, { outUid: "bench1", inUid: "bench2" }),
      E("red", 10 * M, { uid: "a" }), E("sub", 12 * M, { outUid: "a", inUid: "z" }),
      E("sub", 14 * M, { outUid: "b", inUid: "c" }),
      E("sub", 16 * M, { outUid: "__none__", inUid: "y" }), E("sub", 17 * M, { outUid: "__none__", inUid: "x" }),
      E("sub", 20 * M, { outUid: "d", inUid: "a" }),
    ]);
    expect(one(r, "sub_out_not_on_field").severity).toBe("error");
    expect(one(r, "sub_for_sent_off").severity).toBe("error");
    expect(one(r, "sub_in_already_on").severity).toBe("warning");
    expect(one(r, "more_than_11").severity).toBe("error"); // a sent off → 10; y makes 11; x would be 12
    expect(one(r, "sent_off_reentry").severity).toBe("error");
    expect(one(r, "sub_out_not_on_field").eventIds).toHaveLength(1);
  });

  it("too_many_starters, duplicate_starter", () => {
    const r = run(game({ starters: [...S, "z", "a"] }), []);
    expect(one(r, "too_many_starters").severity).toBe("error");
    expect(one(r, "duplicate_starter").severity).toBe("warning");
  });

  it("player_time_exceeds_11 (passed-in line-up is used)", () => {
    const norm = normalizeGame(game(), []);
    const lu = { ...reconstructLineup(norm), issues: [{ code: "player_time_exceeds_11", eventIds: [] }] };
    expect(one(validateGame(norm, lu), "player_time_exceeds_11").severity).toBe("error");
  });

  it("assist_without_goal; a linked assist is fine", () => {
    const goal = E("goal", 30 * M, { uid: "a" });
    const linked = { ...E("assist", 30 * M, { uid: "b" }), ts: goal.ts + 1 };
    const nearby = E("assist", 50 * M + 3000, { uid: "b" });
    const g2 = E("goal", 50 * M, { uid: "c" });
    const lone = E("assist", 60 * M, { uid: "b" });
    const r = run(game(), [goal, linked, g2, nearby, lone]);
    expect(r.issues.filter((i) => i.code === "assist_without_goal").map((i) => i.eventIds[0])).toEqual([lone.id]);
  });

  it("opp_save_without_shot is info; a save paired with our shot isn't flagged", () => {
    const r = run(game(), [E("shot_on", 10 * M, { uid: "a" }), E("opp_save", 10 * M + 5000), E("opp_save", 30 * M)]);
    expect(r.issues.filter((i) => i.code === "opp_save_without_shot").map((i) => i.ms)).toEqual([30 * M]);
    expect(one(r, "opp_save_without_shot").severity).toBe("info");
  });

  it("possession_exceeds_clock and possession_invalid", () => {
    expect(one(run(game({ possession: { usMs: 70 * M, themMs: 40 * M } }), []), "possession_exceeds_clock").severity).toBe("warning");
    expect(codes(run(game({ possession: { usMs: 45 * M, themMs: 35 * M + 30000 } }), []))).not.toContain("possession_exceeds_clock");
    expect(one(run(game({ possession: { usMs: -5, themMs: 10 } }), []), "possession_invalid").severity).toBe("error");
    expect(one(run(game({ possession: { usMs: "x", themMs: 10 } }), []), "possession_invalid")).toBeTruthy();
  });

  it("not_final for a live game", () => {
    expect(one(run(game({ status: "live" }), []), "not_final").severity).toBe("info");
  });

  it("legacy events with missing fields don't throw", () => {
    const r = validateGame(normalizeGame({ id: "old" }, [{ type: "goal" }, { type: "pass" }, { type: "sub" }]));
    expect(r.counts.total).toBeGreaterThan(0);
    expect(r.counts.total).toBe(r.counts.error + r.counts.warning + r.counts.info);
    expect(validateGame(null).issues).toEqual([]);
  });
});
