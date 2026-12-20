// ─── Public gamecast (pure) ────────────────────────────────────────────────
// Builds the ONE document the public page reads: publicGames/{shareId}.
// Only what a spectator should see — names + jersey numbers (as on the
// public roster), no photos, no account ids, no emails, no pass-by-pass
// data. The team's real games / gameEvents stay private.
import { score, teamTotals, clockMs, minuteOf, ballOwner, possessionTotals, shootoutScore, assistLinks } from "./gameStats.js";
import { slotTimeline } from "./formations.js";
import { isAttempt, isOnTarget } from "./intelligence/definitions.js";

// What appears in the play-by-play (passes / won / lost are left out).
const FEED_TYPES = new Set(["goal", "shot_on", "shot_off", "save", "corner", "opp_corner", "opp_goal", "opp_shot", "yellow", "red", "sub", "foul", "opp_foul", "opp_yellow", "opp_red"]);
const FEED_MAX = 150;
// Never trimmed off the play-by-play, however long the game: the recap and
// the season leaders are built from these.
const FEED_KEEP = new Set(["goal", "opp_goal", "yellow", "red", "opp_yellow", "opp_red"]);
// The newest FEED_MAX rows, plus every goal and card from earlier, in order.
export function trimFeed(feed = [], max = FEED_MAX) {
  if (feed.length <= max) return feed;
  const keepFrom = feed.length - max;
  return feed.filter((r, i) => i >= keepFrom || FEED_KEEP.has(r.t));
}

// person(uid) → { name, num }. Returns a plain JSON-safe object.
export function buildPublicGame(game, events = [], person = () => ({}), now = Date.now()) {
  const who = (uid) => { const p = person(uid) || {}; return { name: p.name || "Player", num: p.num || "" }; };
  const ev = [...events].sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
  const sc = score(ev);
  const t = teamTotals(game, ev, now);
  const poss = possessionTotals(game.possession, now);

  const feed = [];
  const links = assistLinks(ev); // an assist shows only with its goal
  ev.forEach((e, i) => {
    if (!FEED_TYPES.has(e.type)) return;
    const row = { id: e.id || `e${i}`, t: e.type, min: minuteOf(e.ms || 0), half: Math.min(4, Math.max(1, Number(e.half) || 1)) };
    if ((e.type === "goal" || e.type === "opp_goal") && e.how && e.how !== "open") row.how = e.how;
    if (e.type === "sub") {
      if (!e.inUid) return;
      row.on = who(e.inUid);
      if (e.outUid && e.outUid !== "__none__") row.off = who(e.outUid);
    } else if (e.uid) {
      row.p = who(e.uid);
      if (e.type === "goal") {
        const a = links.byGoal.get(e);
        if (a) row.a = who(a.uid);
      }
    }
    feed.push(row);
  });

  // Formation with whoever holds each spot right now, and the ball.
  const hasSlots = Array.isArray(game.slots) && game.slots.length > 0;
  const ms = clockMs(game.clock, now);
  let slots = [];
  const owner = ballOwner(game.possession);
  let ballSlot = "";
  if (hasSlots) {
    const { current } = slotTimeline(game.slots, ev);
    slots = game.slots.map((sl) => ({ id: sl.id, x: sl.x, y: sl.y, label: sl.label || "", ...(current[sl.id] ? who(current[sl.id]) : { name: "", num: "" }) }));
    if (owner.side === "us" && owner.uid) ballSlot = Object.keys(current).find((k) => current[k] === owner.uid) || "";
  }
  const carrier = owner.side === "us" && owner.uid ? who(owner.uid) : null;

  // Box score for the season leaders: names + numbers only, no account ids.
  const tally = {};
  // p = played (started or came on), on = shots on target (goals included).
  const row = (uid) => { const w = who(uid); const key = `${w.num}|${w.name}`; return (tally[key] = tally[key] || { n: w.name, j: w.num, p: 1, g: 0, a: 0, sh: 0, on: 0, sv: 0 }); };
  const bump = (uid, k) => { if (!uid || uid === "__none__") return; row(uid)[k] += 1; };
  for (const uid of game.starters || []) if (uid) row(uid);
  for (const e of ev) if (e.type === "sub" && e.inUid && e.inUid !== "__none__") row(e.inUid);
  // Shots use the same definition as the app (intelligence/definitions):
  // goals (not own goals), saved, off target AND blocked shots.
  for (const e of ev) {
    if (e.type === "goal" && e.how !== "own") bump(e.uid, "g");
    if (isAttempt(e)) bump(e.uid, "sh");
    if (isOnTarget(e)) bump(e.uid, "on");
    if (e.type === "assist" && links.linked.has(e)) bump(e.uid, "a");
    else if (e.type === "save") bump(e.uid, "sv");
  }

  return {
    v: 1,
    teamId: game.teamId || "",
    opponent: game.opponent || "Opponent",
    date: game.date || "",
    homeAway: game.homeAway === "away" ? "away" : "home",
    status: game.status === "final" ? "final" : "live",
    clock: { running: Boolean(game.clock?.running), startedAt: game.clock?.startedAt || null, elapsedMs: Math.round(Number(game.clock?.elapsedMs) || 0), half: Math.min(4, Math.max(1, Number(game.clock?.half) || 1)) },
    ms: Math.round(ms),
    score: sc,
    ...(shootoutScore(game) ? { pens: { us: shootoutScore(game).us, them: shootoutScore(game).them } } : {}),
    stats: { possession: poss.usPct, shots: t.shots, shotsOn: t.shotsOn, oppShots: t.oppShots, oppShotsOn: t.oppShotsOn, corners: t.corners, oppCorners: t.oppCorners, fouls: t.fouls, yellow: t.yellow, red: t.red, oppFouls: t.oppFouls, oppYellow: t.oppYellow, oppRed: t.oppRed },
    formation: hasSlots ? game.formation || "" : "",
    slots,
    ball: { side: owner.side || "", slot: ballSlot, name: carrier?.name || "", num: carrier?.num || "" },
    shots: ev.filter((e) => ["goal", "shot_on", "shot_off"].includes(e.type) && e.x != null && e.y != null).map((e) => ({ x: e.x, y: e.y, t: e.type })),
    feed: trimFeed(feed),
    box: Object.values(tally),
    updatedAt: now,
  };
}

// One line of a game for the season page (publicTeams/{seasonId}.games[shareId]).
export function publicGameSummary(pub) {
  return { opponent: pub.opponent, date: pub.date, homeAway: pub.homeAway, status: pub.status, us: pub.score?.us || 0, them: pub.score?.them || 0, ...(pub.pens ? { pens: pub.pens } : {}), ...(pub.box ? { box: pub.box } : {}) };
}

// Box score from an older public game that has only the play-by-play.
export function boxFromFeed(feed = []) {
  const t = {};
  const bump = (p, k) => { if (!p?.name) return; const key = `${p.num || ""}|${p.name}`; t[key] = t[key] || { n: p.name, j: p.num || "", p: 1, g: 0, a: 0, sh: 0, on: 0, sv: 0 }; t[key][k] += 1; };
  for (const r of feed) {
    if (r.t === "goal" && r.how !== "own") { bump(r.p, "g"); bump(r.p, "sh"); bump(r.p, "on"); if (r.a) bump(r.a, "a"); }
    else if (r.t === "shot_on") { bump(r.p, "sh"); bump(r.p, "on"); }
    else if (r.t === "shot_off") bump(r.p, "sh");
    else if (r.t === "save") bump(r.p, "sv");
  }
  return Object.values(t);
}

// Season stats from each game's box score. Points = 2 per goal + 1 per
// assist (the usual US high school count). gp = games played: started or
// came on (older games without a lineup count games with a stat).
// on = shots on target; older games didn't keep it (null = unknown).
export const LEADER_CATS = [
  { k: "g", label: "Goals", short: "G" }, { k: "a", label: "Assists", short: "A" },
  { k: "pts", label: "Points", short: "Pts", hint: "2 per goal, 1 per assist" },
  { k: "sh", label: "Shots", short: "Sh" }, { k: "sv", label: "Saves", short: "Sv" },
];
export function seasonPlayers(boxes = []) {
  const all = {};
  for (const box of boxes) for (const r of box || []) {
    const key = `${r.j || ""}|${r.n}`;
    const a = all[key] = all[key] || { name: r.n, num: r.j || "", gp: 0, g: 0, a: 0, sh: 0, on: 0, onKnown: 0, onShots: 0, sv: 0 };
    const played = r.p || r.g || r.a || r.sh || r.sv;
    if (played) a.gp += 1;
    a.g += r.g || 0; a.a += r.a || 0; a.sh += r.sh || 0; a.sv += r.sv || 0;
    if (r.on != null) { a.on += r.on; a.onKnown += 1; a.onShots += r.sh || 0; }
  }
  return Object.values(all).map((r) => ({ ...r, pts: r.g * 2 + r.a, on: r.onKnown ? r.on : null }));
}
// Top `top` in one category with standard tied ranks (1, 2, T3, T3, T3) and
// how many more players are tied with the last one shown.
export function rankRows(players = [], k = "g", top = 5) {
  const list = players.filter((r) => (r[k] || 0) > 0).sort((x, y) => y[k] - x[k] || x.gp - y.gp || x.name.localeCompare(y.name));
  const ranked = list.map((r) => ({ ...r, rank: list.findIndex((o) => o[k] === r[k]) + 1, tied: list.filter((o) => o[k] === r[k]).length > 1 }));
  const shown = ranked.slice(0, top);
  const last = shown[shown.length - 1];
  const more = last ? ranked.slice(top).filter((r) => r[k] === last[k]).length : 0;
  return { rows: shown, more };
}
export function seasonLeaders(boxes = [], top = 5) {
  const players = seasonPlayers(boxes);
  return Object.fromEntries(LEADER_CATS.map(({ k }) => [k, rankRows(players, k, top).rows]));
}
// Last results as W/L/D letters, newest first (list is newest first).
export const recentForm = (list = [], n = 5) => list.filter((g) => g.status !== "live").slice(0, n).map((g) => ({ r: summaryResult(g), g }));

// Win / draw / loss for a season-page line (a shootout decides a level game).
export function summaryResult(g) {
  if (g.status === "live") return "LIVE";
  const pk = g.pens && g.us === g.them ? g.pens.us - g.pens.them : 0;
  return g.us > g.them || pk > 0 ? "W" : g.us < g.them || pk < 0 ? "L" : "D";
}
export function seasonRecord(list = []) {
  const r = { w: 0, d: 0, l: 0, gf: 0, ga: 0, gp: 0, cs: 0 };
  for (const g of list) {
    if (g.status === "live") continue;
    r[summaryResult(g).toLowerCase()] += 1; r.gf += g.us || 0; r.ga += g.them || 0; r.gp += 1;
    if (!g.them) r.cs += 1; // clean sheet
  }
  return r;
}
// Upcoming games from the team schedule: from today on, minus any day that
// already has a result. schedule = [{ date, start, title, location }].
export function upcomingGames(schedule = [], list = [], today = "") {
  // A result hides the scheduled game on its day whose title names that
  // opponent, so the other game of a doubleheader still shows. A result
  // with no opponent name hides the whole day (the old behavior).
  const norm = (s) => String(s || "").toLowerCase().trim();
  const isPlayed = (e) => list.some((g) => g.date === e.date && (!norm(g.opponent) || norm(g.opponent) === "opponent" || norm(e.title).includes(norm(g.opponent))));
  return schedule.filter((e) => e.date >= today && !isPlayed(e)).sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
}
// Which game the season link shows: the live one (newest), else none.
// games = { shareId: summary }. Returns { liveId, list (newest first) }.
// A game left "live" on an earlier day was never ended: show it as final.
export const settleStale = (g, today = "") => (g.status === "live" && g.date && today && g.date < today ? { ...g, status: "final" } : g);
export function seasonView(games = {}, today = "") {
  const list = Object.entries(games).map(([shareId, g]) => settleStale({ shareId, ...g }, today)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { liveId: list.find((g) => g.status === "live")?.shareId || "", list };
}
// Goals of a finished game, for the recap: [{ min, us, name, num, assist }].
export function recapGoals(feed = [], opponent = "Opponent") {
  return feed.filter((r) => r.t === "goal" || r.t === "opp_goal").map((r) => ({ min: r.min, us: r.t === "goal", name: r.how === "own" ? "Own goal" : r.t === "goal" ? r.p?.name || "Brophy" : opponent, ...(r.how ? { how: r.how } : {}), num: r.p?.num || "", assist: r.a?.name || "" }));
}

// Random, unguessable id for the share link.
export function newShareId() {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint8Array(14);
  (globalThis.crypto || { getRandomValues: (b) => b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256); }) }).getRandomValues(buf);
  return [...buf].map((n) => abc[n % abc.length]).join("");
}

const HOW_TEXT = { corner: "from a corner", fk: "free kick", pen: "penalty" };
// Feed row → one line of text.
export function feedText(r, opponent = "Opponent") {
  const nm = (p) => (p ? `${p.num ? `#${p.num} ` : ""}${p.name}` : "");
  switch (r.t) {
    case "goal": return r.how === "own" ? "GOAL for Brophy — own goal" : `GOAL! ${nm(r.p)}${HOW_TEXT[r.how] ? ` (${HOW_TEXT[r.how]})` : ""}${r.a ? ` (assist ${nm(r.a)})` : ""}`;
    case "opp_goal": return `Goal for ${opponent}${r.how === "own" ? " — own goal" : HOW_TEXT[r.how] ? ` (${HOW_TEXT[r.how]})` : ""}`;
    case "shot_on": return `Shot on target — ${nm(r.p)}`;
    case "shot_off": return `Shot off target — ${nm(r.p)}`;
    case "opp_shot": return `${opponent} shot`;
    case "save": return `Save — ${nm(r.p)}`;
    case "corner": return "Corner for Brophy";
    case "opp_corner": return `Corner for ${opponent}`;
    case "yellow": return `Yellow card — ${nm(r.p)}`;
    case "red": return `Red card — ${nm(r.p)}`;
    case "foul": return `Foul — ${nm(r.p)}`;
    case "opp_foul": return `Foul by ${opponent}`;
    case "opp_yellow": return `Yellow card — ${opponent}`;
    case "opp_red": return `Red card — ${opponent}`;
    case "sub": return `Sub: ${nm(r.on)} on${r.off ? ` for ${nm(r.off)}` : ""}`;
    default: return "";
  }
}
