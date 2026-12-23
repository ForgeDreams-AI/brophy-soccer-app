// Player Hub (v2.2) calculations: the player's own finished games, their
// last-five / previous-five windows, the next event on Home and this week's
// lifts. Pure functions over data the app already loads, so every number on
// the player screens can be traced to logged taps.
import { playerLines, score } from "./gameStats";
import { compareGamesDesc } from "./intelligence/definitions";

export const POSITION_NAMES = { GK: "Goalkeeper", DEF: "Defender", MID: "Midfielder", FWD: "Forward" };

// Raw stats per area of the game. No 0–100 scores: those need an approved,
// validated definition first (Player Hub brief §2, Performance).
export const STAT_GROUPS = [
  { id: "passing", label: "Passing", stats: [["pass", "Passes"], ["cross", "Crosses"]] },
  { id: "creation", label: "Creation", stats: [["key_pass", "Key passes"], ["assist", "Assists"], ["big_chance", "Big chances created"]] },
  { id: "finishing", label: "Finishing", stats: [["goal", "Goals"], ["shots", "Shots"], ["shot_on", "On target"]] },
  { id: "retention", label: "Retention", stats: [["lost", "Lost the ball"], ["foul_won", "Fouls won"], ["offside", "Offsides"]] },
  { id: "defending", label: "Defending", stats: [["won", "Recoveries"], ["tackle", "Tackles"], ["interception", "Interceptions"], ["clearance", "Clearances"], ["duel_won", "Duels won"], ["aerial_won", "Aerials won"]] },
  { id: "discipline", label: "Discipline", stats: [["foul", "Fouls"], ["yellow", "Yellow cards"], ["red", "Red cards"]] },
];
const COUNT_KEYS = [...new Set([...STAT_GROUPS.flatMap((g) => g.stats.map(([k]) => k)), "save", "big_chance_missed", "shot_off", "shot_blocked"])];

// The player's appearances in finished games, newest first. An appearance is
// a game where they have minutes on the clock or at least one logged action.
// Each entry: { game, line, score }.
export function myAppearances(games = [], events = [], uid) {
  if (!uid) return [];
  const byGame = new Map();
  for (const e of events) {
    if (!byGame.has(e.gameId)) byGame.set(e.gameId, []);
    byGame.get(e.gameId).push(e);
  }
  return games
    .filter((g) => g.status === "final")
    .sort(compareGamesDesc)
    .map((game) => {
      const evs = byGame.get(game.id) || [];
      const line = playerLines(game, evs)[uid];
      return line ? { game, line, score: score(evs) } : null;
    })
    .filter((a) => a && (a.line.minutes > 0 || COUNT_KEYS.some((k) => a.line[k] > 0)));
}

// Totals over appearances [start, start + n). Windows never overlap: last
// five is 0–5, previous five is 5–10. `games` is the real number in the
// window, which can be fewer than n early in the season.
export function windowTotals(apps = [], start = 0, n = 5) {
  const slice = apps.slice(start, start + n);
  const t = { games: slice.length, minutes: 0 };
  for (const k of COUNT_KEYS) t[k] = 0;
  for (const { line } of slice) {
    t.minutes += line.minutes || 0;
    for (const k of COUNT_KEYS) t[k] += line[k] || 0;
  }
  return t;
}

// One stat across the last n appearances, oldest first (for the bars).
export function trend(apps = [], key, n = 5) {
  return apps.slice(0, n).reverse().map(({ game, line }) => ({ gameId: game.id, date: game.date, value: line[key] || 0 }));
}

// Did this player keep goal in any of these appearances? Then the profile
// shows a keeper summary (saves) instead of judging them on outfield stats.
export const keptGoal = (apps = []) => apps.some(({ line }) => (line.save || 0) > 0);

const isCancelled = (ev) => Boolean(ev?.cancelled || ev?.canceled || ev?.status === "cancelled" || ev?.status === "canceled");

// Home's "Up next": the first event today that hasn't ended, else the first
// later one. Cancelled events never count. nowHM is "HH:MM" Phoenix time.
export function nextEvent(events = [], todayKey, nowHM) {
  const live = events.filter((e) => e?.date && !isCancelled(e));
  const today = live
    .filter((e) => e.date === todayKey && (e.end || e.start || "24:00") > nowHM)
    .sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  if (today.length) return today[0];
  return live
    .filter((e) => e.date > todayKey)
    .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))[0] || null;
}

// Minutes between "HH:MM" start and end; null when either is missing.
export function durationMin(start, end) {
  const m = (t) => { const [h, mm] = String(t || "").split(":").map(Number); return Number.isFinite(h) && Number.isFinite(mm) ? h * 60 + mm : null; };
  const a = m(start), b = m(end);
  return a == null || b == null || b <= a ? null : b - a;
}

// Monday-to-Sunday week (Phoenix dates, "YYYY-MM-DD") containing `day`.
export function weekDays(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Array.from({ length: 7 }, (_, i) => new Date(d.getTime() + (i - dow) * 86400000).toISOString().slice(0, 10));
}

// Lift logs ({ date }) dated in that week. Each saved log counts once.
export const liftsThisWeek = (lifts = [], day) => {
  const week = new Set(weekDays(day));
  return lifts.filter((l) => week.has(l.date)).length;
};
