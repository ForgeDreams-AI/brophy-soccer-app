// ─── Intelligence: player metrics (first slice of spec §4 / §8) ────────────
// Per-player totals, per-game and per-80 rates over a set of games, pooled:
//   per80   = total × 80 ÷ minutes  (minutes summed over the same games)
//   perGame = total ÷ appearances
//   pct     = Σ numerator ÷ Σ denominator  (never scaled per 80; null on 0)
// Extended stats (tackles, interceptions, big chances…) only exist from
// 2026-12-15: their totals, games and minutes come from trackable games only,
// and are "not tracked" (null) when no such game exists.
// Pure, no Firebase. Inputs: normalised games + reconstructed line-ups.
import { assistLinks } from "../gameStats";
import { STANDARD_MINUTES, isAttempt, attemptOutcome, isOnTarget, isOppAttempt, isOwnGoal, pctOf } from "./definitions";
import { byDateDesc, sampleLabelMs } from "./confidence";

export const PLAYER_METRICS_VERSION = 1;
const MIN = 60000;

// Count stats: key → { label, test(e, uid) → bool, ext: only trackable from 2026-12-15 }
export const PLAYER_COUNTS = {
  goals: { label: "Goals", test: (e, u) => e.type === "goal" && e.uid === u && !isOwnGoal(e) },
  assists: { label: "Assists (linked to a goal)", test: null },
  shots: { label: "Shots", test: (e, u) => isAttempt(e) && e.uid === u },
  shotsOnTarget: { label: "Shots on target", test: (e, u) => isOnTarget(e) && e.uid === u },
  shotsSaved: { label: "Shots saved", test: (e, u) => isAttempt(e) && e.uid === u && attemptOutcome(e) === "saved" },
  shotsOff: { label: "Shots off target", test: (e, u) => isAttempt(e) && e.uid === u && attemptOutcome(e) === "off" },
  shotsBlocked: { label: "Shots blocked", test: (e, u) => isAttempt(e) && e.uid === u && attemptOutcome(e) === "blocked" },
  keyPasses: { label: "Key passes", test: (e, u) => e.type === "key_pass" && e.uid === u },
  passes: { label: "Passes completed (sent)", test: (e, u) => e.type === "pass" && e.uid === u && e.toUid !== u },
  received: { label: "Passes received", test: (e, u) => e.type === "pass" && e.toUid === u && e.uid !== u },
  recoveries: { label: "Recoveries", test: (e, u) => e.type === "won" && e.uid === u },
  losses: { label: "Losses", test: (e, u) => e.type === "lost" && e.uid === u },
  foulsCommitted: { label: "Fouls committed", test: (e, u) => e.type === "foul" && e.uid === u },
  yellow: { label: "Yellow cards", test: (e, u) => e.type === "yellow" && e.uid === u },
  red: { label: "Red cards", test: (e, u) => e.type === "red" && e.uid === u },
  saves: { label: "Saves", test: (e, u) => e.type === "save" && e.uid === u },
  bigChancesCreated: { label: "Big chances created", ext: true, test: (e, u) => e.type === "big_chance" && e.uid === u },
  bigChancesMissed: { label: "Big chances missed", ext: true, test: (e, u) => e.type === "big_chance_missed" && e.uid === u },
  tackles: { label: "Tackles", ext: true, test: (e, u) => e.type === "tackle" && e.uid === u },
  interceptions: { label: "Interceptions", ext: true, test: (e, u) => e.type === "interception" && e.uid === u },
  clearances: { label: "Clearances", ext: true, test: (e, u) => e.type === "clearance" && e.uid === u },
  duelsWon: { label: "Duels won", ext: true, test: (e, u) => e.type === "duel_won" && e.uid === u },
  aerialsWon: { label: "Aerial duels won", ext: true, test: (e, u) => e.type === "aerial_won" && e.uid === u },
  foulsWon: { label: "Fouls won", ext: true, test: (e, u) => e.type === "foul_won" && e.uid === u },
  crosses: { label: "Crosses", ext: true, test: (e, u) => e.type === "cross" && e.uid === u },
  // On-field team numbers (both ways) while the player was on.
  onGoalsFor: { label: "Team goals while on", test: null },
  onGoalsAgainst: { label: "Goals conceded while on", test: null },
  onShotsFor: { label: "Team shots while on", test: null },
  onShotsAgainst: { label: "Shots conceded while on", test: null },
};
// Pooled percentages: [numerator key, denominator key(s)].
export const PLAYER_PCTS = {
  shotAccuracy: { label: "Shot accuracy", num: "shotsOnTarget", den: ["shots"] },
  conversion: { label: "Conversion", num: "goals", den: ["shots"] },
  retention: { label: "Ball retention (proxy)", num: "passes", den: ["passes", "losses"], note: "Every lost ball counts against it, not only failed passes" },
};

// Assists that belong to a goal — the app's own rule (gameStats.assistLinks):
// paired with our goal by ts + 1, or within 5 s of match clock; never the
// scorer, never an own goal, one assist per goal. Anything else is unlinked.
export function linkedAssists(events) {
  const { byGoal } = assistLinks(events);
  const linkedSet = new Set(byGoal.values());
  const linked = []; const unlinked = [];
  for (const e of events) if (e.type === "assist") (linkedSet.has(e) ? linked : unlinked).push(e);
  return { linked, unlinked };
}

// One player's line for one game, or null when they didn't play (no
// minutes and no events).
export function playerGameLine(norm, lineup, uid) {
  const ev = norm.events;
  const minutesMs = lineup?.minutesMs?.[uid] || 0;
  const mine = ev.filter((e) => e.uid === uid || e.toUid === uid);
  if (!minutesMs && !mine.length) return null;
  const ext = Boolean(norm.meta?.extendedTracking);
  const counts = {}; const eventIds = {};
  for (const [k, def] of Object.entries(PLAYER_COUNTS)) {
    if (!def.test) continue;
    if (def.ext && !ext) { counts[k] = null; eventIds[k] = []; continue; }
    const hit = mine.filter((e) => def.test(e, uid));
    counts[k] = hit.length; eventIds[k] = hit.map((e) => e.id).filter(Boolean);
  }
  const { linked } = linkedAssists(ev);
  const a = linked.filter((e) => e.uid === uid);
  counts.assists = a.length; eventIds.assists = a.map((e) => e.id);
  // On-field numbers: only events with a clock time can be placed.
  const onAt = (e) => e.ms != null && lineup?.onAt?.(uid, e.ms);
  const on = {
    onGoalsFor: ev.filter((e) => e.type === "goal" && onAt(e)),
    onGoalsAgainst: ev.filter((e) => e.type === "opp_goal" && onAt(e)),
    onShotsFor: ev.filter((e) => isAttempt(e) && onAt(e)),
    onShotsAgainst: ev.filter((e) => isOppAttempt(e) && onAt(e)),
  };
  for (const [k, list] of Object.entries(on)) { counts[k] = list.length; eventIds[k] = list.map((e) => e.id).filter(Boolean); }
  const positionsMs = {};
  for (const p of lineup?.positions?.[uid] || []) {
    const key = p.label || p.group || p.slotId || "?";
    positionsMs[key] = (positionsMs[key] || 0) + (p.to - p.from);
  }
  return {
    gameId: norm.game?.id || null,
    date: norm.game?.date || "",
    opponent: norm.game?.opponent || "",
    started: (lineup?.starters || []).includes(uid),
    appeared: minutesMs > 0,
    minutesMs,
    extendedTracking: ext,
    positionsMs,
    counts,
    eventIds,
    plusMinus: counts.onGoalsFor - counts.onGoalsAgainst,
  };
}

// Pool a list of game lines into totals and rates.
export function poolLines(lines, { standardMinutes = STANDARD_MINUTES } = {}) {
  const played = lines.filter(Boolean);
  const appearances = played.filter((l) => l.appeared);
  const minutesMs = played.reduce((n, l) => n + l.minutesMs, 0);
  const extLines = played.filter((l) => l.extendedTracking);
  const stats = {};
  for (const [k, def] of Object.entries(PLAYER_COUNTS)) {
    const pool = def.ext ? extLines : played;
    const apps = pool.filter((l) => l.appeared).length;
    const mins = pool.reduce((n, l) => n + l.minutesMs, 0);
    if (def.ext && !pool.length) { stats[k] = { label: def.label, total: null, per80: null, perGame: null, games: 0, minutesMs: 0, available: false, note: "Not tracked before 2026-12-15", eventIds: [] }; continue; }
    const total = pool.reduce((n, l) => n + (l.counts[k] || 0), 0);
    stats[k] = {
      label: def.label,
      total,
      per80: mins > 0 ? (total * standardMinutes * MIN) / mins : null,
      perGame: apps > 0 ? total / apps : null,
      games: apps,
      minutesMs: mins,
      available: true,
      eventIds: pool.flatMap((l) => l.eventIds[k] || []),
    };
  }
  const pcts = {};
  for (const [k, def] of Object.entries(PLAYER_PCTS)) {
    const num = stats[def.num].total || 0;
    const den = def.den.reduce((n, d) => n + (stats[d].total || 0), 0);
    pcts[k] = { label: def.label, value: pctOf(num, den), num, den, unit: "pct", available: den > 0, ...(def.note ? { note: def.note } : {}) };
  }
  const positionsMs = {};
  for (const l of played) for (const [p, ms] of Object.entries(l.positionsMs)) positionsMs[p] = (positionsMs[p] || 0) + ms;
  return {
    games: appearances.length,
    starts: played.filter((l) => l.started).length,
    subAppearances: appearances.filter((l) => !l.started).length,
    minutesMs,
    positionsMs,
    plusMinus: stats.onGoalsFor.total - stats.onGoalsAgainst.total,
    stats,
    pcts,
    coverage: { extendedGames: extLines.length, games: played.length },
    sample: sampleLabelMs(minutesMs, appearances.length),
    playedGameIds: played.map((l) => l.gameId),
  };
}

// Season (or any game set) for every player. `games` = [{ norm, lineup }]
// or parallel arrays (norms, lineups). Only final games count unless
// includeLive is set.
export function playerMetrics(norms, lineups, { minMinutes = 60, includeLive = false, standardMinutes = STANDARD_MINUTES } = {}) {
  const pairs = norms.map((norm, i) => ({ norm, lineup: lineups[i] }))
    .filter((p) => includeLive || p.norm.meta?.final)
    .sort((a, b) => byDateDesc(a.norm, b.norm));
  const uids = new Set();
  for (const { norm, lineup } of pairs) {
    for (const u of Object.keys(lineup?.minutesMs || {})) uids.add(u);
    for (const e of norm.events) { if (e.uid) uids.add(e.uid); if (e.toUid) uids.add(e.toUid); }
  }
  const lineCache = new Map();
  const lineFor = (uid, p) => {
    const key = `${p.norm.game?.id}|${uid}`;
    if (!lineCache.has(key)) lineCache.set(key, playerGameLine(p.norm, p.lineup, uid));
    return lineCache.get(key);
  };
  const nameOf = (uid) => { for (const { norm } of pairs) { const n = norm.game?.roster?.[uid]?.name; if (n) return n; } return null; };
  const players = {};
  for (const uid of uids) {
    const lines = pairs.map((p) => lineFor(uid, p));
    const pooled = poolLines(lines, { standardMinutes });
    players[uid] = { uid, name: nameOf(uid), ...pooled, eligibleForRanking: pooled.minutesMs >= minMinutes * MIN, history: lines.filter(Boolean) };
  }

  // Last n TEAM games (newest first), and this player's numbers in them.
  const windowOf = (uid, list) => {
    const lines = list.map((p) => lineFor(uid, p));
    const pooled = poolLines(lines, { standardMinutes });
    return { teamGames: list.length, gameIds: list.map((p) => p.norm.game?.id), appearances: pooled.games, ...pooled };
  };
  const lastN = (uid, n) => windowOf(uid, pairs.slice(0, n));
  const compareWindows = (uid, n = 3, keys = ["goals", "shots", "shotsOnTarget", "keyPasses", "passes", "received", "recoveries", "losses"]) => {
    const recent = windowOf(uid, pairs.slice(0, n));
    const previous = windowOf(uid, pairs.slice(n, 2 * n));
    const deltas = {};
    for (const k of keys) {
      const a = recent.stats[k]?.per80; const b = previous.stats[k]?.per80;
      deltas[k] = a != null && b != null ? a - b : null;
    }
    const notes = [];
    if (pairs.length < 2 * n) notes.push(`Only ${pairs.length} finished games: previous window has ${previous.teamGames} of ${n}`);
    if (!recent.appearances || !previous.appearances) notes.push("Player missing from one window: no comparison");
    return { n, recent, previous, deltaPer80: deltas, comparable: recent.appearances > 0 && previous.appearances > 0, notes };
  };

  // Leaders: per-80 among players with enough minutes; never tiny samples.
  const leaders = (key, { limit = 5 } = {}) => Object.values(players)
    .filter((p) => p.eligibleForRanking && p.stats[key]?.available && p.stats[key].per80 != null && p.stats[key].total > 0)
    .sort((a, b) => b.stats[key].per80 - a.stats[key].per80 || b.stats[key].total - a.stats[key].total)
    .slice(0, limit)
    .map((p) => ({ uid: p.uid, name: p.name, per80: p.stats[key].per80, total: p.stats[key].total, minutesMs: p.stats[key].minutesMs, games: p.stats[key].games }));

  return { version: PLAYER_METRICS_VERSION, games: pairs.length, minMinutes, players, lastN, compareWindows, leaders };
}

export const per80 = (total, minutesMs, standardMinutes = STANDARD_MINUTES) => (minutesMs > 0 ? (total * standardMinutes * MIN) / minutesMs : null);
