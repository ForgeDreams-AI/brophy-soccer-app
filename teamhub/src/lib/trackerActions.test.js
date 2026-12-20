import { describe, it, expect } from "vitest";
import { planAction, planUndo, nextSeq, stampEvent, DUP_GUARD_MS } from "./trackerActions.js";
import { SCHEMA_VERSION } from "./intelligence/definitions.js";
import { score, playerLines } from "./gameStats.js";

// A tiny in-memory tracker: applies plans the way LiveTracker does (events
// stored by doc id, ball moved to plan.possession, Undo via planUndo).
function session() {
  let n = 0;
  const newId = () => `id${++n}`;
  const docs = new Map();
  const st = { side: null, uid: null, loose: null, ms: 0, half: 1, ts: 1000, seq: 1, guard: null };
  const events = () => [...docs.values()];
  const run = (action, { ts = st.ts + 1000, ms = st.ms + 1000 } = {}) => {
    st.ts = ts; st.ms = ms;
    const plan = planAction({ ...st, events: events() }, action, { newId });
    plan.events.forEach((e) => docs.set(e.id, e));
    if (plan.possession) { st.side = plan.possession.side; st.uid = plan.possession.uid; st.loose = plan.possession.loose || null; }
    st.seq = plan.seq; st.guard = plan.guard;
    return plan;
  };
  const undo = () => {
    const u = planUndo(events());
    if (!u) return null;
    u.ids.forEach((id) => docs.delete(id));
    if (u.restore) { st.side = u.restore.side; st.uid = u.restore.uid; st.loose = null; }
    return u;
  };
  const types = () => events().map((e) => e.type);
  return { run, undo, events, types, st, docs, newId };
}
const tap = (uid) => ({ kind: "tap", uid });

describe("acceptance drill: #4 → #6 → #10 → Blocked", () => {
  it("four taps = two inferred passes + one blocked attempt by #10 (+ #6's linked key pass), no follow-up", () => {
    const t = session();
    expect(t.run(tap("p4")).events).toEqual([]); // first tap from unknown: carrier only
    t.run(tap("p6"));
    t.run(tap("p10"));
    const shot = t.run({ kind: "shot", outcome: "blocked" });
    const ev = t.events();
    expect(ev.map((e) => e.type)).toEqual(["pass", "pass", "shot_blocked", "key_pass"]);
    expect(ev.filter((e) => e.type === "pass")).toHaveLength(2);
    expect(ev.filter((e) => ["goal", "shot_on", "shot_off", "shot_blocked"].includes(e.type))).toHaveLength(1);
    expect(ev[0]).toMatchObject({ uid: "p4", toUid: "p6", src: "inferred" });
    expect(ev[1]).toMatchObject({ uid: "p6", toUid: "p10", src: "inferred" });
    expect(ev[2]).toMatchObject({ uid: "p10", src: "tap", v: SCHEMA_VERSION, prevSide: "us", prevUid: "p10" });
    expect(ev[2].x).toBeUndefined(); // location optional, never invented
    // #6's pass led straight to the attempt: an inferred key pass, linked to
    // the shot and undone with it (not a separate play).
    expect(shot.keyPass).toBe("p6");
    expect(ev[3]).toMatchObject({ uid: "p6", src: "inferred", keyPassOf: ev[2].id, act: ev[2].act });
    // Ball still live, ours, nobody on it: no follow-up prompt, no event.
    expect(t.st).toMatchObject({ side: "us", uid: null, loose: "blocked" });
    expect(shot.needsShooter).toBeUndefined();
  });

  it("undo removes the whole group and the outcome can be recorded again as Saved", () => {
    const t = session();
    ["p4", "p6", "p10"].forEach((u) => t.run(tap(u)));
    t.run({ kind: "shot", outcome: "blocked" });
    const u = t.undo();
    expect(u.events.map((e) => e.type)).toEqual(["shot_blocked", "key_pass"]);
    expect(t.st).toMatchObject({ side: "us", uid: "p10" }); // carrier restored
    t.run({ kind: "shot", outcome: "saved" }, { ts: t.st.ts + 2000 });
    expect(t.types()).toEqual(["pass", "pass", "shot_on", "key_pass"]);
    expect(t.st).toMatchObject({ side: "them", loose: "saved" });
  });

  it("all events share sequence order and carry schema version", () => {
    const t = session();
    ["p4", "p6", "p10"].forEach((u) => t.run(tap(u)));
    t.run({ kind: "shot", outcome: "wide" });
    const seqs = t.events().map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(t.events().every((e) => e.v === SCHEMA_VERSION && e.act && e.half === 1)).toBe(true);
  });
});

describe("key pass and assist links", () => {
  it("a non-goal shot after a pass to the shooter records an inferred key pass in the same group", () => {
    const t = session();
    t.run(tap("p4")); t.run(tap("p10"));
    const plan = t.run({ kind: "shot", outcome: "saved" });
    expect(plan.events.map((e) => e.type)).toEqual(["shot_on", "key_pass"]);
    expect(plan.events[1]).toMatchObject({ uid: "p4", src: "inferred", act: plan.events[0].act });
    t.undo();
    expect(t.types()).toEqual(["pass"]); // shot and key pass go together
  });

  it("quick goal after a pass to the scorer: inferred assist linked to the goal", () => {
    const t = session();
    t.run(tap("p4")); t.run(tap("p9"));
    const plan = t.run({ kind: "shot", outcome: "goal" });
    const [goal, assist] = plan.events;
    expect(goal).toMatchObject({ type: "goal", uid: "p9", how: "open", src: "tap" });
    expect(assist).toMatchObject({ type: "assist", uid: "p4", src: "inferred", assistOf: goal.id, act: goal.act });
    expect(assist.ts).toBe(goal.ts + 1); // old goal/assist pairing still works
    expect(score(t.events())).toMatchObject({ us: 1, them: 0 });
    expect(t.st).toMatchObject({ side: "them", uid: null });
    t.undo();
    expect(score(t.events()).us).toBe(0);
    expect(t.types()).toEqual(["pass"]);
    expect(t.st).toMatchObject({ side: "us", uid: "p9" });
  });

  it("goal with no preceding pass: no assist", () => {
    const t = session();
    t.run({ kind: "opp" });
    t.run(tap("p9")); // regain
    const plan = t.run({ kind: "shot", outcome: "goal" });
    expect(plan.events.map((e) => e.type)).toEqual(["goal"]);
    expect(plan.assist).toBe(null);
  });

  it("goal when the last play was not a pass to the scorer (rebound): no assist", () => {
    const t = session();
    t.run(tap("p4")); t.run(tap("p9"));
    t.run({ kind: "shot", outcome: "blocked" });
    t.run(tap("p7"));
    const plan = t.run({ kind: "shot", outcome: "goal" });
    expect(plan.events.map((e) => e.type)).toEqual(["goal"]);
  });

  it("detailed mode: chosen assist is a tap; 'No assist' (null) records none", () => {
    const t = session();
    t.run(tap("p4")); t.run(tap("p9"));
    const a = t.run({ kind: "shot", outcome: "goal", spot: { x: 0.5, y: 0.1 }, how: "pen", assist: "p2" });
    expect(a.events[0]).toMatchObject({ x: 0.5, y: 0.1, how: "pen" });
    expect(a.events[1]).toMatchObject({ type: "assist", uid: "p2", src: "tap" });
    t.undo();
    const b = t.run({ kind: "shot", outcome: "goal", assist: null }, { ts: t.st.ts + 5000 });
    expect(b.events.map((e) => e.type)).toEqual(["goal"]);
  });
});

describe("possession rows of the contract", () => {
  it("#4 → opponent → #6: one loss for #4, one regain for #6, no pass", () => {
    const t = session();
    t.run(tap("p4"));
    t.run({ kind: "opp" });
    t.run(tap("p6"));
    const ev = t.events();
    expect(ev.map((e) => e.type)).toEqual(["lost", "won"]);
    expect(ev[0]).toMatchObject({ uid: "p4", src: "inferred" });
    expect(ev[0].cause).toBeUndefined(); // cause unknown, never "failed pass"
    expect(ev[1]).toMatchObject({ uid: "p6", src: "inferred" });
  });

  it("opponent tapped from unknown: no loss for anybody", () => {
    const t = session();
    expect(t.run({ kind: "opp" }).events).toEqual([]);
    expect(t.st.side).toBe("them");
  });

  it("same-player taps: no self-pass, no duplicate", () => {
    const t = session();
    t.run(tap("p4"));
    expect(t.run(tap("p4")).events).toEqual([]);
    expect(t.run(tap("p4")).ignored).toBe("same-carrier");
    t.run(tap("p6"));
    expect(t.types()).toEqual(["pass"]);
  });

  it("throw-in after a dead ball: no pass, no loss, no regain", () => {
    const t = session();
    t.run(tap("p4"));
    const dead = t.run({ kind: "dead" });
    expect(dead.events).toEqual([]);
    expect(dead.clearsCarrier).toBe(true);
    t.run(tap("p2")); // our throw-in taker
    expect(t.types()).toEqual([]);
    t.run(tap("p8")); // the throw itself is a pass
    expect(t.types()).toEqual(["pass"]);
    t.run({ kind: "dead" });
    t.run({ kind: "opp" }); // their throw-in: nobody of ours lost it
    expect(t.types()).toEqual(["pass"]);
  });

  it("rebound after a blocked shot: no pass, no loss, no regain", () => {
    const t = session();
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "blocked" });
    t.run(tap("p7"));
    expect(t.types()).toEqual(["shot_blocked"]);
    expect(t.st).toMatchObject({ side: "us", uid: "p7", loose: null });
    t.run(tap("p8")); // play goes on normally
    expect(t.types()).toEqual(["shot_blocked", "pass"]);
  });

  it("blocked then cleared by them: no loss for anybody", () => {
    const t = session();
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "blocked" });
    t.run({ kind: "opp" });
    expect(t.types()).toEqual(["shot_blocked"]);
  });

  it("rebound off the keeper after a save: no regain", () => {
    const t = session();
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "saved" });
    t.run(tap("p9"));
    expect(t.types()).toEqual(["shot_on"]);
  });

  it("after a save the keeper holds (opponent tap), then a real regain", () => {
    const t = session();
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "saved" });
    expect(t.run({ kind: "opp" }).events).toEqual([]);
    expect(t.st.loose).toBe(null);
    t.run(tap("p5"));
    expect(t.types()).toEqual(["shot_on", "won"]);
  });

  it("wide → their goal kick: no turnover; winning it back is a regain", () => {
    const t = session();
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "wide" });
    expect(t.types()).toEqual(["shot_off"]);
    expect(t.st).toMatchObject({ side: "them", loose: null });
    t.run(tap("p3"));
    expect(t.types()).toEqual(["shot_off", "won"]);
  });

  it("halftime boundary: no cross-period pass", () => {
    const t = session();
    t.run(tap("p4"));
    t.run({ kind: "period" });
    t.st.half = 2;
    t.run(tap("p9")); // 2nd-half kick-off
    t.run(tap("p6"));
    const ev = t.events();
    expect(ev.map((e) => e.type)).toEqual(["pass"]);
    expect(ev[0]).toMatchObject({ uid: "p9", toUid: "p6", half: 2 });
  });
});

describe("shots without a known carrier", () => {
  it("asks for the shooter instead of guessing", () => {
    const t = session();
    const p = t.run({ kind: "shot", outcome: "wide" });
    expect(p.events).toEqual([]);
    expect(p.needsShooter).toBe(true);
    t.run(tap("p10"));
    t.run({ kind: "shot", outcome: "blocked" });
    const r = t.run({ kind: "shot", outcome: "saved", uid: "p7" }); // picked in the player picker
    expect(r.events[0]).toMatchObject({ type: "shot_on", uid: "p7", prevSide: "us", prevUid: null });
  });
});

describe("no duplicates", () => {
  it("the same shot button twice within the guard window = one event", () => {
    const t = session();
    t.run(tap("p10"));
    const first = t.run({ kind: "shot", outcome: "blocked" });
    // The ball is loose now, so pass the shooter explicitly as the second
    // fire of the same button would (same player, same outcome).
    const second = t.run({ kind: "shot", outcome: "blocked", uid: "p10" }, { ts: first.events[0].ts + DUP_GUARD_MS - 50 });
    expect(second.ignored).toBe("duplicate");
    expect(t.types()).toEqual(["shot_blocked"]);
    // Outside the window it is a real second shot.
    t.run({ kind: "shot", outcome: "blocked", uid: "p10" }, { ts: first.events[0].ts + DUP_GUARD_MS + 600 });
    expect(t.types()).toEqual(["shot_blocked", "shot_blocked"]);
  });

  it("a different outcome or player inside the window is not swallowed", () => {
    const t = session();
    t.run(tap("p10"));
    const first = t.run({ kind: "shot", outcome: "blocked" });
    t.run({ kind: "shot", outcome: "saved", uid: "p7" }, { ts: first.events[0].ts + 100 });
    expect(t.types()).toEqual(["shot_blocked", "shot_on"]);
  });

  it("offline retry: replaying the same planned writes keeps one doc per id", () => {
    const t = session();
    t.run(tap("p4")); t.run(tap("p6"));
    const plan = t.run({ kind: "shot", outcome: "goal" });
    plan.events.forEach((e) => t.docs.set(e.id, { ...e })); // the queued write sent again
    expect(t.types()).toEqual(["pass", "goal", "assist"]);
    expect(score(t.events()).us).toBe(1);
  });
});

describe("planUndo on older events (no act)", () => {
  it("goal + assist paired by ts, subs by subBatch, possession taps restore the ball", () => {
    const old = [
      { id: "a", type: "pass", uid: "p1", toUid: "p2", ts: 1, prevSide: "us", prevUid: "p1" },
      { id: "b", type: "goal", uid: "p2", ts: 10 },
      { id: "c", type: "assist", uid: "p1", ts: 11 },
    ];
    expect(planUndo(old).ids).toEqual(["b", "c"]);
    expect(planUndo(old.slice(0, 1))).toMatchObject({ ids: ["a"], restore: { side: "us", uid: "p1" } });
    const subs = [{ id: "s1", type: "sub", subBatch: "b1", ts: 5 }, { id: "s2", type: "sub", subBatch: "b1", ts: 5 }, { id: "f", type: "shape", ts: 9 }];
    expect(planUndo(subs).ids.sort()).toEqual(["s1", "s2"]);
    expect(planUndo([])).toBe(null);
  });
});

describe("helpers", () => {
  it("nextSeq continues after the highest saved seq; stampEvent marks taps", () => {
    expect(nextSeq([])).toBe(1);
    expect(nextSeq([{ seq: 4 }, { seq: 9 }, {}])).toBe(10);
    expect(stampEvent({ type: "corner" }, { act: "x", seq: 3 })).toMatchObject({ type: "corner", src: "tap", v: SCHEMA_VERSION, act: "x", seq: 3 });
  });

  it("stats derived from planned events count the drill correctly", () => {
    const t = session();
    ["p4", "p6", "p10"].forEach((u) => t.run(tap(u)));
    t.run({ kind: "shot", outcome: "blocked" });
    const lines = playerLines({ starters: ["p4", "p6", "p10"] }, t.events(), 0);
    expect(lines.p4.pass).toBe(1);
    expect(lines.p6.pass).toBe(1);
    expect(lines.p10.shots).toBe(1);
    expect(lines.p6.key_pass).toBe(1);
  });
});
