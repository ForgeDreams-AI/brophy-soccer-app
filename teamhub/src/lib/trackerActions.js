// ─── Live tracker: what one tap records ────────────────────────────────────
// The live-tracking contract (one person, one phone) as a pure planner. The
// tracker screen describes the tap; planAction says exactly which events to
// write and where the ball is afterwards. No Firebase, no React, so every
// row of the contract is unit-tested (trackerActions.test.js).
//
//   Tap first Brophy player from unknown → carrier only, no pass, no regain
//   Tap a different teammate             → one inferred pass
//   Tap the same carrier                 → nothing
//   Tap opponent                         → one loss for the known carrier (cause unknown)
//   Tap Brophy after opponent            → one regain, no pass across the change
//   Goal / Saved / Wide / Blocked        → one attempt with its outcome, spot optional
//   Dead ball / restart / period end     → carrier cleared, no events
//   Undo                                 → the whole action group goes, ball put back
//
// Every event one tap creates shares `act` (the undo group) and carries
// src ("tap" = the operator pressed it, "inferred" = worked out from taps),
// v (schema version), seq (order within the tracker session) and the
// existing ms / half / ts / prevSide / prevUid fields. Older events have
// none of these and keep working (planUndo falls back to the old rules).

import { possessionEvents, lastPasserTo } from "./gameStats.js";
import { SCHEMA_VERSION } from "./intelligence/definitions.js";

// Detailed entry (spot sheet + assist picker) on this phone: "1" = on.
// Quick mode (the default) records shots in one tap.
export const TRACK_DETAIL_KEY = "brophy_track_detail";
// The same record button for the same player twice within this window is
// one press (a bounced finger or a double-fired click), not two shots.
export const DUP_GUARD_MS = 350;

export const OUTCOME_TYPE = { goal: "goal", saved: "shot_on", wide: "shot_off", blocked: "shot_blocked" };
export const TYPE_OUTCOME = { goal: "goal", shot_on: "saved", shot_off: "wide", shot_blocked: "blocked" };

let counter = 0;
const defaultId = () => `e${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Next sequence number for a tracker session that opens on these events.
export const nextSeq = (events = []) => events.reduce((m, e) => (Number.isFinite(e?.seq) && e.seq >= m ? e.seq + 1 : m), 1);

const noop = (state, extra = {}) => ({ events: [], possession: null, clearsCarrier: false, undoGroup: null, guard: state.guard || null, seq: state.seq, ...extra });

// state = { side: "us"|"them"|null, uid, loose: null|"saved"|"blocked",
//           ms, half, ts, seq, events (already saved, for the passer),
//           guard: { key, at } | null }
// action = { kind: "tap", uid } | { kind: "opp" } | { kind: "dead" }
//        | { kind: "period" }
//        | { kind: "shot", outcome: "goal"|"saved"|"wide"|"blocked", uid?,
//            spot?: {x,y}, how?, assist?: uid|null (undefined = infer) }
// opts.newId() makes the doc ids (client-side, so a retried write lands on
// the same doc instead of adding a second one).
// Returns { events, possession: {side, uid, loose} | null (unchanged),
//           clearsCarrier, undoGroup, guard, seq (next), ignored?, keyPass?, assist? }
export function planAction(state, action, { newId = defaultId } = {}) {
  const s = { side: null, uid: null, loose: null, ms: 0, half: 1, ts: 0, seq: 1, events: [], guard: null, ...state };
  const prev = { side: s.side || null, uid: s.side === "us" ? s.uid || null : null };
  let seq = s.seq;
  let ts = s.ts;
  const act = newId();
  const stamp = (type, fields, src) => ({
    id: undefined, type, ...fields, src, v: SCHEMA_VERSION, act, seq: seq++,
    ms: s.ms, half: s.half, ts: ts++, prevSide: prev.side, prevUid: prev.uid,
  });
  const done = (events, possession, extra = {}) => {
    events.forEach((e, i) => { e.id = i === 0 ? act : newId(); });
    return { events, possession, clearsCarrier: !possession?.uid, undoGroup: events.length ? act : null, guard: s.guard || null, seq, ...extra };
  };

  switch (action?.kind) {
    case "tap": {
      const uid = action.uid;
      if (!uid) return noop(s, { ignored: "no-player" });
      if (prev.side === "us" && prev.uid === uid) return noop(s, { ignored: "same-carrier" });
      const next = { side: "us", uid, loose: null };
      // A loose ball after our own shot (blocked back to us, keeper's
      // parry): our next player has a rebound, not a regain and not a pass.
      if (s.loose) return done([], next);
      const evs = possessionEvents(prev, next).map(({ type, prevSide, prevUid, ...f }) => stamp(type, f, "inferred")); // eslint-disable-line no-unused-vars
      return done(evs, next);
    }
    case "opp": {
      const next = { side: "them", uid: null, loose: null };
      if (prev.side === "them" && !s.loose) return noop(s, { ignored: "same-side" });
      if (s.loose) return done([], next); // nobody of ours had it: no loss to blame
      const evs = possessionEvents(prev, next).map(({ type, prevSide, prevUid, ...f }) => stamp(type, f, "inferred")); // eslint-disable-line no-unused-vars
      return done(evs, next);
    }
    case "dead":
    case "period":
      // Out of play, a restart or the end of a period: nobody has it. The
      // next tap starts fresh — no pass, regain or loss across the stop.
      return done([], { side: null, uid: null, loose: null });
    case "shot": {
      const type = OUTCOME_TYPE[action.outcome];
      const uid = action.uid || prev.uid;
      if (!type || !uid) return noop(s, { ignored: "no-shooter", needsShooter: Boolean(type) });
      const key = `shot:${action.outcome}:${uid}`;
      if (s.guard && s.guard.key === key && s.ts - s.guard.at >= 0 && s.ts - s.guard.at < DUP_GUARD_MS) return noop(s, { ignored: "duplicate" });
      const guard = { key, at: s.ts };
      const spot = action.spot && Number.isFinite(action.spot.x) && Number.isFinite(action.spot.y) ? { x: action.spot.x, y: action.spot.y } : {};
      const shot = stamp(type, { uid, ...spot, ...(type === "goal" ? { how: action.how || "open" } : {}) }, "tap");
      const evs = [shot];
      const passer = lastPasserTo(s.events || [], uid);
      let keyPass = null;
      let assist = null;
      if (type === "goal") {
        // Chosen in the picker (detailed) or, in quick mode, the pass that
        // reached the scorer right before the goal. Nothing else is guessed.
        const chosen = action.assist !== undefined;
        const a = chosen ? action.assist : passer;
        if (a && a !== uid) {
          assist = a;
          evs.push(stamp("assist", { uid: a }, chosen ? "tap" : "inferred"));
        }
      } else if (passer && passer !== uid) {
        keyPass = passer;
        evs.push(stamp("key_pass", { uid: passer }, "inferred"));
      }
      // Where the ball goes: goal → their kick-off; saved → their keeper
      // (a parry can still come back to us: rebound, no regain); wide →
      // their goal kick (not a turnover); blocked → still live, ours but
      // nobody known on it.
      const after = {
        goal: { side: "them", uid: null, loose: null },
        shot_on: { side: "them", uid: null, loose: "saved" },
        shot_off: { side: "them", uid: null, loose: null },
        shot_blocked: { side: "us", uid: null, loose: "blocked" },
      }[type];
      const out = done(evs, after, { guard, keyPass, assist });
      // The link that makes the assist / key pass traceable to its attempt.
      if (assist) out.events[1].assistOf = out.events[0].id;
      if (keyPass) out.events[1].keyPassOf = out.events[0].id;
      return out;
    }
    default:
      return noop(s, { ignored: "unknown" });
  }
}

// Undo the newest play. Returns { ids: [...], restore: {side, uid} | null,
// label } or null when there is nothing to undo.
//  - Events with `act`: the whole group, ball back to where it was before
//    the group's first event (prevSide/prevUid).
//  - Older events: several subs (subBatch) together, a goal with its assist
//    (assist ts = goal ts + 1), else the single event (ball put back when
//    it was a possession tap).
export function planUndo(events = []) {
  const plays = events.filter((e) => e && e.type !== "shape" && e.type !== "move");
  const last = [...plays].sort((a, b) => (b.ts || 0) - (a.ts || 0) || (b.seq || 0) - (a.seq || 0))[0];
  if (!last) return null;
  if (last.act) {
    const group = plays.filter((e) => e.act === last.act).sort((a, b) => (a.seq || 0) - (b.seq || 0) || (a.ts || 0) - (b.ts || 0));
    const first = group.find((e) => e.prevSide !== undefined);
    return { ids: group.map((e) => e.id), events: group, restore: first ? { side: first.prevSide ?? null, uid: first.prevUid ?? null } : null };
  }
  if (last.subBatch) {
    const group = events.filter((e) => e.subBatch === last.subBatch);
    return { ids: group.map((e) => e.id), events: group, restore: null };
  }
  const pair = last.type === "assist" ? events.find((e) => e.type === "goal" && (e.ts || 0) === (last.ts || 0) - 1) : null;
  if (pair) return { ids: [pair.id, last.id], events: [pair, last], restore: null };
  return { ids: [last.id], events: [last], restore: last.prevSide !== undefined ? { side: last.prevSide, uid: last.prevUid ?? null } : null };
}

// Group stamps for events the tracker writes outside planAction (corner,
// card, sub…): one act per tap, the next seq, source "tap".
export function stampEvent(fields, { act, seq }) {
  return { src: "tap", v: SCHEMA_VERSION, act, seq, ...fields };
}
