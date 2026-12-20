// ─── Intelligence: season CSVs ─────────────────────────────────────────────
// Player, team, pass-network, line-up and event CSVs for a season. Counts
// come from the existing gameStats helpers on the normalised events (coach
// review applied, excluded events left out); minutes come from lineups.js
// in exact ms. Pure, no Firebase. Escaping (quotes, commas, newlines and
// spreadsheet formulas) is gameExport's toCsv.
import { toCsv, STAT_COLUMNS } from "../gameExport";
import { playerLines, teamTotals, plusMinus, score, gameResult, pensText, fmtClock, periodName, ACTION_LABEL, HOW_LABEL } from "../gameStats";
import { passNetwork } from "../gameAnalytics";
import { normalizeGame, periodOf } from "./eventNormalization";
import { reconstructLineup, toMinutes } from "./lineups";
import { EXTENDED_TYPES, STANDARD_MINUTES, pctOf, round1, roundPct } from "./definitions";

export const NOT_TRACKED = "not tracked";
const EXT = new Set(EXTENDED_TYPES);
const M = 60000;

const finished = (games) => games.filter((g) => g.status === "final");
const byDate = (games) => [...games].sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id).localeCompare(String(b.id)));
const prep = (games, eventsByGame, reviews = {}) => byDate(finished(games)).map((g) => {
  const norm = normalizeGame(g, eventsByGame[g.id] || [], reviews?.[g.id] || null);
  return { game: g, norm, lineup: reconstructLineup(norm) };
});
const nameIn = (playerById, game) => (uid) => playerById?.[uid]?.name || game?.roster?.[uid]?.name || (uid ? "Former player" : "");
const blank = (v) => (v == null ? "" : v);

// ── Players ────────────────────────────────────────────────────────────────
// Finished games only. Counts per player across games, minutes from the
// line-up reconstruction, per-80 = total × 80 ÷ minutes pooled across games.
// Extended stats (not recordable before 2026-12-15) only count games that
// tracked them, against minutes in those games; otherwise "not tracked".
const COUNT_KEYS = STAT_COLUMNS.map(([k]) => k).filter((k) => k !== "minutes");
export function playerSeasonRows(games, eventsByGame, reviews) {
  const rows = {};
  const row = (u) => (rows[u] = rows[u] || { uid: u, apps: 0, starts: 0, ms: 0, extMs: 0, extGames: 0, counts: Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])), gf: 0, ga: 0 });
  for (const { game, norm, lineup } of prep(games, eventsByGame, reviews)) {
    const lines = playerLines(game, norm.events);
    const ext = norm.meta.extendedTracking;
    const uids = new Set([...Object.keys(lines), ...Object.keys(lineup.minutesMs)]);
    for (const u of uids) {
      const r = row(u);
      const ms = lineup.minutesMs[u] || 0;
      const l = lines[u] || {};
      const appeared = ms > 0 || lineup.starters.includes(u);
      if (appeared) {
        r.apps += 1; r.ms += ms;
        if (ext) { r.extMs += ms; r.extGames += 1; }
        if (lineup.starters.includes(u)) r.starts += 1;
        const pm = plusMinus(game, norm.events, u);
        r.gf += pm.gf; r.ga += pm.ga;
      }
      for (const k of COUNT_KEYS) if (!EXT.has(k) || ext) r.counts[k] += l[k] || 0;
    }
  }
  return Object.values(rows);
}

export function playersCsv(games, eventsByGame, playerById = {}, { reviews } = {}) {
  const fin = finished(games);
  const name = (u) => playerById?.[u]?.name || fin.map((g) => g.roster?.[u]?.name).find(Boolean) || "Former player";
  const rows = playerSeasonRows(games, eventsByGame, reviews)
    .sort((a, b) => b.ms - a.ms || name(a.uid).localeCompare(name(b.uid)));
  const anyExt = rows.some((r) => r.extGames > 0);
  const value = (r, k) => (EXT.has(k) && r.extGames === 0 ? NOT_TRACKED : r.counts[k]);
  const per80 = (r, k) => {
    if (EXT.has(k) && r.extGames === 0) return NOT_TRACKED;
    const ms = EXT.has(k) ? r.extMs : r.ms;
    return ms > 0 ? round1((r.counts[k] * STANDARD_MINUTES * M) / ms) : "";
  };
  const head = [
    "Player", "Player ID", "Appearances", "Starts", "Minutes", `Under ${STANDARD_MINUTES} min (small sample)`,
    ...STAT_COLUMNS.filter(([k]) => k !== "minutes").map(([, l]) => l),
    ...STAT_COLUMNS.filter(([k]) => k !== "minutes").map(([, l]) => `${l} per 80`),
    "Ball retention % (proxy: passes ÷ (passes + all balls lost))", "Goals for while on", "Goals against while on", "Plus/minus",
    ...(anyExt ? ["Games with extended tracking"] : []),
  ];
  const body = rows.map((r) => [
    name(r.uid), r.uid, r.apps, r.starts, toMinutes(r.ms), r.ms < STANDARD_MINUTES * M ? "yes" : "no",
    ...COUNT_KEYS.map((k) => value(r, k)),
    ...COUNT_KEYS.map((k) => per80(r, k)),
    blank(roundPct(pctOf(r.counts.pass, r.counts.pass + r.counts.lost))), r.gf, r.ga, r.gf - r.ga,
    ...(anyExt ? [r.extGames] : []),
  ]);
  return toCsv([head, ...body]);
}

// ── Team (one row per finished game, then the pooled season) ──────────────
const EXTENDED_TEAM = [
  ["bigChances", "Big chances"], ["bigChancesMissed", "Big chances missed"], ["oppBigChances", "Their big chances"],
  ["oppPasses", "Their passes"], ["oppKeyPasses", "Their key passes"], ["oppSaves", "Their keeper saves"],
  ["oppWon", "They won the ball"], ["oppLost", "They lost the ball"], ["oppCrosses", "Their crosses"], ["oppOffsides", "Their offsides"],
];
export function teamCsv(games, eventsByGame, { reviews } = {}) {
  const head = ["Date", "Game ID", "Opponent", "Home/Away", "Result", "Score", "Shots", "Shots on target", "Shots blocked", "Shots off target",
    "Their shots", "Their shots on target", "Corners", "Their corners", "Fouls", "Their fouls", "Yellow cards", "Red cards", "Their yellow cards", "Their red cards",
    "Possession %", "Passes", "Balls lost", "Ball retention % (proxy: passes ÷ (passes + all balls lost))", "Extended stats tracked",
    ...EXTENDED_TEAM.map(([, l]) => l)];
  const tot = { us: 0, them: 0, usMs: 0, themMs: 0, extGames: 0, n: 0 };
  const add = (k, v) => { tot[k] = (tot[k] || 0) + v; };
  const rows = prep(games, eventsByGame, reviews).map(({ game, norm }) => {
    const ev = norm.events;
    const t = teamTotals(game, ev);
    const s = score(ev);
    const blocked = ev.filter((e) => e.type === "shot_blocked").length;
    const off = ev.filter((e) => e.type === "shot_off").length;
    const ext = norm.meta.extendedTracking;
    const usMs = Number(game.possession?.usMs) || 0; const themMs = Number(game.possession?.themMs) || 0;
    tot.n += 1; add("usMs", usMs); add("themMs", themMs);
    for (const [k, v] of Object.entries({ shots: t.shots, shotsOn: t.shotsOn, blocked, off, oppShots: t.oppShots, oppShotsOn: t.oppShotsOn, corners: t.corners, oppCorners: t.oppCorners, fouls: t.fouls, oppFouls: t.oppFouls, yellow: t.yellow, red: t.red, oppYellow: t.oppYellow, oppRed: t.oppRed, passes: t.passes, turnovers: t.turnovers, goals: s.us, oppGoals: s.them })) add(k, v);
    if (ext) { tot.extGames += 1; for (const [k] of EXTENDED_TEAM) add(`x_${k}`, t[k] || 0); }
    return [game.date || "", game.id, game.opponent || "", game.homeAway === "away" ? "Away" : "Home", gameResult(s, game), `${s.us}-${s.them}${pensText(game) ? ` (${pensText(game)})` : ""}`,
      t.shots, t.shotsOn, blocked, off, t.oppShots, t.oppShotsOn, t.corners, t.oppCorners, t.fouls, t.oppFouls, t.yellow, t.red, t.oppYellow, t.oppRed,
      blank(roundPct(pctOf(usMs, usMs + themMs))), t.passes, t.turnovers, blank(roundPct(pctOf(t.passes, t.passes + t.turnovers))), ext ? "yes" : "no",
      ...EXTENDED_TEAM.map(([k]) => (ext ? t[k] || 0 : NOT_TRACKED))];
  });
  const total = tot.n ? [[`Season (${tot.n} finished games, pooled)`, "", "", "", "", `${tot.goals}-${tot.oppGoals}`,
    tot.shots, tot.shotsOn, tot.blocked, tot.off, tot.oppShots, tot.oppShotsOn, tot.corners, tot.oppCorners, tot.fouls, tot.oppFouls, tot.yellow, tot.red, tot.oppYellow, tot.oppRed,
    blank(roundPct(pctOf(tot.usMs, tot.usMs + tot.themMs))), tot.passes, tot.turnovers, blank(roundPct(pctOf(tot.passes, tot.passes + tot.turnovers))), `${tot.extGames} of ${tot.n} games`,
    ...EXTENDED_TEAM.map(([k]) => (tot.extGames ? tot[`x_${k}`] : NOT_TRACKED))]] : [];
  return toCsv([head, ...rows, ...total]);
}

// ── Pass network ───────────────────────────────────────────────────────────
// Every pass here is inferred from two consecutive taps on our players; the
// tracker has no failed passes, so these are connections, not completion.
export function networkCsv(games, eventsByGame, playerById = {}, { reviews } = {}) {
  const pairs = {}; let noRecipient = 0; let noRecipientGames = 0;
  const names = {};
  for (const { game, norm } of prep(games, eventsByGame, reviews)) {
    const name = nameIn(playerById, game);
    for (const { from, to, n } of passNetwork(norm.events, Infinity)) {
      const k = `${from}>${to}`;
      const p = (pairs[k] = pairs[k] || { from, to, n: 0, games: 0, inferred: 0 });
      p.n += n; p.games += 1;
      names[from] = names[from] || name(from); names[to] = names[to] || name(to);
    }
    for (const e of norm.events) {
      if (e.type !== "pass") continue;
      if (e.uid && e.toUid) { if (e.src === "inferred") pairs[`${e.uid}>${e.toUid}`].inferred += 1; } else noRecipient += 1;
    }
    if (norm.events.some((e) => e.type === "pass" && !(e.uid && e.toUid))) noRecipientGames += 1;
  }
  const head = ["Sender", "Sender ID", "Receiver", "Receiver ID", "Passes", "Games", "Inferred from taps", "Note"];
  const note = "Inferred from consecutive possession taps; not a measure of completion";
  const rows = Object.values(pairs).sort((a, b) => b.n - a.n || (names[a.from] || "").localeCompare(names[b.from] || ""))
    .map((p) => [names[p.from], p.from, names[p.to], p.to, p.n, p.games, p.inferred, note]);
  if (noRecipient) rows.push(["(passes without a sender or receiver)", "", "", "", noRecipient, noRecipientGames, "", "Recipient not recorded"]);
  return toCsv([head, ...rows]);
}

// ── Line-ups ───────────────────────────────────────────────────────────────
export function lineupCsv(games, eventsByGame, playerById = {}, { reviews } = {}) {
  const head = ["Date", "Game ID", "Opponent", "Player", "Player ID", "Started", "On/off spells", "Minutes", "Positions", "Sent off", "Clock end"];
  const rows = [];
  for (const { game, lineup } of prep(games, eventsByGame, reviews)) {
    const name = nameIn(playerById, game);
    const ids = Object.keys(lineup.spells).sort((a, b) => (lineup.starters.includes(b) - lineup.starters.includes(a)) || (lineup.spells[a][0]?.from ?? 0) - (lineup.spells[b][0]?.from ?? 0) || name(a).localeCompare(name(b)));
    for (const u of ids) {
      const spells = lineup.spells[u].map((s) => `${fmtClock(s.from)}–${fmtClock(s.to)}`).join("; ");
      const pos = (lineup.positions[u] || []).map((p) => `${p.label || p.slotId} ${fmtClock(p.from)}–${fmtClock(p.to)}`).join("; ");
      rows.push([game.date || "", game.id, game.opponent || "", name(u), u, lineup.starters.includes(u) ? "Start" : "Sub",
        spells, toMinutes(lineup.minutesMs[u] || 0), pos, lineup.sentOff.includes(u) ? "yes" : "", lineup.endKnown ? "recorded" : "estimated from last event"]);
    }
  }
  return toCsv([head, ...rows]);
}

// ── Every event ────────────────────────────────────────────────────────────
// All games (live ones too, marked), review corrections applied and flagged,
// excluded events listed with their reason. Missing fields stay blank.
export function eventsCsv(games, eventsByGame, playerById = {}, { reviews } = {}) {
  const head = ["Game ID", "Date", "Opponent", "Game status", "Event ID", "Order", "Clock ms", "Clock", "Period", "Type", "Event",
    "Player ID", "Player", "Recipient ID", "Recipient", "Sub off ID", "Sub off", "Sub on ID", "Sub on", "Shot x", "Shot y", "How", "Source", "Corrected", "Excluded"];
  const rows = [];
  for (const g of byDate(games)) {
    const norm = normalizeGame(g, eventsByGame[g.id] || [], reviews?.[g.id] || null);
    const name = nameIn(playerById, g);
    const out = (e, excluded) => {
      const off = e.outUid && e.outUid !== "__none__" ? e.outUid : "";
      return [g.id, g.date || "", g.opponent || "", g.status || "", e.id ?? "", excluded ? "" : e.order, blank(Number.isFinite(e.ms) ? e.ms : null),
        Number.isFinite(e.ms) ? fmtClock(e.ms) : "", e.period ? periodName(e.period) : "", e.type || "", ACTION_LABEL[e.type] || e.type || "",
        e.uid || "", e.uid ? name(e.uid) : "", e.toUid || "", e.toUid ? name(e.toUid) : "", off, off ? name(off) : "", e.inUid || "", e.inUid ? name(e.inUid) : "",
        Number.isFinite(e.x) ? e.x : "", Number.isFinite(e.y) ? e.y : "", e.how ? HOW_LABEL[e.how] || e.how : "", e.src || "", e.corrected ? "yes" : "", excluded ? e.excludedReason || "yes" : ""];
    };
    for (const e of norm.events) rows.push(out(e, false));
    for (const e of norm.excluded) rows.push(out({ ...e, period: periodOf(e), src: e.src || "" }, true));
  }
  return toCsv([head, ...rows]);
}
