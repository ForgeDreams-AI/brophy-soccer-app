// ─── Intelligence: individual development (first slice) ────────────────────
// developmentSummary(uid, perGameRatings, perGameMetrics?) turns one player's
// pilot ratings (playerRatings.pilotRatings, one per game) into windows,
// consistency, role changes and up to three strengths and three priorities.
// Coach-only. Everything is descriptive: no forecasts, and nothing is said
// when the evidence is thin. Pure, no Firebase.
//
// perGameRatings: [{ gameId, date, opponent?, rating }] in any order, where
// `rating` is that player's pilotRatings() entry (null/absent = did not play).
// Window averages are minutes-weighted (a 10-minute cameo counts a little,
// not as much as a full game). Category averages only use games where that
// category was supported (tracked) — the count is always shown with it.
import { PILOT_CONFIG, CATEGORY_LABEL, weightsFor } from "./ratingConfig";
import { round1 } from "./definitions";

export const DEV_VERSION = "dev-1";
export const MIN_EVIDENCE_GAMES = 3;   // per category, before it can be a strength or priority
export const STRENGTH_AT = 6.5;        // category mean at or above → candidate strength
export const PRIORITY_BELOW = 6.0;     // category mean below → candidate priority
export const GOAL_STEP = 0.7;          // measurable goal: +0.7 on the category score
export const GOAL_GAMES = 3;

const byNewest = (a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.gameId).localeCompare(String(a.gameId));
const primaryRole = (r) => [...(r?.roles || [])].sort((a, b) => b.minutes - a.minutes)[0]?.role || null;

function wmean(list) {
  const m = list.reduce((n, x) => n + x.w, 0);
  return m > 0 ? list.reduce((n, x) => n + x.v * x.w, 0) / m : null;
}

// One window of appearances (newest first).
export function windowSummary(apps) {
  const scored = apps.filter((a) => a.rating.score != null);
  const cats = {};
  for (const a of scored) {
    for (const [c, v] of Object.entries(a.rating.categories || {})) {
      if (!v?.supported || v.score == null) continue;
      (cats[c] = cats[c] || []).push({ v: v.score, w: a.rating.minutes, gameId: a.gameId });
    }
  }
  return {
    appearances: apps.length,
    minutes: apps.reduce((n, a) => n + (a.rating.minutes || 0), 0),
    scoredGames: scored.length,
    gameIds: apps.map((a) => a.gameId),
    score: wmean(scored.map((a) => ({ v: a.rating.score, w: a.rating.minutes }))),
    categories: Object.fromEntries(Object.entries(cats).map(([c, l]) => [c, { mean: wmean(l), games: l.length }])),
  };
}

function sd(values) {
  if (values.length < 3) return null;
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((n, v) => n + (v - m) ** 2, 0) / (values.length - 1));
}

export function developmentSummary(uid, perGameRatings = [], perGameMetrics = null, { config = PILOT_CONFIG } = {}) {
  const games = [...perGameRatings].filter((g) => g && g.gameId).sort(byNewest);
  const apps = games.filter((g) => g.rating && g.rating.minutes > 0);
  const eligible = apps.filter((g) => g.rating.score != null && g.rating.eligible);

  const last3 = windowSummary(apps.slice(0, 3));
  const previous3 = windowSummary(apps.slice(3, 6));
  const last5 = windowSummary(apps.slice(0, 5));
  const season = windowSummary(apps);
  const trendOk = last3.scoredGames >= 2 && previous3.scoredGames >= 2;
  const last3VsPrevious3 = {
    last: last3, previous: previous3,
    delta: trendOk ? last3.score - previous3.score : null,
    reason: trendOk ? null : "needs at least 2 rated games in each window",
  };

  const pick = (fn) => {
    if (!eligible.length) return null;
    const g = eligible.reduce((best, x) => (best == null || fn(x.rating.score, best.rating.score) ? x : best), null);
    return { gameId: g.gameId, date: g.date || null, opponent: g.opponent || null, score: g.rating.score, display: round1(g.rating.score), minutes: g.rating.minutes, metrics: perGameMetrics?.[g.gameId] ?? null };
  };
  const std = sd(eligible.map((g) => g.rating.score));
  const consistency = { stdDev: std, games: eligible.length, reason: std == null ? `needs ${MIN_EVIDENCE_GAMES}+ rated games of ${config.minMinutes}+ minutes` : null };

  // Roles: minutes per role across the season and every change of main role.
  const roleMinutes = {};
  for (const a of apps) for (const r of a.rating.roles || []) roleMinutes[r.role] = (roleMinutes[r.role] || 0) + r.minutes;
  const chrono = [...apps].reverse();
  const roleChanges = [];
  for (let i = 1; i < chrono.length; i++) {
    const from = primaryRole(chrono[i - 1].rating); const to = primaryRole(chrono[i].rating);
    if (from && to && from !== to) roleChanges.push({ gameId: chrono[i].gameId, date: chrono[i].date || null, from, to });
  }
  const mainRole = Object.entries(roleMinutes).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  // Strengths and priorities: only categories with enough supported, eligible games.
  const evidence = {};
  for (const g of eligible) {
    for (const [c, v] of Object.entries(g.rating.categories || {})) {
      if (!v?.supported || v.score == null) continue;
      (evidence[c] = evidence[c] || []).push({ gameId: g.gameId, date: g.date || null, score: v.score, minutes: g.rating.minutes });
    }
  }
  const roleWeights = mainRole ? weightsFor(mainRole, config) || {} : {};
  const candidates = Object.entries(evidence)
    .filter(([, list]) => list.length >= MIN_EVIDENCE_GAMES)
    .map(([c, list]) => {
      const value = wmean(list.map((x) => ({ v: x.score, w: x.minutes })));
      const recent = list.slice(0, 3);
      return { category: c, label: CATEGORY_LABEL[c] || c, value, display: round1(value), games: list.length, weight: roleWeights[c] ?? null,
        recent: wmean(recent.map((x) => ({ v: x.score, w: x.minutes }))), evidence: list.map((x) => ({ ...x, display: round1(x.score) })) };
    });
  const strengths = candidates.filter((c) => c.value >= STRENGTH_AT).sort((a, b) => b.value - a.value).slice(0, 3)
    .map((c) => ({ ...c, text: `${c.label} averaged ${c.display} over ${c.games} games` }));
  const priorities = candidates.filter((c) => c.value < PRIORITY_BELOW && (c.weight == null || c.weight >= 10)).sort((a, b) => a.value - b.value).slice(0, 3)
    .map((c) => {
      const target = round1(Math.min(10, c.value + GOAL_STEP));
      return { ...c, goal: { from: c.display, to: target, games: GOAL_GAMES, text: `Raise ${c.label.toLowerCase()} from ${c.display} to ${target} over the next ${GOAL_GAMES} games` },
        text: `${c.label} averaged ${c.display} over ${c.games} games` };
    });
  const thin = eligible.length < MIN_EVIDENCE_GAMES;

  return {
    uid, version: DEV_VERSION, formulaVersion: config.version,
    appearances: apps.length, gamesListed: games.length, ratedGames: eligible.length,
    windows: { last3, last5, season }, last3VsPrevious3,
    best: pick((a, b) => a > b), worst: pick((a, b) => a < b), consistency,
    mainRole, roleMinutes, roleChanges,
    strengths: thin ? [] : strengths, priorities: thin ? [] : priorities,
    evidenceNote: thin ? `Not enough evidence yet: ${eligible.length} rated game(s) of ${config.minMinutes}+ minutes (need ${MIN_EVIDENCE_GAMES}).` : null,
  };
}
