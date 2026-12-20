// ─── Live game stats: pure helpers ─────────────────────────────────────────
// A game is a `games/{id}` doc (opponent, date, starters, clock, possession);
// every tap is a `gameEvents/{id}` doc { gameId, teamId, type, uid, x, y, ms }.
// Score, possession %, minutes and every stat are DERIVED from those, so
// undo (= delete the event) always fixes everything.

import { slotTimeline } from "./formations.js";
import { ATTEMPT_TYPES, isAttempt, isOnTarget } from "./intelligence/definitions.js";

// Player actions, in the order the buttons appear.
export const PLAYER_ACTIONS = [
  { id: "goal", label: "Goal", short: "G", needsSpot: true, tone: "goal", group: "Attacking" },
  { id: "shot_on", label: "Shot on target", short: "SOT", needsSpot: true, tone: "good", group: "Attacking" },
  { id: "shot_off", label: "Shot off target", short: "Off", needsSpot: true, tone: "plain", group: "Attacking" },
  { id: "shot_blocked", label: "Shot blocked", short: "Blk", needsSpot: true, tone: "plain", group: "Attacking" },
  { id: "big_chance", label: "Big chance created", short: "BC", tone: "good", group: "Attacking" },
  { id: "big_chance_missed", label: "Big chance missed", short: "BCM", tone: "bad", group: "Attacking" },
  { id: "assist", label: "Assist", short: "A", tone: "good", group: "Attacking" },
  { id: "key_pass", label: "Key pass", short: "KP", tone: "good", group: "Attacking" },
  { id: "cross", label: "Cross", short: "Cr", tone: "good", group: "Attacking" },
  { id: "foul_won", label: "Foul won", short: "FW", tone: "good", group: "Attacking" },
  { id: "offside", label: "Offside", short: "Offs", tone: "bad", group: "Attacking" },
  { id: "won", label: "Won the ball", short: "Won", tone: "good", group: "Defending" },
  { id: "tackle", label: "Tackle", short: "Tkl", tone: "good", group: "Defending" },
  { id: "interception", label: "Interception", short: "Int", tone: "good", group: "Defending" },
  { id: "clearance", label: "Clearance", short: "Clr", tone: "good", group: "Defending" },
  { id: "duel_won", label: "Duel won", short: "Duel", tone: "good", group: "Defending" },
  { id: "aerial_won", label: "Aerial duel won", short: "Aer", tone: "good", group: "Defending" },
  { id: "lost", label: "Lost the ball", short: "Lost", tone: "bad", group: "Defending" },
  { id: "save", label: "Save", short: "Sv", tone: "good", group: "Defending" },
  { id: "foul", label: "Foul", short: "F", tone: "bad", group: "Discipline" },
  { id: "yellow", label: "Yellow card", short: "YC", tone: "yellow", group: "Discipline" },
  { id: "red", label: "Red card", short: "RC", tone: "red", group: "Discipline" },
];
// Team-level buttons (no player).
export const TEAM_ACTIONS = [
  { id: "opp_goal", label: "Opponent goal" },
  { id: "opp_shot", label: "Opponent shot" },
  { id: "corner", label: "Our corner" },
  { id: "opp_corner", label: "Their corner" },
  { id: "opp_foul", label: "Their foul" },
  { id: "opp_yellow", label: "Their yellow card" },
  { id: "opp_red", label: "Their red card" },
  // Their other stats, tapped as a team (no player). No opponent possession
  // taps: possession stays the one ball-owner toggle.
  { id: "opp_big_chance", label: "Their big chance" },
  { id: "opp_pass", label: "Their pass" },
  { id: "opp_key_pass", label: "Their key pass" },
  { id: "opp_save", label: "Their keeper save" },
  { id: "opp_won", label: "They won the ball" },
  { id: "opp_lost", label: "They lost the ball" },
  { id: "opp_cross", label: "Their cross" },
  { id: "opp_offside", label: "Their offside" },
];
export const ACTION_LABEL = Object.fromEntries([...PLAYER_ACTIONS, ...TEAM_ACTIONS, { id: "sub", label: "Substitution" }, { id: "pass", label: "Pass" }, { id: "move", label: "Position change" }, { id: "shape", label: "Positions fixed" }].map((a) => [a.id, a.label]));

// How a goal came about (on goal / opp_goal events as `how`). "own" = own
// goal: a `goal` with no player is one the opponent put in their own net; an
// `opp_goal` with how "own" is one we put in ours.
export const GOAL_HOW = [["open", "Open play"], ["corner", "Corner"], ["fk", "Free kick"], ["pen", "Penalty"]];
export const HOW_LABEL = { ...Object.fromEntries(GOAL_HOW), own: "Own goal" };
export const isOwnGoal = (e) => e?.how === "own";
// Periods: 1st half, 2nd half, then overtime 1 and 2 (clock.half 3 and 4).
export const periodName = (half) => ({ 1: "1st half", 2: "2nd half", 3: "Overtime 1", 4: "Overtime 2" })[half] || "1st half";
// Penalty shootout tally from game.shootout.kicks [{ s: "us"|"them", ok }].
export function shootoutScore(game) {
  const kicks = game?.shootout?.kicks;
  if (!Array.isArray(kicks) || !kicks.length) return null;
  return { us: kicks.filter((k) => k.s === "us" && k.ok).length, them: kicks.filter((k) => k.s === "them" && k.ok).length, kicks: kicks.length };
}
// W / L / D for a game. Level after overtime with a shootout played: the
// shootout decides it (the score itself stays level, e.g. 1–1, PK 4–3).
export function gameResult(s, game) {
  if (s.us !== s.them) return s.us > s.them ? "W" : "L";
  const p = shootoutScore(game);
  return p && p.us !== p.them ? (p.us > p.them ? "W" : "L") : "D";
}
export const pensText = (game) => { const p = shootoutScore(game); return p ? `PK ${p.us}–${p.them}` : ""; };
// Opponent shots that have a spot, in the shot-map shape (goal / on / off).
export const oppShotMarks = (events) => events
  .filter((e) => ["opp_goal", "save", "opp_shot"].includes(e.type) && !isOwnGoal(e) && e.x != null && e.y != null)
  .map((e) => ({ id: e.id, x: e.x, y: e.y, ms: e.ms, uid: e.type === "save" ? e.uid : null, type: e.type === "opp_goal" ? "goal" : e.type === "save" ? "shot_on" : "shot_off" }));
// How goals were scored, for and against: { for: { open, corner, fk, pen, own, unknown }, against: {…} }.
export function goalHow(events) {
  const blank = () => ({ open: 0, corner: 0, fk: 0, pen: 0, own: 0, unknown: 0, total: 0 });
  const out = { for: blank(), against: blank() };
  for (const e of events) {
    if (e.type !== "goal" && e.type !== "opp_goal") continue;
    const b = e.type === "goal" ? out.for : out.against;
    b[e.how in b ? e.how : "unknown"] += 1; b.total += 1;
  }
  return out;
}

// Our attempts (goal, saved, off target, blocked) come from the shared
// definitions, so a "shot" means the same thing on every screen. isShot is
// by type only (shot maps); isAttempt also leaves out own goals.
const SHOT_TYPES = new Set(ATTEMPT_TYPES);
// Events that record who is on the field / where — not plays. Sequence
// stats (what came before a shot, the last pass…) must skip them.
export const NON_PLAY = new Set(["sub", "move", "shape"]);
export const isShot = (type) => SHOT_TYPES.has(type);

// Longest a game can run (80 min + overtime + stoppage). A clock left
// running (stat keeper left without "End game") stops counting here, so
// minutes and possession don't keep growing for days.
export const MAX_GAME_MS = 120 * 60000;
// Match clock in ms. clock = { running, startedAt (ms epoch), elapsedMs, half }.
export function clockMs(clock, now = Date.now()) {
  if (!clock) return 0;
  const base = Number(clock.elapsedMs) || 0;
  if (!(clock.running && clock.startedAt)) return base;
  return Math.min(base + Math.max(0, now - clock.startedAt), Math.max(base, MAX_GAME_MS));
}
// A game nobody ended: still "live" on a later day, or its clock has run
// past the longest possible game. today = "YYYY-MM-DD" (team time zone).
export function isAbandoned(game, today = "", now = Date.now()) {
  if (!game || game.status === "final") return false;
  if (game.date && today && game.date < today) return true;
  const c = game.clock;
  return Boolean(c?.running && c.startedAt && (Number(c.elapsedMs) || 0) + (now - c.startedAt) > MAX_GAME_MS);
}
export const fmtClock = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const minuteOf = (ms) => Math.floor(Math.max(0, ms) / 60000) + 1;

// Possession = { holder: "us" | "them" | null, since (ms epoch), usMs, themMs }.
export function possessionTotals(pos, now = Date.now()) {
  let us = Number(pos?.usMs) || 0;
  let them = Number(pos?.themMs) || 0;
  if (pos?.holder && pos.since != null) {
    const d = Math.min(Math.max(0, now - pos.since), MAX_GAME_MS);
    if (pos.holder === "us") us += d; else them += d;
  }
  const total = us + them;
  return { usMs: us, themMs: them, usPct: total ? Math.round((us / total) * 100) : null };
}
// Possession after switching to `holder` (null = stop counting). Also keeps
// a per-half split in byHalf (pos.half = the half being played), saved
// automatically for the analytics.
export function switchPossession(pos, holder, now = Date.now()) {
  const t = possessionTotals(pos, now);
  const half = pos?.half || 1;
  const byHalf = { ...(pos?.byHalf || {}) };
  if (pos?.holder && pos.since != null) {
    const k = String(half);
    const cur = byHalf[k] || { us: 0, them: 0 };
    // Same cap as the totals: a holder left running for days adds at most
    // one full game, so the half split can't drift from the overall number.
    byHalf[k] = { ...cur, [pos.holder]: (cur[pos.holder] || 0) + Math.min(Math.max(0, now - pos.since), MAX_GAME_MS) };
  }
  return { holder: holder || null, since: holder ? now : null, usMs: t.usMs, themMs: t.themMs, byHalf, half };
}

// Clock paused → stop counting but remember who had the ball; clock resumed
// → carry on with them. `carrier` = uid of our player on the ball.
export function pausePossession(pos, now = Date.now()) {
  return { ...switchPossession(pos, null, now), resume: pos?.holder || pos?.resume || null, carrier: pos?.carrier || null };
}
export function resumePossession(pos, now = Date.now()) {
  const holder = pos?.holder || pos?.resume || null;
  return { ...switchPossession({ ...pos, holder: null }, holder, now), resume: null, carrier: pos?.carrier || null };
}

// Who has the ball right now: { side: "us" | "them" | null, uid }.
export function ballOwner(pos) {
  const side = pos?.holder || pos?.resume || null;
  return { side, uid: side === "us" ? pos?.carrier || null : null };
}

// Give the ball to a side (and, for us, a player). While the clock is paused
// the time isn't counted, but who has it is remembered for the restart.
export function takeBall(pos, side, carrier = null, running = true, now = Date.now()) {
  const c = side === "us" ? carrier || null : null;
  if (running) return { ...switchPossession(pos, side, now), resume: null, carrier: c };
  return { ...possessionTotalsOnly(pos), byHalf: pos?.byHalf || {}, half: pos?.half || 1, holder: null, since: null, resume: side || null, carrier: c };
}
const possessionTotalsOnly = (pos) => ({ usMs: Number(pos?.usMs) || 0, themMs: Number(pos?.themMs) || 0 });

// The stats a change of possession creates on its own:
//   them → our player        : "won"  for that player
//   our player → our player  : "pass" from the first to the second
//   our player → them        : "lost" for that player
// Each event remembers where the ball was (prevSide/prevUid) so Undo can put
// it back.
export function possessionEvents(prev, next) {
  const meta = { prevSide: prev?.side || null, prevUid: prev?.uid || null };
  if (next.side === "us" && next.uid) {
    if (prev?.side === "them") return [{ type: "won", uid: next.uid, ...meta }];
    if (prev?.side === "us" && prev.uid && prev.uid !== next.uid) return [{ type: "pass", uid: prev.uid, toUid: next.uid, ...meta }];
  }
  if (next.side === "them" && prev?.side === "us" && prev.uid) return [{ type: "lost", uid: prev.uid, ...meta }];
  return [];
}

// If the most recent tap was a pass to `uid`, who passed it (for the assist
// / key pass that goes with a shot).
export function lastPasserTo(events, uid) {
  const last = [...events].filter((e) => !NON_PLAY.has(e.type)).sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
  return last && last.type === "pass" && last.toUid === uid ? last.uid : null;
}

// The score is every goal / opp_goal event, including one logged after the
// final whistle: results are never changed silently. Suspect goals (after
// the whistle, duplicate taps) are reported by intelligence/dataValidation.
export function score(events) {
  let us = 0;
  let them = 0;
  for (const e of events) {
    if (e.type === "goal") us += 1;
    else if (e.type === "opp_goal") them += 1;
  }
  return { us, them };
}

const emptyLine = () => ({ goal: 0, assist: 0, shots: 0, shot_on: 0, shot_off: 0, shot_blocked: 0, big_chance: 0, big_chance_missed: 0, cross: 0, foul_won: 0, offside: 0, pass: 0, key_pass: 0, won: 0, lost: 0, tackle: 0, interception: 0, clearance: 0, duel_won: 0, aerial_won: 0, save: 0, foul: 0, yellow: 0, red: 0, minutes: 0, games: 0 });

// Everything that takes a player off or puts one on, in clock order: subs,
// plus a red card (sent off: off the field, nobody comes on).
const offOn = (events) => events
  .filter((e) => e.type === "sub" || (e.type === "red" && e.uid))
  .map((e) => (e.type === "red" ? { ms: e.ms, ts: e.ts, outUid: e.uid, inUid: null, sentOff: true } : e))
  .sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));

const NO_PLAYER = new Set([null, undefined, "", "__none__"]);
export const MAX_ON_FIELD = 11;
// Walks the line-up changes and returns each player's on-field spells
// { uid: [[from, to]] } in clock ms. Same rules as intelligence/lineups.js:
//  - a sub of someone who is not on the field is ignored (nobody comes on),
//  - a sent-off player can't be replaced or come back,
//  - someone already on can't come on again,
//  - an extra player (no one going off) can't make it 12,
//  - clock times are clamped to [0, endMs] (endMs > 0 only; 0 = unknown).
// Ignored steps are reported by intelligence/dataValidation, never deleted.
function lineupSpells(starters = [], events = [], endMs = 0) {
  const cap = (ms) => { const m = Math.max(0, Number(ms) || 0); return endMs > 0 ? Math.min(m, endMs) : m; };
  const open = new Map();
  for (const u of starters) if (!NO_PLAYER.has(u) && !open.has(u)) open.set(u, 0);
  const spells = {};
  const sentOff = new Set();
  const order = [...open.keys()]; // on-field list, a sub takes the place of who went off
  const close = (u, ms) => { const from = open.get(u); (spells[u] = spells[u] || []).push([from, Math.max(from, ms)]); open.delete(u); };
  for (const s of offOn(events)) {
    const ms = cap(s.ms);
    if (s.sentOff) { if (open.has(s.outUid)) { close(s.outUid, ms); order.splice(order.indexOf(s.outUid), 1); } sentOff.add(s.outUid); continue; }
    const out = NO_PLAYER.has(s.outUid) ? null : s.outUid;
    const inn = NO_PLAYER.has(s.inUid) ? null : s.inUid;
    if (out && !open.has(out)) continue;
    if (inn && (open.has(inn) || sentOff.has(inn))) continue;
    if (!out && inn && open.size >= MAX_ON_FIELD) continue;
    const at = out ? order.indexOf(out) : -1;
    if (out) close(out, ms);
    if (inn) open.set(inn, ms);
    if (at >= 0) { if (inn) order.splice(at, 1, inn); else order.splice(at, 1); } else if (inn) order.push(inn);
  }
  return { spells, open, sentOff, order };
}

// Minutes each player was on the field: starters from 0, subs move people
// on/off at the event's clock time; open spells end at endMs.
export function minutesPlayed(starters = [], events = [], endMs = 0) {
  const end = Math.max(0, Number(endMs) || 0);
  const { spells, open } = lineupSpells(starters, events, end);
  const total = new Map();
  for (const [u, list] of Object.entries(spells)) total.set(u, list.reduce((n, [a, b]) => n + (b - a), 0));
  for (const [u, since] of open) total.set(u, (total.get(u) || 0) + Math.max(0, end - since));
  const out = {};
  for (const [u, ms] of total) out[u] = Math.round(ms / 60000);
  return out;
}

// Who is on the field right now (starters + valid subs / red cards applied
// in order). Never more than 11; a sent-off player's spot stays empty.
export function onFieldNow(starters = [], events = []) {
  return lineupSpells(starters, events, 0).order;
}

// Assists belong to a goal. The tracker writes the assist right after its
// goal with ts = goal.ts + 1; an assist tapped on its own counts only when
// it is within ASSIST_LINK_MS of match clock of one of our goals (not an
// own goal, not the scorer's own assist). Each goal takes one assist.
// Returns { byGoal: Map(goal → assist), linked: Set(assist) }. Unlinked
// assists are reported by validation, not counted.
export const ASSIST_LINK_MS = 5000;
export function assistLinks(events = []) {
  const goals = events.filter((e) => e.type === "goal" && !isOwnGoal(e));
  const assists = events.filter((e) => e.type === "assist" && e.uid);
  const byGoal = new Map(); const linked = new Set();
  const sameGame = (a, g) => !a.gameId || !g.gameId || a.gameId === g.gameId;
  const link = (g, a) => { byGoal.set(g, a); linked.add(a); };
  for (const a of assists) {
    const g = goals.find((x) => !byGoal.has(x) && sameGame(a, x) && x.ts != null && a.ts === x.ts + 1 && x.uid !== a.uid);
    if (g) link(g, a);
  }
  for (const a of assists) {
    if (linked.has(a) || a.ms == null) continue;
    const near = goals
      .filter((x) => !byGoal.has(x) && sameGame(a, x) && x.ms != null && Math.abs(x.ms - a.ms) <= ASSIST_LINK_MS && x.uid !== a.uid)
      .sort((x, y) => Math.abs(x.ms - a.ms) - Math.abs(y.ms - a.ms));
    if (near[0]) link(near[0], a);
  }
  return { byGoal, linked };
}

// Per-player lines for one game: { [uid]: line }.
export function playerLines(game, events, now = Date.now()) {
  const lines = {};
  const links = assistLinks(events);
  const line = (u) => (lines[u] = lines[u] || emptyLine());
  for (const e of events) {
    if (!e.uid || e.type === "sub" || e.type === "move") continue;
    if (e.type === "assist" && !links.linked.has(e)) continue; // an assist needs its goal (A4)
    const l = line(e.uid);
    if (e.type in l) l[e.type] += 1;
    if (isAttempt(e)) l.shots += 1;
    if (e.type === "goal" && isOnTarget(e)) l.shot_on += 1; // a goal is a shot on target too (not an own goal)
  }
  const mins = minutesPlayed(game?.starters || [], events, clockMs(game?.clock, now));
  for (const [u, m] of Object.entries(mins)) { line(u).minutes = m; line(u).games = 1; }
  return lines;
}

// Team totals for one game.
// Their keeper's saves that were already logged as our "shot on target":
// each save is paired with the latest unpaired shot on target before it in
// the same match-minute window (30 s of clock, or 30 s of real time when the
// clock wasn't running). A shot pairs with one save at most, so two logged
// shots + two saves are two shots, and one logged shot + two saves are two.
const SAVE_PAIR_MS = 30000;
export function pairedOppSaves(events) {
  const near = (a, b) => (a.ms != null && b.ms != null && Math.abs(a.ms - b.ms) <= SAVE_PAIR_MS)
    || (a.ts != null && b.ts != null && Math.abs(a.ts - b.ts) <= SAVE_PAIR_MS);
  const shots = events.filter((x) => x.type === "shot_on").sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const saves = events.filter((x) => x.type === "opp_save").sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const used = new Set();
  const paired = new Set();
  for (const save of saves) {
    const shot = shots.find((x) => !used.has(x) && (x.ts || 0) <= (save.ts || 0) && near(x, save));
    if (shot) { used.add(shot); paired.add(save); }
  }
  return paired;
}

export function teamTotals(game, events, now = Date.now()) {
  // A save IS an opponent shot on target, so opponent shots = their goals +
  // our saves + "Opponent shot" taps (missed / blocked ones).
  const paired = pairedOppSaves(events);
  // unattributedShots: our attempts with no shooter recorded — a goal / shot
  // tapped without a player, or an unpaired "Their keeper save" (= one of
  // our shots on target, shooter unknown). They are in the team totals, so
  // shots = sum of player shots + unattributedShots.
  const t = { unattributedShots: 0, goals: 0, oppGoals: 0, shots: 0, shotsOn: 0, oppShots: 0, oppShotsOn: 0, corners: 0, oppCorners: 0, fouls: 0, yellow: 0, red: 0, oppFouls: 0, oppYellow: 0, oppRed: 0, passes: 0, turnovers: 0, bigChances: 0, bigChancesMissed: 0, oppBigChances: 0, oppPasses: 0, oppKeyPasses: 0, oppSaves: 0, oppWon: 0, oppLost: 0, oppCrosses: 0, oppOffsides: 0 };
  for (const e of events) {
    if (isAttempt(e) && !e.uid) t.unattributedShots += 1;
    if (e.type === "goal") { t.goals += 1; if (!isOwnGoal(e)) { t.shots += 1; t.shotsOn += 1; } }
    else if (e.type === "shot_on") { t.shots += 1; t.shotsOn += 1; }
    else if (e.type === "shot_off" || e.type === "shot_blocked") t.shots += 1;
    else if (e.type === "opp_goal") { t.oppGoals += 1; if (!isOwnGoal(e)) { t.oppShots += 1; t.oppShotsOn += 1; } }
    else if (e.type === "save") { t.oppShots += 1; t.oppShotsOn += 1; }
    else if (e.type === "opp_shot") t.oppShots += 1;
    else if (e.type === "corner") t.corners += 1;
    else if (e.type === "opp_corner") t.oppCorners += 1;
    else if (e.type === "foul") t.fouls += 1;
    else if (e.type === "yellow") t.yellow += 1;
    else if (e.type === "red") t.red += 1;
    else if (e.type === "opp_foul") t.oppFouls += 1;
    else if (e.type === "opp_yellow") t.oppYellow += 1;
    else if (e.type === "opp_red") t.oppRed += 1;
    else if (e.type === "pass") t.passes += 1;
    else if (e.type === "lost") t.turnovers += 1;
    else if (e.type === "big_chance") t.bigChances += 1;
    else if (e.type === "big_chance_missed") t.bigChancesMissed += 1;
    else if (e.type === "opp_big_chance") t.oppBigChances += 1;
    // Their keeper saving our shot is also our shot on target, unless that
    // shot was already logged on its own (Shot on target, then Keeper save):
    // then it's the same shot and isn't counted twice.
    else if (e.type === "opp_save") { t.oppSaves += 1; if (!paired.has(e)) { t.shots += 1; t.shotsOn += 1; t.unattributedShots += 1; } }
    else if (e.type === "opp_pass") t.oppPasses += 1;
    else if (e.type === "opp_key_pass") t.oppKeyPasses += 1;
    else if (e.type === "opp_won") t.oppWon += 1;
    else if (e.type === "opp_lost") t.oppLost += 1;
    else if (e.type === "opp_cross") t.oppCrosses += 1;
    else if (e.type === "opp_offside") t.oppOffsides += 1;
  }
  t.possession = possessionTotals(game?.possession, now).usPct;
  return t;
}

// Season lines across FINISHED games: { [uid]: line } (games = games they
// played in). Live and abandoned games are left out, like the record and the
// export, so a clock left running can't add minutes.
export function seasonLines(games, eventsByGame, now = Date.now()) {
  const out = {};
  for (const g of games) {
    if (g.status !== "final") continue;
    const lines = playerLines(g, eventsByGame[g.id] || [], now);
    for (const [u, l] of Object.entries(lines)) {
      const s = (out[u] = out[u] || emptyLine());
      for (const k of Object.keys(s)) s[k] += l[k] || 0;
    }
  }
  return out;
}

// Record of finished games: { w, d, l }.
export function record(games, eventsByGame) {
  const r = { w: 0, d: 0, l: 0 };
  for (const g of games) {
    if (g.status !== "final") continue;
    const s = score(eventsByGame[g.id] || []);
    r[gameResult(s, g).toLowerCase()] += 1;
  }
  return r;
}

// ─── Player season profile (My Stats) ──────────────────────────────────────
// Everything here is derived from the same game + event docs; nothing new is
// recorded.

// On-field spells [from, to] in clock ms (starters from 0, subs applied).
// Same rules as minutesPlayed (impossible subs ignored, clamped to the game).
export function onFieldSpells(starters = [], events = [], endMs = 0, uid) {
  const end = Math.max(0, Number(endMs) || 0);
  const { spells, open } = lineupSpells(starters, events, end);
  const out = (spells[uid] || []).map(([a, b]) => [a, b]);
  if (open.has(uid)) { const since = open.get(uid); out.push([since, Math.max(since, end)]); }
  return out;
}

// Goals for / against while `uid` was on the field.
export function plusMinus(game, events, uid, now = Date.now()) {
  const spells = onFieldSpells(game?.starters || [], events, clockMs(game?.clock, now), uid);
  const on = (ms) => spells.some(([a, b]) => (a === 0 ? ms >= a : ms > a) && ms <= b);  // a goal at the sub moment belongs to the player going off
  let gf = 0; let ga = 0;
  for (const e of events) {
    if (e.type === "goal" && on(e.ms || 0)) gf += 1;
    else if (e.type === "opp_goal" && on(e.ms || 0)) ga += 1;
  }
  return { gf, ga, diff: gf - ga };
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

// Did `uid` keep goal in this game? With a formation: they held the GK spot
// at some point. Without one: 2+ saves and no attacking / passing stats (a
// field player blocking one on the line isn't the keeper).
function keptGoal(game, events, uid, l = {}) {
  if (Array.isArray(game?.slots) && game.slots.length) {
    const gk = game.slots.filter((s) => s.group === "GK").map((s) => s.id);
    const { bySlot } = slotTimeline(game.slots, events);
    return gk.some((id) => (bySlot[id] || []).some((sp) => sp.uid === uid));
  }
  const field = (l.goal || 0) + (l.assist || 0) + (l.shots || 0) + (l.pass || 0) + (l.key_pass || 0);
  return (l.save || 0) >= 2 && field === 0;
}

// Season profile for one player across games (newest first in `log`).
export function playerProfile(uid, games, eventsByGame, now = Date.now(), { isKeeper = false } = {}) {
  const totals = { games: 0, starts: 0, minutes: 0, goal: 0, assist: 0, shots: 0, shot_on: 0, shot_off: 0, pass: 0, key_pass: 0, won: 0, lost: 0, save: 0, foul: 0, yellow: 0, red: 0, shot_blocked: 0, big_chance: 0, big_chance_missed: 0, cross: 0, foul_won: 0, offside: 0, tackle: 0, interception: 0, clearance: 0, duel_won: 0, aerial_won: 0, gf: 0, ga: 0, received: 0, oppGoalsWhileKeeping: 0 };
  const log = [];
  const shots = [];
  const passTo = {}; const passFrom = {};
  // Finished games only (same rule as seasonLines and the record).
  const sorted = games.filter((g) => g.status === "final").sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const g of sorted) {
    const ev = eventsByGame[g.id] || [];
    const line = playerLines(g, ev, now)[uid];
    const played = line && (line.minutes > 0 || line.games > 0);
    const touched = ev.some((e) => e.uid === uid || e.toUid === uid);
    if (!played && !touched) continue;
    const pm = plusMinus(g, ev, uid, now);
    const sc = score(ev);
    const l = line || {};
    totals.games += 1;
    if ((g.starters || []).includes(uid)) totals.starts += 1;
    for (const k of ["minutes", "goal", "assist", "shots", "shot_on", "shot_off", "shot_blocked", "big_chance", "big_chance_missed", "cross", "foul_won", "offside", "pass", "key_pass", "won", "lost", "tackle", "interception", "clearance", "duel_won", "aerial_won", "save", "foul", "yellow", "red"]) totals[k] += l[k] || 0;
    totals.gf += pm.gf; totals.ga += pm.ga;
    if (isKeeper || keptGoal(g, ev, uid, l)) totals.oppGoalsWhileKeeping += pm.ga; // keeper: goals conceded while they were on the field
    for (const e of ev) {
      if (e.type === "pass" && e.uid === uid && e.toUid) passTo[e.toUid] = (passTo[e.toUid] || 0) + 1;
      if (e.type === "pass" && e.toUid === uid) { totals.received += 1; passFrom[e.uid] = (passFrom[e.uid] || 0) + 1; }
      if (e.uid === uid && (e.type === "goal" || e.type === "shot_on" || e.type === "shot_off") && !isOwnGoal(e) && e.x != null) shots.push(e);
    }
    log.push({ game: g, line: { ...emptyLine(), ...l }, pm, score: sc, started: (g.starters || []).includes(uid) });
  }
  const per80 = (n) => (totals.minutes ? Math.round((n / totals.minutes) * 80 * 10) / 10 : null);
  const top = (m) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([u, n]) => ({ uid: u, n }));
  return {
    totals,
    log,
    shots,
    rates: {
      shotAccuracy: pct(totals.shot_on, totals.shots),       // on target / all shots
      conversion: pct(totals.goal, totals.shots),             // goals / shots
      // Ball retention proxy: passes / (passes + every ball lost). Not true
      // pass completion (a lost ball may be a tackle or a bad touch); kept
      // under its old key for older screens.
      retention: pct(totals.pass, totals.pass + totals.lost),
      passCompletion: pct(totals.pass, totals.pass + totals.lost),
      savePct: pct(totals.save, totals.save + totals.oppGoalsWhileKeeping),
      goalsPer80: per80(totals.goal),
      involvementPer80: per80(totals.goal + totals.assist),
      shotsPer80: per80(totals.shots),
      passesPer80: per80(totals.pass),
      minutesPerGame: totals.games ? Math.round(totals.minutes / totals.games) : null,
      plusMinus: totals.gf - totals.ga,
    },
    passTo: top(passTo),
    passFrom: top(passFrom),
  };
}

// Re-point stats recorded for a not-yet-joined player (stand-in id
// "sheet:<Name>") to their account once they've joined. `alias` maps
// stand-in id → uid. Returns new arrays (keeps a `.loading` flag).
export function applyAliases(games = [], events = [], alias = {}) {
  if (!Object.keys(alias).length) return { games, events };
  const a = (id) => (id && alias[id]) || id;
  const keep = (src, out) => Object.assign(out, src.loading ? { loading: true } : {});
  const g2 = keep(games, games.map((g) => {
    const roster = g.roster ? Object.fromEntries(Object.entries(g.roster).map(([k, v]) => [a(k), v])) : g.roster;
    const slots = Array.isArray(g.slots) ? g.slots.map((sl) => (sl.uid ? { ...sl, uid: a(sl.uid) } : sl)) : g.slots;
    return { ...g, starters: (g.starters || []).map(a), ...(roster ? { roster } : {}), ...(slots ? { slots } : {}) };
  }));
  const e2 = keep(events, events.map((e) => {
    const x = { ...e };
    for (const f of ["uid", "toUid", "outUid", "inUid"]) if (x[f]) x[f] = a(x[f]);
    // Position fixes name players too.
    if (x.assign) x.assign = Object.fromEntries(Object.entries(x.assign).map(([k, v]) => [k, a(v)]));
    return x;
  }));
  return { games: g2, events: e2 };
}

// ─── One tracker at a time ─────────────────────────────────────────────────
// Two phones tracking the same game would both log the same goal (double
// counts) and fight over the clock/possession. The phone that's tracking
// holds game.tracker = { uid, name, at } and refreshes `at` every 30s; a
// hold not refreshed for 90s (phone closed, lost signal) is free again.
export const TRACKER_HEARTBEAT_MS = 30000;
export const TRACKER_STALE_MS = 90000;
export function trackerStatus(tracker, uid, now = Date.now()) {
  if (!tracker?.uid || !tracker.at || now - tracker.at > TRACKER_STALE_MS) return "free";
  return tracker.uid === uid ? "mine" : "other";
}
