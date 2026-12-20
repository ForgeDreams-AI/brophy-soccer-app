// ─── Intelligence: sample size, coverage and game preparation ──────────────
// Small helpers every view uses to say how much data sits behind a number,
// plus prepareGame/prepareSeason, the one way the engine turns raw Firestore
// docs into { norm, lineup } pairs. Pure, no Firebase.
import { normalizeGame } from "./eventNormalization";
import { reconstructLineup } from "./lineups";
import { STANDARD_MINUTES } from "./definitions";

const MIN = 60000;

// Raw game doc + its gameEvents (+ optional coach review) → { norm, lineup }.
export function prepareGame(game, events = [], review = null) {
  const norm = normalizeGame(game, events, review);
  return { norm, lineup: reconstructLineup(norm) };
}

// Several games, newest first (same order as normalizeSeason).
export function prepareSeason(games = [], eventsByGame = {}, reviews = {}) {
  return [...games]
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.id).localeCompare(String(a.id)))
    .map((g) => prepareGame(g, eventsByGame[g.id] || [], reviews[g.id] || null));
}

// Newest first, ties broken by id so the order is stable.
export const byDateDesc = (a, b) => String(b.game?.date || "").localeCompare(String(a.game?.date || "")) || String(b.game?.id || "").localeCompare(String(a.game?.id || ""));

// Sample label for a player or team figure. `minutes` in minutes (not ms).
// Levels: none (no data) · very_small (< 1 full game or 1 game) · small
// (< 3 full games or < 3 games) · moderate (< 6 full games or < 6 games) ·
// season. Purely descriptive: it tells the coach how much to trust a rate,
// it does not test anything statistically.
export function sampleLabel(minutes, games) {
  const m = Number(minutes) || 0;
  const g = Number(games) || 0;
  const what = `${g} game${g === 1 ? "" : "s"}, ${Math.round(m)} min`;
  if (g <= 0 || m <= 0) return { level: "none", text: "No minutes yet" };
  const full = m / STANDARD_MINUTES;
  if (full < 1 || g < 2) return { level: "very_small", text: `Very small sample (${what})` };
  if (full < 3 || g < 3) return { level: "small", text: `Small sample (${what})` };
  if (full < 6 || g < 6) return { level: "moderate", text: `Moderate sample (${what})` };
  return { level: "season", text: `Season sample (${what})` };
}
export const sampleLabelMs = (ms, games) => sampleLabel((Number(ms) || 0) / MIN, games);

// "9 of 11 mapped (2 missing)" — or a plain "none recorded" when there's
// nothing to cover. `noun` names what is being covered.
export function coverageText(mapped, total, noun = "mapped") {
  const t = Number(total) || 0;
  const m = Math.min(Number(mapped) || 0, t);
  if (t === 0) return "None recorded";
  if (m === t) return `All ${t} ${noun}`;
  return `${m} of ${t} ${noun} (${t - m} missing)`;
}
// Coverage share 0..1, null when there is nothing to cover.
export const coverageShare = (mapped, total) => (total > 0 ? Math.min(mapped, total) / total : null);

// Match clock for display: "mm:ss" (minutes keep counting past 59).
export function clockText(ms) {
  if (ms == null || !Number.isFinite(ms)) return null;
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// "Last 3 vs previous 3 games" style note for windows that are short.
export function windowNote(label, have, want) {
  if (have >= want) return null;
  if (have === 0) return `${label}: no games yet`;
  return `${label}: only ${have} of ${want} games available`;
}
