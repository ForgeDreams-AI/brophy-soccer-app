// Coach Hub (v2.3) calculations: what needs the coach's attention next,
// the practice timeline, RSVP counts and pooled last-five vs previous-five
// rates. Pure functions over data the app already loads.
import { compareGamesDesc } from "./intelligence/definitions";

const isCancelled = (ev) => Boolean(ev?.cancelled || ev?.canceled || ev?.status === "cancelled" || ev?.status === "canceled");
// Same test Coach Center uses for "Game today".
const isGame = (ev) => /game|match/i.test(`${ev?.type || ""}`);
const isPractice = (ev) => /practice|training|session/i.test(`${ev?.type || ""}`) || Boolean(ev?.practiceId);
const hm = (t) => { const [h, m] = String(t || "").split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
export const fmtHM = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// Today's priority, in the brief's order: a live match, then a game today
// that hasn't ended, then the next practice, then the next team event.
// Team events only (personal events never), cancelled events never.
export function coachPriority({ liveGames = [], events = [], todayKey, nowHM }) {
  if (liveGames.length) return { kind: "live", game: liveGames[0] };
  const live = events.filter((e) => e?.date && !isCancelled(e) && !e.isPrivate);
  const notEnded = (e) => e.date > todayKey || (e.date === todayKey && (e.end || e.start || "24:00") > nowHM);
  const upcoming = live.filter(notEnded).sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
  const gameToday = upcoming.find((e) => e.date === todayKey && isGame(e));
  if (gameToday) return { kind: "game", ev: gameToday };
  const practice = upcoming.find(isPractice);
  if (practice) return { kind: "practice", ev: practice };
  if (upcoming[0]) return { kind: isGame(upcoming[0]) ? "game" : "event", ev: upcoming[0] };
  return { kind: "none" };
}

// The next game after today's priority (the second Today tile).
export function nextGame(events = [], todayKey, nowHM, skipId = null) {
  return events
    .filter((e) => e?.date && !isCancelled(e) && !e.isPrivate && isGame(e) && e.id !== skipId)
    .filter((e) => e.date > todayKey || (e.date === todayKey && (e.end || e.start || "24:00") > nowHM))
    .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))[0] || null;
}

// Practice timeline: each block starts at the event start plus the blocks
// before it. `over` is how many minutes the plan runs past the event's end
// (0 when it fits or there is no end time). Nothing here edits the calendar.
export function blockTimeline(start, blocks = [], end = "") {
  const s = hm(start);
  let t = 0;
  const rows = blocks.map((b) => {
    const min = Math.max(0, parseInt(String(b?.dur || ""), 10) || 0);
    const row = { ...b, min, offset: t, at: s == null ? "" : fmtHM(s + t) };
    t += min;
    return row;
  });
  const slot = s != null && hm(end) != null && hm(end) > s ? hm(end) - s : null;
  return { rows, total: t, slot, over: slot == null ? 0 : Math.max(0, t - slot), endsAt: s == null ? "" : fmtHM(s + t) };
}

// RSVP answers for one event against the team's players. RSVP is intent,
// not attendance: "confirmed" means said they're coming.
export function rsvpCounts(playerIds = [], rsvps = []) {
  const by = new Map(rsvps.map((r) => [r.uid, r.status]));
  let confirmed = 0, declined = 0;
  for (const id of playerIds) {
    const s = by.get(id);
    if (s === "in") confirmed += 1;
    else if (s === "out") declined += 1;
  }
  return { confirmed, declined, pending: playerIds.length - confirmed - declined, total: playerIds.length };
}

// Pooled rate over finished games, newest first: sum(numerator) /
// sum(denominator) across the window — never an average of per-game
// percentages. rows: [{ game, num, den }].
export function pooledWindow(rows = [], start = 0, n = 5) {
  const slice = [...rows].sort((a, b) => compareGamesDesc(a.game, b.game)).slice(start, start + n);
  const num = slice.reduce((s, r) => s + (r.num || 0), 0);
  const den = slice.reduce((s, r) => s + (r.den || 0), 0);
  return { games: slice.length, num, den, rate: den ? num / den : null, perGame: slice.length ? num / slice.length : null, gameIds: slice.map((r) => r.game.id) };
}

// One row per finished game with the canonical team totals (gameStats
// teamTotals: goals, shots and saves counted once; own goals and
// shootouts are not attempts). venue: "all" | "home" | "away".
export function finishedRows(games = [], events = [], totalsFor, venue = "all") {
  const by = new Map();
  for (const e of events) { if (!by.has(e.gameId)) by.set(e.gameId, []); by.get(e.gameId).push(e); }
  return games
    .filter((g) => g.status === "final")
    .filter((g) => venue === "all" || (venue === "away" ? g.homeAway === "away" : g.homeAway !== "away"))
    .map((game) => ({ game, t: totalsFor(game, by.get(game.id) || []) }))
    .sort((a, b) => compareGamesDesc(a.game, b.game));
}

// Last-n vs previous-n metrics. Rates pool numerator and denominator over
// the window; per-game figures divide by games in the window.
export const INSIGHT_METRICS = [
  { id: "onTargetPct", label: "Shots on target", kind: "rate", num: (t) => t.shotsOn, den: (t) => t.shots, formula: "shots on target ÷ shots, pooled over the window" },
  { id: "shots", label: "Shots per game", kind: "perGame", num: (t) => t.shots, formula: "total shots ÷ games" },
  { id: "shotsOn", label: "On target per game", kind: "perGame", num: (t) => t.shotsOn, formula: "total shots on target ÷ games" },
  { id: "goals", label: "Goals per game", kind: "perGame", num: (t) => t.goals, formula: "total goals ÷ games" },
  { id: "oppShots", label: "Shots against per game", kind: "perGame", num: (t) => t.oppShots, formula: "opponent shots ÷ games", lowerBetter: true },
  { id: "oppGoals", label: "Goals against per game", kind: "perGame", num: (t) => t.oppGoals, formula: "goals conceded ÷ games", lowerBetter: true },
];
export function compareWindows(rows = [], metric, n = 5) {
  const mk = (r) => ({ game: r.game, num: metric.num(r.t), den: metric.den ? metric.den(r.t) : 1 });
  const all = rows.map(mk);
  const a = pooledWindow(all, 0, n), b = pooledWindow(all, n, n);
  const value = (w) => (metric.kind === "rate" ? w.rate : w.perGame);
  return { last: { ...a, value: value(a), rows: all.slice(0, n) }, prev: { ...b, value: value(b), rows: all.slice(n, 2 * n) } };
}

// Starting line-up checks before kickoff. slots: [{ label, uid }]; the
// keeper slot's label is "GK". unavailable: uids who said they can't make
// it or are suspended. Returns plain-language problems; [] means ready.
export function validateLineup(slots = [], { unavailable = [], nameOf = (u) => u } = {}) {
  const out = [];
  const empty = slots.filter((s) => !s.uid);
  if (empty.length) out.push(`${empty.length} ${empty.length === 1 ? "spot is" : "spots are"} empty`);
  const gk = slots.find((s) => String(s.label || "").toUpperCase() === "GK");
  if (!gk) out.push("No keeper spot in this formation");
  else if (!gk.uid) out.push("No keeper picked");
  const seen = new Map();
  for (const s of slots) if (s.uid) seen.set(s.uid, (seen.get(s.uid) || 0) + 1);
  for (const [u, n] of seen) if (n > 1) out.push(`${nameOf(u)} is in the line-up ${n} times`);
  const out2 = new Set(unavailable);
  for (const u of seen.keys()) if (out2.has(u)) out.push(`${nameOf(u)} said they can't play`);
  return out;
}

// The next practice that hasn't ended (Practice tab session card).
export function nextPractice(events = [], todayKey, nowHM) {
  return events
    .filter((e) => e?.date && !isCancelled(e) && !e.isPrivate && isPractice(e))
    .filter((e) => e.date > todayKey || (e.date === todayKey && (e.end || e.start || "24:00") > nowHM))
    .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))[0] || null;
}
