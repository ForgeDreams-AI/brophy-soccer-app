// Regression against the real ACP sample (Brophy at ACP, 2026-12-15).
// The CSV holds student data: it is NOT in the repo and must never be
// committed. Run with:  ACP_CSV=/path/to/Brophy-acp-2026-12-15.csv npx vitest run src/lib/intelligence/acp.regression.test.js
// Without ACP_CSV the suite is skipped.
//
// REAL EXPORT SHAPE (checked against the app's game CSV, 2.1.0): a summary
// block, a blank line, a player table, a blank line, then the timeline with
// the header "Minute,Event,Player,Clock,Period,Shot x,Shot y,How". The loader
// starts at the first row that has an Event column. Clock is mm:ss match
// time, Period is "1st half" / "2nd half" / "Overtime …", shot x/y are 0–1.
// Older exports (minute only) still load; then no seconds are derived.
// ORIGINAL ASSUMPTION, still accepted:
//   header row, comma separated, RFC 4180 quoting;
//   minute     – match minute (integer) or "mm:ss"; seconds are never derived from minutes;
//   event|type – app event id (pass, won, lost, goal, shot_on, shot_off, shot_blocked, sub,
//                key_pass, corner, opp_corner, opp_goal, opp_shot, save, …) or its app label
//                ("Shot on target", "Lost the ball", …);
//   player     – player label (optional), recipient – pass recipient (optional),
//   half       – period (optional), how – goal type (optional; "own" = own goal).
// One row = one event. Player labels are only used as opaque ids here.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { ACTION_LABEL, HOW_LABEL } from "../gameStats";
import { prepareGame } from "./confidence";
import { teamMetrics } from "./teamMetrics";
import { playerGameLine } from "./playerMetrics";
import { roundPct } from "./definitions";

const PATH = globalThis.process?.env?.ACP_CSV;
const have = Boolean(PATH && existsSync(PATH));
const COLS = { clock: ["clock"], x: ["shot x", "x"], y: ["shot y", "y"], minute: ["minute", "min", "time"], type: ["event", "type", "action"], player: ["player", "uid", "name"], recipient: ["recipient", "to", "touid", "receiver"], half: ["half", "period"], how: ["how", "goal_type"] };

export function parseCsv(text) {
  const rows = []; let row = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const HOW_IDS = Object.fromEntries(Object.entries(HOW_LABEL).map(([id, label]) => [String(label).toLowerCase(), id]));
const LABEL_TO_ID = Object.fromEntries(Object.entries(ACTION_LABEL).map(([id, label]) => [label.toLowerCase(), id]));
export function csvToEvents(text) {
  const all = parseCsv(text);
  const start = all.findIndex((r) => r.some((x) => COLS.type.includes(x.trim().toLowerCase())));
  if (start < 0) throw new Error("ACP CSV: no row with an Event/type column");
  const [head, ...body] = all.slice(start);
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (k) => h.findIndex((x) => COLS[k].includes(x));
  const ix = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)]));
  if (ix.type < 0) throw new Error(`ACP CSV: no event/type column in ${h.join(",")}`);
  return body.map((r, i) => {
    const raw = (r[ix.type] || "").trim();
    const type = ACTION_LABEL[raw] ? raw : LABEL_TO_ID[raw.toLowerCase()] || raw;
    const m = ix.minute >= 0 ? String(r[ix.minute] || "").trim() : "";
    const minute = m.includes(":") ? Number(m.split(":")[0]) : Number(m);
    const ck = ix.clock >= 0 ? String(r[ix.clock] || "").trim() : "";
    const ckMs = /^\d+:\d{2}$/.test(ck) ? (Number(ck.split(":")[0]) * 60 + Number(ck.split(":")[1])) * 1000 : null;
    const e = { id: `row${i + 1}`, gameId: "acp", type, seq: i, ms: ckMs ?? (Number.isFinite(minute) ? minute * 60000 : null) };
    const x = ix.x >= 0 ? Number(r[ix.x]) : NaN; const y = ix.y >= 0 ? Number(r[ix.y]) : NaN;
    if (ix.x >= 0 && r[ix.x] !== "" && Number.isFinite(x) && Number.isFinite(y)) { e.x = x; e.y = y; }
    const player = ix.player >= 0 ? (r[ix.player] || "").trim() : "";
    const recip = ix.recipient >= 0 ? (r[ix.recipient] || "").trim() : "";
    // The app's export writes passes as "A → B" and subs as "A on for B".
    if (type === "pass" && player.includes(" → ")) { const [a, b] = player.split(" → "); e.uid = a.trim(); e.toUid = b.trim(); }
    else if (type === "sub" && player.includes(" on for ")) { const [a, b] = player.split(" on for "); e.inUid = a.trim(); e.outUid = b.trim(); }
    else if (player) e.uid = player;
    if (type === "pass" && recip) e.toUid = recip;
    if (ix.half >= 0) {
      const hv = String(r[ix.half] || "").trim().toLowerCase();
      const n = Number(hv) || (hv.startsWith("1st") ? 1 : hv.startsWith("2nd") ? 2 : /overtime 2|ot2/.test(hv) ? 4 : hv.startsWith("overtime") ? 3 : 0);
      if (n) e.half = n;
    }
    if (ix.how >= 0 && r[ix.how]) { const hw = r[ix.how].trim().toLowerCase(); e.how = HOW_IDS[hw] || hw; }
    return e;
  });
}

describe("CSV helpers (always run)", () => {
  it("parses quotes, commas and newlines", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n1,2')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["1", "2"]]);
  });
  it("maps labels to app ids and minutes to whole-minute clocks", () => {
    const ev = csvToEvents("minute,event,player,recipient\n12,Shot on target,P1,\n13,pass,P1,P2\n");
    expect(ev.map((e) => [e.type, e.ms, e.uid, e.toUid])).toEqual([["shot_on", 720000, "P1", undefined], ["pass", 780000, "P1", "P2"]]);
  });
});

(have ? describe : describe.skip)("ACP regression (real sample via ACP_CSV)", () => {
  const events = have ? csvToEvents(readFileSync(PATH, "utf8")) : [];
  // Clock elapsed unknown: minute-only rows never give seconds or durations.
  const game = { id: "acp", status: "final", date: "2026-12-15", starters: [], clock: { elapsedMs: 0 } };
  const { norm, lineup } = have ? prepareGame(game, events) : {};
  const t = have ? teamMetrics(norm, lineup) : null;
  const v = (k) => t.metrics[k].value;
  const count = (type) => events.filter((e) => e.type === type).length;
  it("rows, passes, recoveries, losses, subs, key passes", () => {
    expect(events).toHaveLength(769);
    expect([count("pass"), v("recoveries"), v("losses"), count("sub"), count("key_pass")]).toEqual([398, 128, 122, 24, 7]);
  });
  it("score 1–3, shots 11 (1 goal, 1 saved, 3 off, 6 blocked), on target 2", () => {
    expect(t.score).toEqual({ us: 1, them: 3 });
    expect([v("shots"), v("shotsGoal"), v("shotsSaved"), v("shotsOff"), v("shotsBlocked"), v("shotsOnTarget")]).toEqual([11, 1, 1, 3, 6, 2]);
  });
  it("their shots 12, 6 on target; corners 2 / 5; retention 398/520 → 77%", () => {
    expect([v("oppShots"), v("oppShotsOnTarget"), v("corners"), v("oppCorners")]).toEqual([12, 6, 2, 5]);
    expect([t.metrics.retention.num, t.metrics.retention.den, roundPct(v("retention"))]).toEqual([398, 520, 77]);
  });
  it("every player's numbers match the export's own player table", () => {
    const text = readFileSync(PATH, "utf8");
    const rows = parseCsv(text); const hi = rows.findIndex((r) => r[0] === "Player"); const head = rows[hi];
    const table = []; for (let i = hi + 1; rows[i] && rows[i][0] !== "Minute"; i++) table.push(rows[i]);
    // Starters: seen on the ball (or going off) before ever coming on.
    const firstOn = new Map(); const firstAct = new Map();
    events.forEach((e, i) => { if (e.type === "sub" && !firstOn.has(e.inUid)) firstOn.set(e.inUid, i); for (const u of [e.uid, e.toUid, e.outUid].filter(Boolean)) if (!firstAct.has(u)) firstAct.set(u, i); });
    const starters = [...firstAct.keys()].filter((u) => !firstOn.has(u) || firstAct.get(u) < firstOn.get(u));
    const full = prepareGame({ ...game, starters, clock: { elapsedMs: 80 * 60000 } }, events);
    expect(starters).toHaveLength(11);
    expect(full.lineup.issues).toEqual([]);
    const col = (n) => head.indexOf(n);
    const diffs = [];
    for (const r of table) {
      const l = playerGameLine(full.norm, full.lineup, r[0]); const c = l?.counts || {};
      const mine = { Minutes: l ? Math.round(l.minutesMs / 60000) : null, Goals: c.goals, Shots: c.shots, "Shots on target": c.shotsOnTarget, "Shots blocked": c.shotsBlocked, Passes: c.passes, "Key passes": c.keyPasses, "Won ball": c.recoveries, "Lost ball": c.losses, Tackles: c.tackles, Interceptions: c.interceptions, Clearances: c.clearances, "Aerials won": c.aerialsWon, Saves: c.saves, Fouls: c.foulsCommitted, "Fouls won": c.foulsWon };
      for (const [k, v] of Object.entries(mine)) if (String(v) !== r[col(k)]) diffs.push(`row ${table.indexOf(r) + 1} ${k}: ${r[col(k)]} vs ${v}`);
    }
    expect(diffs).toEqual([]);
  });
  it("spatial: all 11 of our attempts mapped, including the 6 blocked", () => {
    const mapped = events.filter((e) => ["goal", "shot_on", "shot_off", "shot_blocked"].includes(e.type) && Number.isFinite(e.x));
    expect([mapped.length, mapped.filter((e) => e.type === "shot_blocked").length, t.metrics.spatialCoverage.num, t.metrics.spatialCoverage.den]).toEqual([11, 6, 11, 11]);
  });
  it("events are in two halves and on the match clock", () => {
    expect(events.every((e) => e.half === 1 || e.half === 2)).toBe(true);
    expect(events.every((e) => e.ms != null)).toBe(true);
  });
});
