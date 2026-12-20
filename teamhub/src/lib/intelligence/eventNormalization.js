// ─── Intelligence: event normalisation ─────────────────────────────────────
// Turns a game doc + its raw gameEvents (+ an optional coach review overlay)
// into one ordered, annotated list that every Intelligence module reads.
// Nothing is deleted or rewritten: review corrections are applied on a copy,
// excluded events are set aside (and listed), and the raw docs stay as they
// were. Pure, no Firebase.
import { LINEUP_TYPES, POSSESSION_TYPES, EXTENDED_TYPES, EXTENDED_SINCE, validSpot, HALF_MS } from "./definitions";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Where did this event come from? Explicit `src` (2.1.0+) wins; older
// possession taps carry prevSide; everything else was a manual tap.
export function sourceOf(e) {
  // 2.1.0 tracker writes "tap" for a direct tap; that is a manual entry.
  if (e.src) return e.src === "tap" ? "manual" : e.src;
  if (POSSESSION_TYPES.has(e.type) && e.prevSide !== undefined) return "inferred";
  return "manual";
}

// Period: the tracker stamps `half` (1, 2, 3 = OT1, 4 = OT2). Events from
// before stamping fall back to the clock (40-minute halves).
export function periodOf(e) {
  if (Number.isInteger(e.half) && e.half >= 1) return e.half;
  const ms = num(e.ms);
  return ms != null && ms > HALF_MS ? 2 : 1;
}

// Clock order. Same clock time: line-up changes first (a sub at 40:00 is in
// place before the next play), then phone time, then the saved order.
const rank = (e) => (LINEUP_TYPES.has(e.type) ? 0 : 1);
export const compareEvents = (a, b) =>
  (a.ms ?? 0) - (b.ms ?? 0) || rank(a) - rank(b) || (a.seq ?? 0) - (b.seq ?? 0) || (a.ts ?? 0) - (b.ts ?? 0) || String(a.id || "").localeCompare(String(b.id || ""));

// Coach review overlay (coach-only doc gameReviews/{gameId}):
//   { corrections: { [eventId]: { set: { field: value } } },
//     excluded: { [eventId]: "reason" },
//     added: [event] }   // missed taps entered after the whistle
export function applyReview(events, review) {
  if (!review) return { events: events.map((e) => ({ ...e })), excluded: [] };
  const corr = review.corrections || {};
  const excl = review.excluded || {};
  const out = []; const excluded = [];
  for (const e of events) {
    if (e.id && excl[e.id]) { excluded.push({ ...e, excludedReason: excl[e.id] }); continue; }
    const c = e.id && corr[e.id];
    out.push(c?.set ? { ...e, ...c.set, corrected: true, original: pick(e, Object.keys(c.set)) } : { ...e });
  }
  for (const a of review.added || []) out.push({ ...a, src: "review", added: true });
  return { events: out, excluded };
}
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] === undefined ? null : o[k]]));

// When did the game end on the match clock? The saved clock, or — if the
// clock never ran (stats entered afterwards) — unknown.
export function gameEndMs(game, events = []) {
  const c = game?.clock;
  const clockEnd = num(c?.elapsedMs) || 0;
  const lastEvent = events.reduce((m, e) => Math.max(m, num(e.ms) || 0), 0);
  if (clockEnd > 0) return { endMs: Math.max(clockEnd, 0), known: true, lastEventMs: lastEvent };
  return { endMs: lastEvent, known: false, lastEventMs: lastEvent };
}

export function normalizeGame(game, rawEvents = [], review = null) {
  const own = rawEvents.filter((e) => !e.gameId || !game?.id || e.gameId === game.id);
  const { events: applied, excluded } = applyReview(own, review);
  const events = applied.map((e, i) => ({
    ...e,
    ms: num(e.ms),
    period: periodOf(e),
    src: sourceOf(e),
    spot: validSpot(e) ? { x: e.x, y: e.y } : null,
    _i: i,
  }));
  events.sort(compareEvents);
  events.forEach((e, i) => { e.order = i; });
  const end = gameEndMs(game, events);
  const plays = events.filter((e) => !LINEUP_TYPES.has(e.type));
  const spotTypes = new Set(["goal", "shot_on", "shot_off", "shot_blocked", "opp_goal", "opp_shot", "save"]);
  const spotEvents = plays.filter((e) => spotTypes.has(e.type) && e.how !== "own");
  const extended = (game?.date || "") >= EXTENDED_SINCE || events.some((e) => EXTENDED_TYPES.includes(e.type));
  return {
    game,
    events,
    excluded,
    meta: {
      endMs: end.endMs,
      endKnown: end.known,
      lastEventMs: end.lastEventMs,
      final: game?.status === "final",
      // ms resolution: every tracker event carries the clock in ms.
      clockPrecision: events.length && events.every((e) => e.ms != null) ? "ms" : "partial",
      extendedTracking: extended,
      coverage: {
        spots: { mapped: spotEvents.filter((e) => e.spot).length, total: spotEvents.length },
        recipients: { known: plays.filter((e) => e.type === "pass" && e.toUid).length, total: plays.filter((e) => e.type === "pass").length },
        lossCause: { known: plays.filter((e) => e.type === "lost" && e.cause && e.cause !== "unknown").length, total: plays.filter((e) => e.type === "lost").length },
      },
      reviewed: Boolean(review),
    },
  };
}

// Several games at once, newest first. `reviews` = { [gameId]: review }.
export function normalizeSeason(games = [], eventsByGame = {}, reviews = {}) {
  return [...games]
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.id).localeCompare(String(a.id)))
    .map((g) => normalizeGame(g, eventsByGame[g.id] || [], reviews[g.id] || null));
}
