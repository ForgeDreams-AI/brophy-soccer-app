// ─── Intelligence: season windows (first slice) ────────────────────────────
// Latest five finished matches vs the five before them. One squad only:
// games from different teams are never combined (throws). Each metric says
// how many matches it rests on; a match without the data the metric needs
// doesn't count (e.g. no possession taps → not in "losses per possession").
// Rates and percentages pool numerators and denominators across matches.
// Pure, no Firebase.
import { teamAttempts } from "./teamMetrics";
import { isOnTarget, isOppAttempt, LINEUP_TYPES, POSSESSION_TYPES, pctOf, ratio } from "./definitions";
import { possessionAnalysis } from "./possessionAnalysis";
import { resultOf } from "./teamMetrics";
import { byDateDesc, windowNote } from "./confidence";

export const SEASON_VERSION = 1;

// Per-game raw numbers the windows pool.
export function gameNumbers(norm) {
  const ev = norm.events;
  const plays = ev.filter((e) => !LINEUP_TYPES.has(e.type));
  const attempts = teamAttempts(plays);
  const pa = possessionAnalysis(norm);
  const pos = norm.game?.possession || {};
  const usMs = Number(pos.usMs) || 0; const themMs = Number(pos.themMs) || 0;
  const score = { us: plays.filter((e) => e.type === "goal").length, them: plays.filter((e) => e.type === "opp_goal").length };
  const kicks = norm.game?.shootout?.kicks;
  const so = Array.isArray(kicks) && kicks.length ? { us: kicks.filter((k) => k.s === "us" && k.ok).length, them: kicks.filter((k) => k.s === "them" && k.ok).length } : null;
  return {
    gameId: norm.game?.id || null,
    date: norm.game?.date || "",
    opponent: norm.game?.opponent || "",
    result: resultOf(score, so),
    score,
    hasPlays: plays.length > 0,
    hasPossessionTaps: plays.some((e) => POSSESSION_TYPES.has(e.type)),
    hasPossessionTime: usMs + themMs > 0,
    extended: Boolean(norm.meta?.extendedTracking),
    shots: attempts.length,
    onTarget: attempts.filter((e) => isOnTarget(e) || e.type === "opp_save").length,
    blocked: attempts.filter((e) => e.type === "shot_blocked").length,
    oppShots: plays.filter(isOppAttempt).length,
    keyPasses: plays.filter((e) => e.type === "key_pass").length,
    bigChances: plays.filter((e) => e.type === "big_chance").length,
    losses: plays.filter((e) => e.type === "lost").length,
    possessions: pa.count,
    usMs, themMs,
  };
}

// Pool one window of game numbers into explainable metrics.
export function windowMetrics(rows) {
  const sum = (list, k) => list.reduce((n, r) => n + r[k], 0);
  const played = rows.filter((r) => r.hasPlays);
  const chains = rows.filter((r) => r.hasPossessionTaps && r.possessions > 0);
  const timed = rows.filter((r) => r.hasPossessionTime);
  const ext = rows.filter((r) => r.extended && r.hasPlays);
  const rec = { W: 0, D: 0, L: 0 };
  for (const r of rows) rec[r.result] += 1;
  const m = (value, eligible, extra = {}) => ({ value, eligibleGames: eligible.length, gameIds: eligible.map((r) => r.gameId), available: eligible.length > 0 && value != null, ...extra });
  const shots = sum(played, "shots");
  return {
    games: rows.length,
    gameIds: rows.map((r) => r.gameId),
    record: { ...rec, eligibleGames: rows.length, goalsFor: rows.reduce((n, r) => n + r.score.us, 0), goalsAgainst: rows.reduce((n, r) => n + r.score.them, 0) },
    metrics: {
      shotDiffPerGame: m(played.length ? (shots - sum(played, "oppShots")) / played.length : null, played, { unit: "rate", num: shots - sum(played, "oppShots"), den: played.length, def: "(Our shots − their shots) ÷ matches" }),
      blockedShare: m(pctOf(sum(played, "blocked"), shots), played, { unit: "pct", num: sum(played, "blocked"), den: shots, def: "Blocked shots ÷ our shots, pooled" }),
      onTargetPct: m(pctOf(sum(played, "onTarget"), shots), played, { unit: "pct", num: sum(played, "onTarget"), den: shots, def: "Shots on target ÷ our shots, pooled" }),
      shotsPerPossession: m(ratio(sum(chains, "shots"), sum(chains, "possessions")), chains, { unit: "rate", num: sum(chains, "shots"), den: sum(chains, "possessions"), def: "Our shots ÷ our possessions, pooled over matches with possession taps" }),
      keyPassesPerGame: m(played.length ? sum(played, "keyPasses") / played.length : null, played, { unit: "rate", num: sum(played, "keyPasses"), den: played.length, def: "Key passes ÷ matches" }),
      bigChancesPerGame: m(ext.length ? sum(ext, "bigChances") / ext.length : null, ext, { unit: "rate", num: sum(ext, "bigChances"), den: ext.length, def: "Big chances created ÷ matches where they were tracked (from 2026-12-15)" }),
      turnoverRate: m(ratio(sum(chains, "losses"), sum(chains, "possessions")), chains, { unit: "rate", num: sum(chains, "losses"), den: sum(chains, "possessions"), def: "Lost-the-ball taps ÷ our possessions, pooled" }),
      possessionPct: m(pctOf(sum(timed, "usMs"), sum(timed, "usMs") + sum(timed, "themMs")), timed, { unit: "pct", num: sum(timed, "usMs"), den: sum(timed, "usMs") + sum(timed, "themMs"), def: "Our time on the ball ÷ both sides', pooled across matches (not an average of percentages)" }),
    },
  };
}

// norms: normalised games of ONE team (any order). Only finals count.
// `lineups` is accepted for API symmetry with the other modules (unused in v1).
export function seasonAnalysis(norms, lineups, { window = 5 } = {}) {
  const teams = new Set(norms.map((n) => n.game?.teamId).filter((t) => t != null));
  if (teams.size > 1) throw new Error(`seasonAnalysis: games from ${teams.size} different teams; analyse one squad at a time`);
  const finals = norms.filter((n) => n.meta?.final).sort(byDateDesc);
  const rows = finals.map(gameNumbers);
  const recent = rows.slice(0, window);
  const previous = rows.slice(window, 2 * window);
  const a = windowMetrics(recent);
  const b = windowMetrics(previous);
  const compare = {};
  for (const k of Object.keys(a.metrics)) {
    const x = a.metrics[k]; const y = b.metrics[k];
    compare[k] = { recent: x.value, previous: y.value, delta: x.available && y.available ? x.value - y.value : null, recentGames: x.eligibleGames, previousGames: y.eligibleGames };
  }
  return {
    version: SEASON_VERSION,
    teamId: [...teams][0] ?? null,
    finals: rows.length,
    window,
    recent: a,
    previous: b,
    compare,
    season: windowMetrics(rows),
    perGame: rows,
    notes: [windowNote("Latest window", recent.length, window), windowNote("Previous window", previous.length, window)].filter(Boolean),
  };
}
