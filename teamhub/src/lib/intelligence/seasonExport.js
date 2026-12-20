// ─── Intelligence: complete season export (JSON) ───────────────────────────
// A versioned, round-trippable copy of a team's season: game metadata, the
// roster snapshot, starters, formation and slots, the clock, possession, the
// shootout and every raw event in clock order, plus derived (score, periods,
// lineup) and quality blocks that are there for reading and are ignored on
// import. Pure, no Firebase: the caller loads the docs and saves the file.
//
// Privacy: no operator identity (who tapped, who created the game, who holds
// the tracker), no server timestamps, no share links. Players appear by
// their stable id with name and (when given) number / position only.
//
// Missing values stay missing: nothing is defaulted, so an old game without
// `half`, `x/y` or `how` comes back exactly as it went out.
import { ENGINE_VERSION, SCHEMA_VERSION } from "./definitions";
import { normalizeGame, compareEvents, periodOf } from "./eventNormalization";
import { reconstructLineup } from "./lineups";
import { score, shootoutScore, gameResult, periodName } from "../gameStats";

export const SEASON_FORMAT = "brophy-season";
export const GAME_FORMAT = "brophy-game";
export const EXPORT_VERSION = 1;

// Game doc fields that go out. Everything else (tracker lock, createdBy,
// createdByName, createdAt, shareId, reportSentAt, AI analysis text…) stays
// in the app.
export const GAME_FIELDS = ["id", "date", "opponent", "homeAway", "status", "formation", "slots", "roster", "starters", "clock", "possession", "shootout"];
// Event fields that never go out: operator identity and server bookkeeping.
// gameId / teamId are implied by where the event sits and restored on import.
export const EVENT_DROP = new Set(["by", "byName", "createdAt", "createdBy", "createdByName", "updatedAt", "updatedBy", "updatedByName", "editedBy", "editedByName", "gameId", "teamId"]);
const REVIEW_DROP = new Set(["by", "byName", "createdAt", "createdBy", "createdByName", "updatedAt", "updatedBy", "updatedByName", "reviewedBy", "reviewedByName", "gameId", "teamId"]);

// JSON-safe deep copy: Firestore Timestamps and Dates become ISO strings,
// undefined and functions are left out (JSON would drop them anyway).
export function plain(v) {
  if (v === null || typeof v !== "object") return typeof v === "function" ? undefined : v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v.toDate === "function") { try { return v.toDate().toISOString(); } catch { return undefined; } }
  if (Array.isArray(v)) return v.map((x) => { const p = plain(x); return p === undefined ? null : p; });
  const out = {};
  for (const [k, x] of Object.entries(v)) { const p = plain(x); if (p !== undefined) out[k] = p; }
  return out;
}
const without = (o, drop) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !drop.has(k)));
const only = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

export const exportEvent = (e) => plain(without(e, EVENT_DROP));
export function exportReview(r) {
  if (!r) return null;
  const out = plain(without(r, REVIEW_DROP));
  if (Array.isArray(out.added)) out.added = r.added.map(exportEvent);
  return out;
}

// The events that belong to a game (as normalizeGame keeps them), clock order.
const ownEvents = (game, raw = []) => raw.filter((e) => !e.gameId || !game?.id || e.gameId === game.id).sort(compareEvents);

export const countByType = (events) => {
  const m = {};
  for (const e of events) { const t = e?.type ?? "(none)"; m[t] = (m[t] || 0) + 1; }
  return m;
};
const sameCounts = (a, b) => {
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};

// One game, export shape. `validate(norm)` (optional) adds the validator's
// summary to quality; a throwing validator is reported, not fatal.
export function buildGameEntry(game, rawEvents = [], review = null, { validate } = {}) {
  const events = ownEvents(game, rawEvents);
  const norm = normalizeGame(game, events, review);
  const lu = reconstructLineup(norm);
  const s = score(norm.events);
  const pens = shootoutScore(game);
  const periods = {};
  for (const e of norm.events) {
    const p = periodOf(e);
    const x = (periods[p] = periods[p] || { period: p, name: periodName(p), events: 0, firstMs: null, lastMs: null });
    x.events += 1;
    if (e.ms != null) { x.firstMs = x.firstMs == null ? e.ms : Math.min(x.firstMs, e.ms); x.lastMs = x.lastMs == null ? e.ms : Math.max(x.lastMs, e.ms); }
  }
  let validation;
  if (typeof validate === "function") {
    try { validation = plain(validate(norm)); } catch (err) { validation = { error: String(err?.message || err) }; }
  }
  const entry = {
    ...plain(only(game, GAME_FIELDS)),
    events: events.map(exportEvent),
    review: exportReview(review),
    derived: {
      score: { us: s.us, them: s.them, ...(pens ? { pens: { us: pens.us, them: pens.them, kicks: pens.kicks } } : {}), result: game?.status === "final" ? gameResult(s, game) : null },
      periods: Object.values(periods).sort((a, b) => a.period - b.period),
      lineup: { starters: lu.starters, spells: lu.spells, minutesMs: lu.minutesMs, positions: lu.positions, sentOff: lu.sentOff },
    },
    quality: {
      clockPrecision: norm.meta.clockPrecision,
      endMs: norm.meta.endMs,
      endKnown: norm.meta.endKnown,
      extendedTracking: norm.meta.extendedTracking,
      coverage: norm.meta.coverage,
      reviewed: norm.meta.reviewed,
      excludedByReview: norm.excluded.map((e) => ({ id: e.id ?? null, type: e.type, reason: e.excludedReason })),
      lineupIssues: plain(lu.issues),
      ...(validation !== undefined ? { validation } : {}),
    },
  };
  return entry;
}

// Players: stable ids, name, and number / position when the caller has them.
// Former players (only in a game's roster snapshot) are included too.
function exportPlayers(games, eventsByGame, playerById = {}) {
  const ids = new Set(Object.keys(playerById || {}));
  for (const g of games) {
    for (const u of Object.keys(g.roster || {})) ids.add(u);
    for (const u of g.starters || []) if (u) ids.add(u);
    for (const e of eventsByGame[g.id] || []) for (const k of ["uid", "toUid", "inUid", "outUid"]) if (e[k] && e[k] !== "__none__") ids.add(e[k]);
  }
  const snap = (u) => games.map((g) => g.roster?.[u]?.name).find(Boolean);
  return [...ids].sort().map((id) => {
    const p = playerById?.[id] || {};
    const out = { id, name: p.name || snap(id) || null };
    const number = p.number ?? p.jersey;
    if (number != null && number !== "") out.number = number;
    if (p.position) out.position = p.position;
    return out;
  });
}

const summaryOf = (gamesOut) => {
  const all = gamesOut.flatMap((g) => g.events);
  return { games: gamesOut.length, events: all.length, byType: countByType(all), perGame: Object.fromEntries(gamesOut.map((g) => [g.id, g.events.length])) };
};

export class ExportCountError extends Error {
  constructor(msg, detail) { super(msg); this.name = "ExportCountError"; this.detail = detail; }
}
// Checks the exported counts against the source and throws on any mismatch.
function checkCounts(source, exported) {
  if (source.games !== exported.games || source.events !== exported.events || !sameCounts(source.byType, exported.byType) || !sameCounts(source.perGame, exported.perGame)) {
    throw new ExportCountError(`Export counts don't match the source (games ${exported.games}/${source.games}, events ${exported.events}/${source.events}).`, { source, exported });
  }
}

// The whole season. games: game docs; eventsByGame: { [gameId]: raw events };
// reviews: { [gameId]: review overlay } (coach-only, optional).
export function buildSeasonExport({ team = {}, season = null, games = [], eventsByGame = {}, reviews = {}, playerById = {}, exportedAt, validate } = {}) {
  const sorted = [...games].sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id).localeCompare(String(b.id)));
  const out = sorted.map((g) => buildGameEntry(g, eventsByGame[g.id] || [], reviews?.[g.id] || null, { validate }));
  const source = summaryOf(sorted.map((g) => ({ id: g.id, events: ownEvents(g, eventsByGame[g.id] || []) })));
  const summary = summaryOf(out);
  checkCounts(source, summary);
  return {
    format: SEASON_FORMAT,
    version: EXPORT_VERSION,
    engineVersion: ENGINE_VERSION,
    eventSchema: SCHEMA_VERSION,
    exportedAt: exportedAt || new Date().toISOString(),
    season: season ?? null,
    team: { id: team.id ?? null, name: team.name ?? null },
    notes: [
      "Passes are inferred from consecutive possession taps (always 'completed'); a 'lost' ball has no cause unless reviewed.",
      "Missing fields were not recorded and are left out, never filled with defaults.",
      "'derived' and 'quality' are recomputed by the app; import uses the raw game fields, events and review only.",
    ],
    players: exportPlayers(sorted, eventsByGame, playerById),
    summary,
    games: out,
  };
}

// One game in the same shape (format "brophy-game").
export function buildGameExport({ team = {}, game, events = [], review = null, playerById = {}, exportedAt, validate } = {}) {
  const s = buildSeasonExport({ team, games: [game], eventsByGame: { [game.id]: events }, reviews: review ? { [game.id]: review } : {}, playerById, exportedAt, validate });
  const { games: [entry], season: _season, ...rest } = s; // eslint-disable-line no-unused-vars
  return { ...rest, format: GAME_FORMAT, game: entry };
}

// ── Import ─────────────────────────────────────────────────────────────────
// Back to { games, eventsByGame, reviews, players } — the same inputs the
// analytics take. Counts are re-checked against the file's summary.
function restoreGame(entry, teamId) {
  const game = only(entry, GAME_FIELDS);
  if (teamId != null) game.teamId = teamId;
  const events = (entry.events || []).map((e) => ({ ...e, gameId: entry.id, ...(teamId != null ? { teamId } : {}) }));
  return { game, events, review: entry.review || null };
}

export function parseSeasonExport(input) {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  if (!data || (data.format !== SEASON_FORMAT && data.format !== GAME_FORMAT)) throw new Error("Not a Brophy season or game export.");
  if (!(data.version >= 1 && data.version <= EXPORT_VERSION)) throw new Error(`Export version ${data.version} is newer than this app understands (${EXPORT_VERSION}).`);
  const entries = data.format === GAME_FORMAT ? [data.game] : data.games || [];
  const teamId = data.team?.id ?? null;
  const games = []; const eventsByGame = {}; const reviews = {};
  for (const entry of entries) {
    const r = restoreGame(entry, teamId);
    games.push(r.game);
    eventsByGame[r.game.id] = r.events;
    if (r.review) reviews[r.game.id] = r.review;
  }
  if (data.summary) checkCounts(data.summary, summaryOf(entries.map((g) => ({ id: g.id, events: g.events || [] }))));
  return { games, eventsByGame, reviews, players: data.players || [], team: data.team || null, season: data.season ?? null, exportedAt: data.exportedAt || null };
}

// What the "Export entire season" button calls: the file name and text.
export function seasonExportFile(args) {
  const data = buildSeasonExport(args);
  const safe = (s) => String(s || "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
  const filename = `${safe(args?.team?.name) || "team"}-${safe(args?.season) || "season"}-export.json`;
  return { filename, json: JSON.stringify(data, null, 2), summary: data.summary, type: "application/json" };
}
