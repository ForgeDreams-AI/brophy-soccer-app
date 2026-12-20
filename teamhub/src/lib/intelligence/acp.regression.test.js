// Regression against the real ACP sample (Brophy at ACP, 2026-12-15).
// The CSV holds student data: it is NOT in the repo and must never be
// committed. Run with:  ACP_CSV=/path/to/Brophy-acp-2026-12-15.csv npx vitest run src/lib/intelligence/acp.regression.test.js
// Without ACP_CSV the suite is skipped.
//
// ASSUMED CSV SHAPE (unverified — adjust COLS below if the real export differs):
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
import { ACTION_LABEL } from "../gameStats";
import { prepareGame } from "./confidence";
import { teamMetrics } from "./teamMetrics";
import { roundPct } from "./definitions";

const PATH = globalThis.process?.env?.ACP_CSV;
const have = Boolean(PATH && existsSync(PATH));
const COLS = { minute: ["minute", "min", "time"], type: ["event", "type", "action"], player: ["player", "uid", "name"], recipient: ["recipient", "to", "touid", "receiver"], half: ["half", "period"], how: ["how", "goal_type"] };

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

const LABEL_TO_ID = Object.fromEntries(Object.entries(ACTION_LABEL).map(([id, label]) => [label.toLowerCase(), id]));
export function csvToEvents(text) {
  const [head, ...body] = parseCsv(text);
  const h = head.map((x) => x.trim().toLowerCase());
  const col = (k) => h.findIndex((x) => COLS[k].includes(x));
  const ix = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)]));
  if (ix.type < 0) throw new Error(`ACP CSV: no event/type column in ${h.join(",")}`);
  return body.map((r, i) => {
    const raw = (r[ix.type] || "").trim();
    const type = ACTION_LABEL[raw] ? raw : LABEL_TO_ID[raw.toLowerCase()] || raw;
    const m = ix.minute >= 0 ? String(r[ix.minute] || "").trim() : "";
    const minute = m.includes(":") ? Number(m.split(":")[0]) : Number(m);
    const e = { id: `row${i + 1}`, gameId: "acp", type, seq: i, ms: Number.isFinite(minute) ? minute * 60000 : null };
    const player = ix.player >= 0 ? (r[ix.player] || "").trim() : "";
    const recip = ix.recipient >= 0 ? (r[ix.recipient] || "").trim() : "";
    if (player) e.uid = player;
    if (type === "pass" && recip) e.toUid = recip;
    if (ix.half >= 0 && Number(r[ix.half])) e.half = Number(r[ix.half]);
    if (ix.how >= 0 && r[ix.how]) e.how = r[ix.how].trim().toLowerCase();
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
  it("no durations are derived from minute-only rows", () => {
    expect(t.possession.chains.every((c) => c.durationMs === null)).toBe(true);
  });
});
