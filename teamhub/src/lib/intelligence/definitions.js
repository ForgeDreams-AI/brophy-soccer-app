// ─── Intelligence: shared definitions ──────────────────────────────────────
// One place that says what counts as what. Live screens, summaries, exports
// and the Intelligence views all read these, so a "shot" means the same
// thing everywhere. Pure, no Firebase.

export const SCHEMA_VERSION = 2;        // event schema written from 2.1.0 (v absent = 1)
export const ENGINE_VERSION = "2.1.0";  // stamped on exports and formula explanations
export const STANDARD_MINUTES = 80;     // high school game length, used for per-80 rates
export const HALF_MS = 40 * 60000;

// Our attempts. A goal is also a shot on target. Own goals (how "own") are
// goals but not attempts. Shootout kicks are not events at all (game.shootout).
export const ATTEMPT_TYPES = ["goal", "shot_on", "shot_off", "shot_blocked"];
export const isOwnGoal = (e) => e?.how === "own";
export const isAttempt = (e) => ATTEMPT_TYPES.includes(e?.type) && !(e.type === "goal" && isOwnGoal(e));
export const attemptOutcome = (e) => ({ goal: "goal", shot_on: "saved", shot_off: "off", shot_blocked: "blocked", opp_save: "saved" })[e?.type] || null;
export const isOnTarget = (e) => isAttempt(e) && (e.type === "goal" || e.type === "shot_on");

// Their attempts, as our tracker sees them: their goal (not an own goal by
// us), our keeper's save (= their shot on target), or "Opponent shot".
export const isOppAttempt = (e) => (e?.type === "opp_goal" && !isOwnGoal(e)) || e?.type === "save" || e?.type === "opp_shot";
export const isOppOnTarget = (e) => (e?.type === "opp_goal" && !isOwnGoal(e)) || e?.type === "save";

// Events that describe who is on the field, not plays.
export const LINEUP_TYPES = new Set(["sub", "move", "shape"]);
// Possession taps the tracker writes on its own (pass/won/lost from moving
// the ball between tiles). Older events have no `src`; prevSide marks them.
export const POSSESSION_TYPES = new Set(["pass", "won", "lost"]);

// Stats the tracker could not record before 2026-12-15. In older games these
// are "not tracked", never zero.
export const EXTENDED_TYPES = ["big_chance", "big_chance_missed", "tackle", "interception", "clearance", "duel_won", "aerial_won", "cross", "foul_won", "offside",
  "opp_big_chance", "opp_pass", "opp_key_pass", "opp_save", "opp_won", "opp_lost", "opp_cross", "opp_offside"];
export const EXTENDED_SINCE = "2026-12-15";

// Spot sanity: shot spots are 0..1 of the attacking half.
export const validSpot = (e) => Number.isFinite(e?.x) && Number.isFinite(e?.y) && e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1;

// ── Formula registry ───────────────────────────────────────────────────────
// Every number the Intelligence views show can be explained from here:
// what it is, what is counted on top and bottom, and which version.
export const FORMULAS = {
  shots: { v: 1, label: "Shots", unit: "count", def: "Our attempts: goals (not own goals), saved, off target and blocked shots. Each counted once." },
  shotsOnTarget: { v: 1, label: "Shots on target", unit: "count", def: "Goals plus saved shots." },
  onTargetPct: { v: 1, label: "On target %", unit: "pct", num: "Shots on target", den: "Shots", def: "Share of our attempts that were on target." },
  blockedPct: { v: 1, label: "Blocked %", unit: "pct", num: "Blocked shots", den: "Shots", def: "Share of our attempts that were blocked." },
  conversion: { v: 1, label: "Conversion", unit: "pct", num: "Goals (not own goals)", den: "Shots", def: "Share of attempts that went in." },
  retention: { v: 1, label: "Ball retention (proxy)", unit: "pct", num: "Completed passes", den: "Completed passes + all balls lost", def: "Every lost ball counts against it, including tackles and bad touches, so it is not true pass completion." },
  passCompletion: { v: 1, label: "Pass completion", unit: "pct", num: "Completed passes", den: "Completed + failed passes", def: "Only shown when lost balls have been classified as failed passes in review; otherwise withheld." },
  possession: { v: 1, label: "Possession", unit: "pct", num: "Time on the ball (us)", den: "Time on the ball (both sides)", def: "Time-based, from the tracker's ball owner. Season possession pools time across games." },
  chainShotRate: { v: 1, label: "Possessions ending in a shot", unit: "pct", num: "Our possessions ending in a shot", den: "Our possessions", def: "A possession starts when we get the ball and ends at a shot, a loss, a stoppage or the end of a period." },
  recoveries: { v: 1, label: "Recoveries", unit: "count", def: "Times we won the ball back (tapping one of our players after the opponent had it, or Won the ball)." },
  losses: { v: 1, label: "Losses", unit: "count", def: "Times we lost the ball (tapping the opponent while one of our players had it, or Lost the ball). Cause unknown unless reviewed." },
  per80: { v: 1, label: "Per 80", unit: "rate", num: "Total", den: "Minutes played ÷ 80", def: "Total × 80 ÷ minutes, pooled across games. Percentages are never scaled per 80." },
  shotDiff: { v: 1, label: "Shot differential", unit: "count", def: "Our shots minus their shots." },
  legacyRating: { v: 1, label: "Rating (current)", unit: "score", def: "The app's existing 6.0-based rating. Unchanged." },
  pilotRating: { v: 1, label: "Position rating (pilot)", unit: "score", def: "Category scores weighted by position. Experimental, coach-only, not validated." },
};

// Game order. Date first; two games on one day (a doubleheader) by when the
// game doc was created, then id so the order is stable. Newest first.
const createdMs = (g) => { const c = g?.createdAt; if (!c) return 0; if (typeof c === "number") return c; if (typeof c.toMillis === "function") return c.toMillis(); return (c.seconds || 0) * 1000; };
export const compareGamesDesc = (a, b) => String(b?.date || "").localeCompare(String(a?.date || "")) || createdMs(b) - createdMs(a) || String(b?.id || "").localeCompare(String(a?.id || ""));
export const compareGamesAsc = (a, b) => -compareGamesDesc(a, b);

// Safe ratio: null (unavailable) when the denominator is zero.
export const ratio = (num, den) => (den > 0 ? num / den : null);
export const pctOf = (num, den) => (den > 0 ? (num / den) * 100 : null);
// Display helpers keep full precision until the very end.
export const round1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
export const roundPct = (v) => (v == null ? null : Math.round(v));
