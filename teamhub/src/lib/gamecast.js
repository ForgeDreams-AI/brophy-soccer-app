// ─── Public gamecast (pure) ────────────────────────────────────────────────
// Builds the ONE document the public page reads: publicGames/{shareId}.
// Only what a spectator should see — names + jersey numbers (as on the
// public roster), no photos, no account ids, no emails, no pass-by-pass
// data. The team's real games / gameEvents stay private.
import { score, teamTotals, clockMs, minuteOf, ballOwner, possessionTotals, shootoutScore } from "./gameStats.js";
import { slotTimeline } from "./formations.js";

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
        const a = ev.slice(i + 1, i + 4).find((x) => x.type === "assist" && x.uid && (x.ms || 0) - (e.ms || 0) <= 120000);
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
  const bump = (uid, k) => { if (!uid || uid === "__none__") return; const w = who(uid); const key = `${w.num}|${w.name}`; tally[key] = tally[key] || { n: w.name, j: w.num, g: 0, a: 0, sh: 0, sv: 0 }; tally[key][k] += 1; };
  for (const e of ev) {
    if (e.type === "goal" && e.how !== "own") { bump(e.uid, "g"); bump(e.uid, "sh"); }
    else if (e.type === "shot_on" || e.type === "shot_off") bump(e.uid, "sh");
    else if (e.type === "assist") bump(e.uid, "a");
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
  const bump = (p, k) => { if (!p?.name) return; const key = `${p.num || ""}|${p.name}`; t[key] = t[key] || { n: p.name, j: p.num || "", g: 0, a: 0, sh: 0, sv: 0 }; t[key][k] += 1; };
  for (const r of feed) {
    if (r.t === "goal" && r.how !== "own") { bump(r.p, "g"); bump(r.p, "sh"); if (r.a) bump(r.a, "a"); }
    else if (r.t === "shot_on" || r.t === "shot_off") bump(r.p, "sh");
    else if (r.t === "save") bump(r.p, "sv");
  }
  return Object.values(t);
}

// Season leaders from each game's box score: five categories, top `top`.
// Points = 2 per goal + 1 per assist (the usual high school count).
export const LEADER_CATS = [
  { k: "g", label: "Goals" }, { k: "a", label: "Assists" }, { k: "pts", label: "Points", hint: "2 per goal, 1 per assist" },
  { k: "sh", label: "Shots" }, { k: "sv", label: "Saves" },
];
export function seasonLeaders(boxes = [], top = 5) {
  const all = {};
  for (const box of boxes) for (const r of box || []) {
    const key = `${r.j || ""}|${r.n}`;
    const a = all[key] = all[key] || { name: r.n, num: r.j || "", g: 0, a: 0, sh: 0, sv: 0, gp: 0 };
    a.g += r.g || 0; a.a += r.a || 0; a.sh += r.sh || 0; a.sv += r.sv || 0;
  }
  const rows = Object.values(all).map((r) => ({ ...r, pts: r.g * 2 + r.a }));
  return Object.fromEntries(LEADER_CATS.map(({ k }) => [k, rows.filter((r) => r[k] > 0).sort((x, y) => y[k] - x[k] || x.name.localeCompare(y.name)).slice(0, top)]));
}

// Win / draw / loss for a season-page line (a shootout decides a level game).
export function summaryResult(g) {
  if (g.status === "live") return "LIVE";
  const pk = g.pens && g.us === g.them ? g.pens.us - g.pens.them : 0;
  return g.us > g.them || pk > 0 ? "W" : g.us < g.them || pk < 0 ? "L" : "D";
}
export function seasonRecord(list = []) {
  const r = { w: 0, d: 0, l: 0, gf: 0, ga: 0 };
  for (const g of list) {
    if (g.status === "live") continue;
    r[summaryResult(g).toLowerCase()] += 1; r.gf += g.us || 0; r.ga += g.them || 0;
  }
  return r;
}
// Upcoming games from the team schedule: from today on, minus any day that
// already has a result. schedule = [{ date, start, title, location }].
export function upcomingGames(schedule = [], list = [], today = "") {
  const played = new Set(list.map((g) => g.date));
  return schedule.filter((e) => e.date >= today && !played.has(e.date)).sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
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
