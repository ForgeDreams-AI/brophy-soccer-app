// ─── Game stats exports ────────────────────────────────────────────────────
// CSV files (open in Excel / Google Sheets / Numbers) for one game or the
// whole season, plus the plain-text summary used for the team-chat post.
import { seasonTotals } from "./gameAnalytics";
import { pensText, gameResult } from "./gameStats";
import { score, teamTotals, playerLines, seasonLines, record, minuteOf, fmtClock, periodName, ACTION_LABEL, HOW_LABEL } from "./gameStats";
import { periodOf } from "./intelligence/eventNormalization";

// Typed text (player / opponent names) that starts like a formula is run
// by Excel and Sheets ("CSV injection"): = + - @ tab and CR, plus their
// full-width forms. A leading ' makes it plain text. Numbers, and text that
// is just a plain number ("-3", "-0.5"), are left alone so they stay numbers.
const FORMULA_START = /^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
export const csvCell = (v) => {
  let s = v == null ? "" : String(v);
  if (typeof v !== "number" && FORMULA_START.test(s) && !PLAIN_NUMBER.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const cell = csvCell;
export const toCsv = (rows) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export const STAT_COLUMNS = [
  ["minutes", "Minutes"], ["goal", "Goals"], ["assist", "Assists"], ["shots", "Shots"], ["shot_on", "Shots on target"],
  ["shot_off", "Shots off target"], ["shot_blocked", "Shots blocked"], ["big_chance", "Big chances created"], ["big_chance_missed", "Big chances missed"],
  ["pass", "Passes"], ["key_pass", "Key passes"], ["cross", "Crosses"], ["won", "Won ball"], ["lost", "Lost ball"],
  ["tackle", "Tackles"], ["interception", "Interceptions"], ["clearance", "Clearances"], ["duel_won", "Duels won"], ["aerial_won", "Aerials won"],
  ["save", "Saves"], ["foul", "Fouls"], ["foul_won", "Fouls won"], ["offside", "Offsides"],
  ["yellow", "Yellow cards"], ["red", "Red cards"],
];

const nameOf = (playerById, uid) => playerById[uid]?.name || "Former player";
const sortRows = (lines, playerById) => Object.entries(lines)
  .sort(([a, la], [b, lb]) => (lb.goal - la.goal) || (lb.minutes - la.minutes) || nameOf(playerById, a).localeCompare(nameOf(playerById, b)));

export const resultLetter = gameResult;
export const gameTitle = (game) => `Brophy ${game.homeAway === "away" ? "@" : "vs"} ${game.opponent || "Opponent"}`;
export const fileSafe = (s) => String(s || "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "game";

// One game: summary block, then one row per player, then the timeline.
export function gameCsv(game, events, playerById) {
  const s = score(events);
  const t = teamTotals(game, events);
  const lines = playerLines(game, events);
  const rows = [
    ["Game", gameTitle(game)], ["Date", game.date || ""], ["Result", `${game.status === "live" ? "Live" : resultLetter(s, game)} ${s.us}-${s.them}${pensText(game) ? ` (${pensText(game)})` : ""}`],
    ["Possession %", t.possession ?? ""], ["Shots", t.shots], ["Shots on target", t.shotsOn], ["Opponent shots", t.oppShots],
    ["Passes", t.passes], ["Turnovers", t.turnovers], ["Corners", t.corners], ["Opponent corners", t.oppCorners],
    ["Fouls", t.fouls], ["Opponent fouls", t.oppFouls], ["Cards", `${t.yellow}Y ${t.red}R`], ["Opponent cards", `${t.oppYellow}Y ${t.oppRed}R`], [],
    ["Player", ...STAT_COLUMNS.map(([, label]) => label)],
    ...sortRows(lines, playerById).map(([uid, l]) => [nameOf(playerById, uid), ...STAT_COLUMNS.map(([k]) => l[k])]),
    [], ["Minute", "Event", "Player", "Clock", "Period", "Shot x", "Shot y", "How"],
    ...[...events].filter((e) => e.type !== "shape").sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0)).map((e) => [
      minuteOf(e.ms || 0), ACTION_LABEL[e.type] || e.type,
      e.type === "sub" ? `${nameOf(playerById, e.inUid)} on${e.outUid && e.outUid !== "__none__" ? ` for ${nameOf(playerById, e.outUid)}` : ""}`
        : e.type === "pass" ? `${nameOf(playerById, e.uid)} → ${nameOf(playerById, e.toUid)}`
          : (e.uid ? nameOf(playerById, e.uid) : ""),
      // A14: exact clock, period and the shot spot / goal type where recorded.
      // Missing stays blank (never 0).
      Number.isFinite(e.ms) ? fmtClock(e.ms) : "", periodName(periodOf(e)),
      Number.isFinite(e.x) ? e.x : "", Number.isFinite(e.y) ? e.y : "", e.how ? HOW_LABEL[e.how] || e.how : "",
    ]),
  ];
  return toCsv(rows);
}

// Season: record, one row per player, then one row per game.
export function seasonCsv(games, eventsByGame, playerById) {
  const lines = seasonLines(games.filter((g) => g.status !== "live"), eventsByGame); // finished games only, like the record
  const r = record(games, eventsByGame);
  const t = seasonTotals(games, eventsByGame);
  const rows = [
    ["Record (W-D-L)", `${r.w}-${r.d}-${r.l}`], [],
    ["Team totals", "Brophy", "Opponents"],
    ["Goals", t.goals, t.oppGoals], ["Shots", t.shots, t.oppShots], ["Shots on target", t.shotsOn, t.oppShotsOn],
    ["Possession % (average)", t.possession ?? "", t.possession == null ? "" : 100 - t.possession], ["Corners", t.corners, t.oppCorners],
    ["Passes", t.passes], ["Balls lost", t.turnovers], ["Balls won", t.won], ["Assists", t.assists], ["Saves", t.saves],
    ["Fouls", t.fouls, t.oppFouls], ["Yellow cards", t.yellow, t.oppYellow], ["Red cards", t.red, t.oppRed], [],
    ["Player", "Games", ...STAT_COLUMNS.map(([, label]) => label)],
    ...sortRows(lines, playerById).map(([uid, l]) => [nameOf(playerById, uid), l.games, ...STAT_COLUMNS.map(([k]) => l[k])]),
    [], ["Date", "Opponent", "Home/Away", "Result", "Score", "Status"],
    ...[...games].sort((a, b) => String(a.date).localeCompare(String(b.date))).map((g) => {
      const s = score(eventsByGame[g.id] || []);
      return [g.date, g.opponent, g.homeAway === "away" ? "Away" : "Home", g.status === "final" ? resultLetter(s, g) : "Live", `${s.us}-${s.them}${pensText(g) ? ` (${pensText(g)})` : ""}`, g.status === "final" ? "Final" : "Live"];
    }),
  ];
  return toCsv(rows);
}

// "Joey F." style list of scorers with assists: ["Joey Fritz (Kellen Choi)"].
export function scorers(events, playerById) {
  const goals = events.filter((e) => e.type === "goal").sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const assists = events.filter((e) => e.type === "assist").sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const used = new Set(); // never mutate the events themselves
  return goals.map((g) => {
    // The assist recorded right after a goal belongs to it.
    // …but only before the next goal and within 2 minutes of game clock, so
    // an unassisted goal never borrows a later goal's assist.
    const next = goals.find((o) => (o.ts || 0) > (g.ts || 0));
    if (g.how === "own" || !g.uid) return { minute: minuteOf(g.ms || 0), name: "Own goal", assist: "" };
    const a = assists.find((x) => (x.ts || 0) >= (g.ts || 0) && !used.has(x)
      && (!next || (x.ts || 0) < (next.ts || 0)) && Math.abs((x.ms || 0) - (g.ms || 0)) <= 120000);
    if (a) used.add(a);
    return { minute: minuteOf(g.ms || 0), name: nameOf(playerById, g.uid), assist: a ? nameOf(playerById, a.uid) : "" };
  });
}

// Text that goes with the report in team chat.
export function reportText(game, events, playerById) {
  const s = score(events);
  const goals = scorers(events, playerById);
  const lines = [`📊 Game report: ${gameTitle(game)} — ${resultLetter(s, game) === "W" ? "Win" : resultLetter(s, game) === "L" ? "Loss" : "Draw"} ${s.us}–${s.them}${pensText(game) ? ` (${pensText(game)})` : ""}`];
  if (goals.length) lines.push(`⚽ ${goals.map((g) => `${g.name} ${g.minute}′${g.assist ? ` (${g.assist})` : ""}`).join(", ")}`);
  lines.push("Your own stats are on your Home screen → Game report.");
  return lines.join("\n");
}

// Save a file: the share sheet on phones (Save to Files, Mail, Messages…),
// otherwise a normal download.
export async function shareOrDownload(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const file = typeof File !== "undefined" ? new File([blob], filename, { type }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "shared"; } catch (e) { if (e?.name === "AbortError") return "cancelled"; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return "downloaded";
}
