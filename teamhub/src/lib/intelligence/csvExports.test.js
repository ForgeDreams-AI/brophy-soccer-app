import { describe, it, expect } from "vitest";
import { playersCsv, teamCsv, networkCsv, lineupCsv, eventsCsv, playerSeasonRows, NOT_TRACKED } from "./csvExports";

const M = 60000;
const S = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "gk"];
const P = Object.fromEntries(S.map((u) => [u, { name: `P ${u}` }]));
P.a = { name: "=HYPERLINK(\"http://evil\",\"x\")" };
P.b = { name: "O'Neil, \"Sam\"\nJr" };
const game = (id, date, x = {}) => ({ id, date, opponent: `Opp ${id}`, homeAway: "home", status: "final", starters: S,
  slots: S.map((u, i) => ({ id: `s${i}`, uid: u, label: i === 10 ? "GK" : `P${i}`, group: i === 10 ? "GK" : "MID" })),
  clock: { elapsedMs: 80 * M, half: 2 }, possession: { usMs: 30 * M, themMs: 10 * M }, ...x });
let n = 0;
const E = (gid, type, ms, x = {}) => ({ id: `${gid}-${++n}`, gameId: gid, type, ms, half: ms >= 40 * M ? 2 : 1, ts: 1e12 + ms, ...x });

const old = game("g1", "2026-11-20"); // before extended tracking
const neu = game("g2", "2026-12-16", { possession: { usMs: 10 * M, themMs: 30 * M } });
const live = game("g3", "2026-12-19", { status: "live" });
const ebg = {
  g1: [
    E("g1", "pass", M, { uid: "a", toUid: "b", prevSide: "us" }),
    E("g1", "pass", 2 * M, { uid: "a", toUid: "b", prevSide: "us" }),
    E("g1", "goal", 10 * M, { uid: "b", x: 0.5, y: 0.1, how: "pen" }),
    E("g1", "lost", 11 * M, { uid: "a" }),
    E("g1", "shot_blocked", 12 * M, { uid: "c" }),
    E("g1", "shot_off", 13 * M, { uid: "c" }),
    E("g1", "sub", 40 * M, { outUid: "a", inUid: "z" }),
    E("g1", "sub", 60 * M, { outUid: "z", inUid: "a" }), // re-entry
    E("g1", "opp_goal", 70 * M, {}),
    E("g1", "corner", 20 * M, {}),
  ],
  g2: [
    E("g2", "pass", M, { uid: "a", toUid: "b", src: "inferred" }),
    E("g2", "pass", 2 * M, { uid: "b", toUid: "c", src: "manual" }),
    E("g2", "pass", 3 * M, { uid: "c" }), // no recipient
    E("g2", "tackle", 5 * M, { uid: "a", src: "manual" }),
    E("g2", "shot_on", 6 * M, { uid: "a" }),
    E("g2", "red", 50 * M, { uid: "d" }),
    E("g2", "opp_shot", 55 * M, {}),
  ],
  g3: [E("g3", "goal", M, { uid: "a" })],
};
const games = [neu, live, old];
const rows = (csv) => csv.trim().split("\r\n");
const parse = (csv) => {
  // Minimal CSV parser (quoted cells with "", commas and newlines).
  const out = []; let row = []; let cur = ""; let q = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (q) { if (ch === '"' && csv[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\r" && csv[i + 1] === "\n") { row.push(cur); out.push(row); row = []; cur = ""; i++; }
    else cur += ch;
  }
  return out;
};
const table = (csv) => { const [h, ...r] = parse(csv); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };

describe("players csv", () => {
  const t = table(playersCsv(games, ebg, P));
  const a = t.find((r) => r["Player ID"] === "a");
  it("finished games only, appearances, starts and exact minutes (re-entry)", () => {
    expect(a.Appearances).toBe("2");
    expect(a.Starts).toBe("2");
    expect(a.Minutes).toBe(String(40 + 20 + 80));
    expect(t.find((r) => r["Player ID"] === "z")).toMatchObject({ Starts: "0", Minutes: "20", Appearances: "1" });
    expect(t.find((r) => r["Player ID"] === "d").Minutes).toBe(String(80 + 50)); // sent off at 50'
    expect(a.Goals).toBe("0"); // the live game's goal is not in
  });
  it("per-80 pooled across games; percentages not scaled; retention labelled as a proxy", () => {
    expect(a["Passes per 80"]).toBe(String(Math.round((3 * 80 / 140) * 10) / 10));
    expect(a["Ball retention % (proxy: passes ÷ (passes + all balls lost))"]).toBe("75");
  });
  it("extended stats count only tracked games and their minutes", () => {
    expect(a.Tackles).toBe("1");
    expect(a["Tackles per 80"]).toBe("1"); // 1 tackle in 80 tracked minutes
    const pr = playerSeasonRows([old], ebg);
    expect(pr.find((r) => r.uid === "a").extGames).toBe(0);
    const onlyOld = table(playersCsv([old], ebg, P)).find((r) => r["Player ID"] === "a");
    expect(onlyOld.Tackles).toBe(NOT_TRACKED);
    expect(onlyOld["Tackles per 80"]).toBe(NOT_TRACKED);
    expect(onlyOld.Passes).toBe("2");
  });
  it("plus/minus and small-sample flag", () => {
    const b = t.find((r) => r["Player ID"] === "b");
    expect(b["Goals for while on"]).toBe("1");
    expect(b["Goals against while on"]).toBe("1");
    expect(b["Plus/minus"]).toBe("0");
    expect(t.find((r) => r["Player ID"] === "z")["Under 80 min (small sample)"]).toBe("yes");
  });
  it("names that look like formulas are neutralised; quotes, commas and newlines survive", () => {
    expect(a.Player).toBe("'=HYPERLINK(\"http://evil\",\"x\")");
    expect(t.find((r) => r["Player ID"] === "b").Player).toBe("O'Neil, \"Sam\"\nJr");
  });
  it("zero-minute player has blank per-80, not zero", () => {
    const t2 = table(playersCsv([game("g9", "2026-12-17", { starters: [], slots: [] })], { g9: [E("g9", "pass", M, { uid: "q", toUid: "r" })] }, {}));
    expect(t2.find((r) => r["Player ID"] === "q")).toMatchObject({ Minutes: "0", "Passes per 80": "", Passes: "1" });
  });
});

describe("team csv", () => {
  const t = table(teamCsv(games, ebg));
  it("one row per finished game, oldest first, plus a pooled season row", () => {
    expect(t.map((r) => r["Game ID"])).toEqual(["g1", "g2", ""]);
    expect(t[0]).toMatchObject({ Result: "D", Score: "1-1", Shots: "3", "Shots on target": "1", "Shots blocked": "1", "Shots off target": "1", Corners: "1", "Possession %": "75", "Ball retention % (proxy: passes ÷ (passes + all balls lost))": "67" });
    expect(t[1]).toMatchObject({ Result: "D", Score: "0-0", "Their shots": "1", "Red cards": "1", "Possession %": "25" });
  });
  it("extended stats are 'not tracked' before 2026-12-15", () => {
    expect(t[0]["Extended stats tracked"]).toBe("no");
    expect(t[0]["Big chances"]).toBe(NOT_TRACKED);
    expect(t[1]["Big chances"]).toBe("0");
    expect(t[2]["Extended stats tracked"]).toBe("1 of 2 games");
  });
  it("season possession pools time, not an average of percentages", () => {
    expect(t[2]["Possession %"]).toBe("50"); // (30+10)/(40+40)
    expect(t[2].Score).toBe("1-1");
  });
});

describe("network csv", () => {
  const t = table(networkCsv(games, ebg, P));
  it("directed pairs with pass and game counts, inferred flagged", () => {
    const ab = t.find((r) => r["Sender ID"] === "a" && r["Receiver ID"] === "b");
    expect(ab).toMatchObject({ Passes: "3", Games: "2", "Inferred from taps": "3" });
    expect(ab.Note).toMatch(/Inferred/);
    expect(t.find((r) => r["Sender ID"] === "b" && r["Receiver ID"] === "a")).toBeUndefined();
    expect(t.at(-1)).toMatchObject({ Passes: "1", Note: "Recipient not recorded" });
  });
});

describe("lineup csv", () => {
  const t = table(lineupCsv(games, ebg, P));
  it("start/sub, spells in mm:ss, minutes, positions, sent off", () => {
    const a = t.find((r) => r["Game ID"] === "g1" && r["Player ID"] === "a");
    expect(a).toMatchObject({ Started: "Start", "On/off spells": "0:00–40:00; 60:00–80:00", Minutes: "60" });
    expect(a.Positions).toContain("P0 0:00–40:00");
    expect(t.find((r) => r["Game ID"] === "g1" && r["Player ID"] === "z")).toMatchObject({ Started: "Sub", "On/off spells": "40:00–60:00", Minutes: "20" });
    expect(t.find((r) => r["Game ID"] === "g2" && r["Player ID"] === "d")).toMatchObject({ "Sent off": "yes", Minutes: "50" });
    expect(a["Clock end"]).toBe("recorded");
  });
  it("legacy game without clock says the end is estimated", () => {
    const t2 = table(lineupCsv([{ id: "L", status: "final", starters: ["a"] }], { L: [{ id: "x", type: "goal", uid: "a", ms: 30 * M }] }, P));
    expect(t2[0]).toMatchObject({ Minutes: "30", "Clock end": "estimated from last event" });
  });
});

describe("events csv", () => {
  it("every event of every game with ids, clock, period, names, spot, how and source", () => {
    const csv = eventsCsv(games, ebg, P);
    const t = table(csv);
    expect(t).toHaveLength(ebg.g1.length + ebg.g2.length + ebg.g3.length);
    const goal = t.find((r) => r.Type === "goal" && r["Game ID"] === "g1");
    expect(goal).toMatchObject({ "Clock ms": String(10 * M), Clock: "10:00", Period: "1st half", "Player ID": "b", "Shot x": "0.5", "Shot y": "0.1", How: "Penalty", Source: "manual" });
    const pass = t.find((r) => r.Type === "pass" && r["Game ID"] === "g1");
    expect(pass).toMatchObject({ Recipient: "O'Neil, \"Sam\"\nJr", Source: "inferred" });
    const sub = t.find((r) => r.Type === "sub");
    expect(sub).toMatchObject({ "Sub off ID": "a", "Sub on ID": "z", "Sub on": "Former player" });
    expect(t.find((r) => r["Game ID"] === "g3")["Game status"]).toBe("live");
  });
  it("review corrections flagged, exclusions listed with the reason", () => {
    const reviews = { g1: { corrections: { [ebg.g1[2].id]: { set: { uid: "c" } } }, excluded: { [ebg.g1[4].id]: "duplicate" } } };
    const t = table(eventsCsv([old], ebg, P, { reviews }));
    expect(t.find((r) => r["Event ID"] === ebg.g1[2].id)).toMatchObject({ "Player ID": "c", Corrected: "yes" });
    expect(t.find((r) => r["Event ID"] === ebg.g1[4].id)).toMatchObject({ Excluded: "duplicate", Order: "" });
  });
  it("missing fields stay blank; empty season is just the header", () => {
    const t = table(eventsCsv([{ id: "L", status: "final" }], { L: [{ id: "x", type: "shot_on" }] }, {}));
    expect(t[0]).toMatchObject({ "Clock ms": "", Clock: "", "Shot x": "", How: "", "Player ID": "" });
    expect(rows(eventsCsv([], {}, {}))).toHaveLength(1);
    expect(rows(playersCsv([], {}, {}))).toHaveLength(1);
    expect(rows(teamCsv([], {}))).toHaveLength(1);
  });
});
