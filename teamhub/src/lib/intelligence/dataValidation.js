// ─── Intelligence: data validation ─────────────────────────────────────────
// Checks one normalised game (eventNormalization.normalizeGame) for taps that
// look wrong, and says so in plain English for coaches. It only REPORTS:
// nothing is deleted, merged or changed, and the inputs are never mutated.
// The stats keep counting what was logged (e.g. a goal after the final
// whistle still counts in the score) until a coach corrects it in review.
//
// Severity:
//   error   — the data can't be right as logged (same event saved twice,
//             negative clock, a pass to yourself, an impossible sub, more
//             than 11 on the field). Numbers built on it are wrong.
//   warning — probably wrong or incomplete, and it changes numbers; a coach
//             should look (a double tap, a goal after the whistle, an assist
//             with no goal, a player tapped while on the bench).
//   info    — worth knowing, numbers are still sound (a keeper save with no
//             logged shot, the clock never ran, the game is still live).
//
// validateGame(norm, lineup?) → { issues: [{ code, severity, message,
// eventIds, ms }], counts: { error, warning, info, total, byCode } }
import { reconstructLineup } from "./lineups";
import { LINEUP_TYPES } from "./definitions";
import { assistLinks, pairedOppSaves, PLAYER_ACTIONS } from "../gameStats";

export const DUPLICATE_WINDOW_MS = 2000;   // same type + player within 2 s
export const AFTER_WHISTLE_TOLERANCE_MS = 1000;
// Possession time may run a little past the match clock (taps a moment
// before kick-off / after a pause); more than this is flagged.
export const POSSESSION_TOLERANCE_MS = 60000;

// What each code means and how serious it is (the Data quality view lists these).
export const VALIDATION_CODES = {
  duplicate_id: { severity: "error", title: "Same event saved twice" },
  duplicate_event: { severity: "warning", title: "Possible double tap" },
  duplicate_goal: { severity: "error", title: "Possible double-counted goal" },
  negative_clock: { severity: "error", title: "Clock time before kick-off" },
  missing_clock: { severity: "info", title: "Event without a clock time" },
  after_final_whistle: { severity: "warning", title: "Event after the final whistle" },
  goal_after_whistle: { severity: "warning", title: "Goal after the final whistle" },
  missing_event_id: { severity: "warning", title: "Event without an id" },
  missing_player: { severity: "warning", title: "Player stat without a player" },
  pass_without_receiver: { severity: "warning", title: "Pass without a receiver" },
  self_pass: { severity: "error", title: "Pass to the same player" },
  invalid_spot: { severity: "warning", title: "Spot off the field map" },
  off_field_event: { severity: "warning", title: "Player not on the field" },
  sub_out_not_on_field: { severity: "error", title: "Sub for a player not on the field" },
  sub_for_sent_off: { severity: "error", title: "Sub for a sent-off player" },
  sub_in_already_on: { severity: "warning", title: "Sub for a player already on" },
  sent_off_reentry: { severity: "error", title: "Sent-off player came back on" },
  more_than_11: { severity: "error", title: "More than 11 on the field" },
  too_many_starters: { severity: "error", title: "More than 11 starters" },
  duplicate_starter: { severity: "warning", title: "Starter listed twice" },
  player_time_exceeds_11: { severity: "error", title: "Player minutes add up to more than 11 players" },
  assist_without_goal: { severity: "warning", title: "Assist without a goal" },
  opp_save_without_shot: { severity: "info", title: "Their keeper save with no logged shot" },
  possession_exceeds_clock: { severity: "warning", title: "Possession time longer than the game" },
  possession_invalid: { severity: "error", title: "Possession time is not valid" },
  clock_never_ran: { severity: "info", title: "Clock never ran" },
  not_final: { severity: "info", title: "Game not finished" },
};

const MIN = 60000;
const minute = (ms) => (ms == null ? "" : ` at ${Math.floor(Math.max(0, ms) / MIN) + 1}′`);
const TYPE_LABEL = Object.fromEntries([...PLAYER_ACTIONS.map((a) => [a.id, a.label.toLowerCase()]), ["pass", "pass"], ["sub", "substitution"], ["opp_goal", "opponent goal"], ["opp_save", "their keeper save"]]);
const label = (t) => TYPE_LABEL[t] || String(t || "event").replace(/_/g, " ");
const SCORING = new Set(["goal", "opp_goal"]);
// Stats that need a player. A goal without one is allowed only as an own
// goal by the opponent (how "own").
const PLAYER_TYPES = new Set([...PLAYER_ACTIONS.map((a) => a.id), "pass"]);
// Cards can be shown to players on the bench; line-up events aren't plays.
const OFF_FIELD_OK = new Set(["yellow", "red", ...LINEUP_TYPES]);
const blank = (v) => v === undefined || v === null || v === "";

export function validateGame(norm, lineup = null) {
  const issues = [];
  if (!norm) return { issues, counts: { error: 0, warning: 0, info: 0, total: 0, byCode: {} } };
  const game = norm?.game || {};
  const events = norm?.events || [];
  const meta = norm?.meta || {};
  const nameOf = (uid) => game.roster?.[uid]?.name || "a player";
  const add = (code, message, list = [], extra = {}) => {
    const evs = list.filter(Boolean);
    issues.push({
      code, severity: VALIDATION_CODES[code]?.severity || "warning", message,
      eventIds: evs.map((e) => e.id).filter(Boolean),
      ms: evs.length ? evs[0].ms ?? null : extra.ms ?? null,
    });
  };

  // ── Game-level notes ──
  if (!meta.final) add("not_final", "This game hasn't been ended yet, so it is left out of season numbers.");
  if (!meta.endKnown && events.length) add("clock_never_ran", "The game clock never ran, so minutes played (and anything per minute) are unknown for this game.");

  // ── Identity: missing and repeated ids ──
  const byId = new Map();
  for (const e of events) {
    if (blank(e.id)) { add("missing_event_id", `A ${label(e.type)}${minute(e.ms)} has no id, so it can't be corrected or linked.`, [e]); continue; }
    if (!byId.has(e.id)) byId.set(e.id, []);
    byId.get(e.id).push(e);
  }
  for (const [id, list] of byId) {
    if (list.length > 1) add("duplicate_id", `The same ${label(list[0].type)}${minute(list[0].ms)} is saved ${list.length} times (id ${id}).`, list);
  }

  // ── Double taps: same type + same player (and receiver / sub) within 2 s ──
  // "Within 2 s" on the match clock AND on the phone clock when both have it,
  // so stats typed in while the clock was stopped (all at the same minute,
  // seconds or minutes apart in real time) are not mistaken for double taps.
  const keyOf = (e) => [e.type, e.uid || "", e.toUid || "", e.outUid || "", e.inUid || ""].join("|");
  const groups = new Map();
  for (const e of events) {
    if (blank(e.id) || byId.get(e.id)?.length > 1) continue; // already reported
    const t = e.ms ?? e.ts;
    if (t == null) continue;
    const k = keyOf(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ e, t });
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.t - b.t);
    let run = [list[0]];
    const flush = () => {
      if (run.length < 2) return;
      const first = run[0].e;
      const who = first.uid ? ` by ${nameOf(first.uid)}` : "";
      if (SCORING.has(first.type)) add("duplicate_goal", `${run.length} ${label(first.type)}s${who} logged within 2 seconds${minute(first.ms)}. If it was one goal, the score is wrong — remove the extra one in review.`, run.map((r) => r.e));
      else add("duplicate_event", `${run.length} ${label(first.type)} taps${who} within 2 seconds${minute(first.ms)} — possibly a double tap.`, run.map((r) => r.e));
    };
    const close = (a, b) => b.t - a.t <= DUPLICATE_WINDOW_MS && (a.e.ts == null || b.e.ts == null || Math.abs(b.e.ts - a.e.ts) <= DUPLICATE_WINDOW_MS);
    for (let i = 1; i < list.length; i++) {
      if (close(run[run.length - 1], list[i])) run.push(list[i]);
      else { flush(); run = [list[i]]; }
    }
    flush();
  }

  // ── Clock order ──
  const endMs = meta.endMs || 0;
  const late = (e) => meta.endKnown && e.ms != null && e.ms > endMs + AFTER_WHISTLE_TOLERANCE_MS;
  for (const e of events) {
    if (e.ms == null) { add("missing_clock", `A ${label(e.type)} has no clock time, so it can't be placed in the game.`, [e]); continue; }
    if (e.ms < 0) add("negative_clock", `A ${label(e.type)} has a clock time before kick-off.`, [e]);
    else if (late(e)) {
      if (SCORING.has(e.type)) add("goal_after_whistle", `A ${label(e.type)}${minute(e.ms)} was logged after the final whistle (${Math.floor(endMs / MIN)}′). It still counts in the score — check it.`, [e]);
      else add("after_final_whistle", `A ${label(e.type)}${minute(e.ms)} was logged after the final whistle (${Math.floor(endMs / MIN)}′).`, [e]);
    }
  }

  // ── Missing / impossible fields ──
  for (const e of events) {
    if (PLAYER_TYPES.has(e.type) && blank(e.uid) && !(e.type === "goal" && e.how === "own")) {
      add("missing_player", `A ${label(e.type)}${minute(e.ms)} has no player, so it counts for the team only.`, [e]);
    }
    if (e.type === "pass") {
      if (blank(e.toUid)) add("pass_without_receiver", `A pass${minute(e.ms)} has no receiver.`, [e]);
      else if (!blank(e.uid) && e.uid === e.toUid) add("self_pass", `A pass${minute(e.ms)} goes from ${nameOf(e.uid)} to ${nameOf(e.uid)}.`, [e]);
    }
    const hasX = !blank(e.x); const hasY = !blank(e.y);
    if ((hasX || hasY) && !e.spot) add("invalid_spot", `The spot on the ${label(e.type)}${minute(e.ms)} is off the field map, so it is left off shot maps.`, [e]);
  }

  // ── Line-up: bad subs, more than 11, players tapped while off the field ──
  const lu = lineup || reconstructLineup(norm);
  const evById = new Map(events.filter((e) => e.id).map((e) => [e.id, e]));
  const LINEUP_MSG = {
    sub_out_not_on_field: (x) => `A sub${minute(x.ms)} takes off ${nameOf(x.uid)}, who wasn't on the field. The sub was ignored for minutes.`,
    sub_for_sent_off: (x) => `A sub${minute(x.ms)} replaces ${nameOf(x.uid)} after a red card. A sent-off player can't be replaced; the sub was ignored.`,
    sub_in_already_on: (x) => `A sub${minute(x.ms)} brings on ${nameOf(x.uid)}, who was already on the field. The sub was ignored.`,
    sent_off_reentry: (x) => `${nameOf(x.uid)} was sent off but comes back on${minute(x.ms)}. The sub was ignored.`,
    more_than_11: (x) => `Bringing on ${nameOf(x.uid)}${minute(x.ms)} would make 12 on the field. The sub was ignored.`,
    too_many_starters: (x) => `${x.count} starters are listed; only 11 can start.`,
    duplicate_starter: (x) => `${nameOf(x.uid)} is listed twice in the starting line-up.`,
    player_time_exceeds_11: () => "Player minutes add up to more than 11 players for the whole game. Check the subs.",
  };
  for (const x of lu.issues || []) {
    const msg = LINEUP_MSG[x.code];
    if (!msg) continue; // negative_clock is reported above
    add(x.code, msg(x), (x.eventIds || []).map((id) => evById.get(id)), { ms: x.ms ?? null });
  }
  if ((lu.starters || []).length) {
    const onField = (uid, ms) => (lu.spells?.[uid] || []).some((s) => ms >= s.from && ms <= s.to);
    for (const e of events) {
      if (OFF_FIELD_OK.has(e.type) || e.ms == null || e.ms < 0 || late(e)) continue;
      for (const uid of [e.uid, e.type === "pass" ? e.toUid : null]) {
        if (blank(uid) || onField(uid, e.ms)) continue;
        add("off_field_event", `${nameOf(uid)} is credited with a ${label(e.type)}${minute(e.ms)} but wasn't on the field then (check the subs or the player).`, [e]);
      }
    }
  }

  // ── Assists and saves ──
  const links = assistLinks(events);
  for (const e of events) {
    if (e.type === "assist" && !links.linked.has(e)) add("assist_without_goal", `An assist${e.uid ? ` by ${nameOf(e.uid)}` : ""}${minute(e.ms)} isn't next to one of our goals, so it isn't counted.`, [e]);
  }
  const paired = pairedOppSaves(events);
  for (const e of events) {
    if (e.type === "opp_save" && !paired.has(e)) add("opp_save_without_shot", `Their keeper made a save${minute(e.ms)} with no shot logged by us; it counts as our shot on target with the shooter unknown.`, [e]);
  }

  // ── Possession ──
  const pos = game.possession;
  if (pos && (pos.usMs != null || pos.themMs != null)) {
    const us = pos.usMs == null ? 0 : Number(pos.usMs); const them = pos.themMs == null ? 0 : Number(pos.themMs);
    // Negative or non-numeric time would put possession % outside 0..100.
    if (![us, them].every((v) => Number.isFinite(v) && v >= 0)) {
      add("possession_invalid", "Possession time is negative or not a number, so possession % can't be shown for this game.");
    } else if (meta.endKnown && endMs > 0 && us + them > endMs + POSSESSION_TOLERANCE_MS) {
      const total = Math.round((us + them) / MIN);
      add("possession_exceeds_clock", `Possession was counted for ${total} minutes but the game clock shows ${Math.round(endMs / MIN)}. The ball owner may have been left running.`);
    }
  }

  const counts = { error: 0, warning: 0, info: 0, total: issues.length, byCode: {} };
  for (const i of issues) { counts[i.severity] += 1; counts.byCode[i.code] = (counts.byCode[i.code] || 0) + 1; }
  return { issues, counts };
}
