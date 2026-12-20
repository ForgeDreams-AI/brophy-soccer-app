import { describe, it, expect } from "vitest";
import { buildSeasonExport, buildGameExport, parseSeasonExport, seasonExportFile, plain, EVENT_DROP, ExportCountError } from "./seasonExport";
import { playerLines, teamTotals } from "../gameStats";

const M = 60000;
const S = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "gk"];
const P = Object.fromEntries([...S, "z"].map((u) => [u, { id: u, name: `Player ${u}`, email: `${u}@x.com`, photoURL: "http://x", number: u === "a" ? 9 : undefined, position: u === "gk" ? "GK" : undefined }]));
const baseGame = (id, date, x = {}) => ({
  id, teamId: "t1", date, opponent: `Opp ${id}`, homeAway: "home", status: "final", formation: "4-3-3",
  slots: S.map((u, i) => ({ id: `s${i}`, uid: u, label: u === "gk" ? "GK" : `P${i}`, group: u === "gk" ? "GK" : "MID" })),
  roster: Object.fromEntries(S.map((u) => [u, { name: `Player ${u}`, initials: u.toUpperCase() }])),
  starters: S, clock: { running: false, startedAt: null, elapsedMs: 80 * M, half: 2 },
  possession: { holder: null, since: null, usMs: 30 * M, themMs: 20 * M, byHalf: { 1: { us: 15 * M, them: 10 * M } }, half: 2 },
  tracker: { uid: "op1", name: "Operator", at: 1 }, createdBy: "op1", createdByName: "Operator", createdAt: { toDate: () => new Date(0) }, shareId: "pub123",
  ...x,
});
let n = 0;
const E = (gid, type, ms, x = {}) => ({ id: `e${++n}`, gameId: gid, teamId: "t1", type, ms, half: ms >= 40 * M ? 2 : 1, ts: 1e12 + ms + n, by: "op1", byName: "Operator", createdAt: { toDate: () => new Date(1e12) }, ...x });

function season() {
  n = 0;
  const g1 = baseGame("g1", "2026-11-20");
  const g2 = baseGame("g2", "2026-12-16", { shootout: { kicks: [{ s: "us", ok: true }, { s: "them", ok: false }] } });
  const legacy = { id: "g0", date: "2026-10-01", opponent: "Old", status: "final", starters: ["a", "b"] }; // no clock, slots, possession
  const ebg = {
    g1: [
      E("g1", "pass", 60000, { uid: "a", toUid: "b", prevSide: "us", prevUid: "a" }),
      E("g1", "goal", 12 * M, { uid: "b", x: 0.5, y: 0.1, how: "open" }),
      E("g1", "assist", 12 * M, { uid: "a" }),
      E("g1", "sub", 50 * M, { outUid: "a", inUid: "z", slotId: "s0" }),
      E("g1", "opp_goal", 60 * M, { how: "pen" }),
      E("g1", "lost", 61 * M, { uid: "b", prevSide: "us", prevUid: "b" }),
      E("g1", "shot_off", 70 * M, { uid: "c" }),
    ],
    g2: [
      E("g2", "shot_blocked", 5 * M, { uid: "c", x: 0.3, y: 0.2, src: "manual", act: "tap", seq: 1, v: 2 }),
      E("g2", "tackle", 6 * M, { uid: "d", src: "manual", v: 2 }),
      E("g2", "goal", 30 * M, { uid: "c", x: 0.4, y: 0.05 }),
      E("g2", "opp_goal", 70 * M, {}),
      E("g2", "red", 75 * M, { uid: "e" }),
      E("g2", "shape", 41 * M, { assign: { s1: "b" } }),
    ],
    g0: [{ id: "old1", gameId: "g0", type: "goal", uid: "a", ts: 5 }, { id: "old2", type: "shot_on", uid: "b" }],
  };
  const reviews = { g2: { corrections: { e10: { set: { uid: "f" } } }, excluded: {}, reviewedBy: "coach1", added: [{ id: "r1", type: "shot_off", ms: 50 * M, uid: "g", by: "coach1" }] } };
  return { games: [g2, legacy, g1], ebg, reviews };
}

const stripOperator = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !EVENT_DROP.has(k)));

describe("season export", () => {
  const { games, ebg, reviews } = season();
  const exp = buildSeasonExport({ team: { id: "t1", name: "ACP" }, season: "2026-27", games, eventsByGame: ebg, reviews, playerById: P, exportedAt: "2026-12-20T00:00:00.000Z" });

  it("is versioned with team, season, games oldest first and a count summary", () => {
    expect(exp).toMatchObject({ format: "brophy-season", version: 1, season: "2026-27", team: { id: "t1", name: "ACP" }, exportedAt: "2026-12-20T00:00:00.000Z" });
    expect(exp.engineVersion).toBeTruthy();
    expect(exp.games.map((g) => g.id)).toEqual(["g0", "g1", "g2"]);
    expect(exp.summary).toMatchObject({ games: 3, events: 15, perGame: { g0: 2, g1: 7, g2: 6 } });
    expect(exp.summary.byType.goal).toBe(3);
  });

  it("carries no operator identity, contact details or share links", () => {
    const text = JSON.stringify(exp);
    for (const bad of ["op1", "Operator", "coach1", "@x.com", "photoURL", "pub123", "createdBy", "tracker", "byName"]) expect(text).not.toContain(bad);
    expect(exp.players.find((p) => p.id === "a")).toEqual({ id: "a", name: "Player a", number: 9 });
    expect(exp.players.find((p) => p.id === "gk")).toEqual({ id: "gk", name: "Player gk", position: "GK" });
  });

  it("keeps events in clock order with every analysis field, and missing fields missing", () => {
    const g2 = exp.games.find((g) => g.id === "g2");
    expect(g2.events.map((e) => e.type)).toEqual(["shot_blocked", "tackle", "goal", "shape", "opp_goal", "red"]);
    expect(g2.events[0]).toEqual({ id: "e8", type: "shot_blocked", ms: 5 * M, half: 1, ts: g2.events[0].ts, uid: "c", x: 0.3, y: 0.2, src: "manual", act: "tap", seq: 1, v: 2 });
    const legacy = exp.games.find((g) => g.id === "g0");
    expect(legacy).not.toHaveProperty("clock");
    expect(legacy).not.toHaveProperty("slots");
    expect(legacy.events.find((e) => e.id === "old1")).toEqual({ id: "old1", type: "goal", uid: "a", ts: 5 });
    expect(legacy.events.find((e) => e.id === "old2")).toEqual({ id: "old2", type: "shot_on", uid: "b" });
    expect(legacy.quality.clockPrecision).toBe("partial");
    expect(legacy.quality.endKnown).toBe(false);
  });

  it("derives score, shootout, periods, line-up and quality; review overlay without reviewer", () => {
    const g2 = exp.games.find((g) => g.id === "g2");
    expect(g2.derived.score).toEqual({ us: 1, them: 1, pens: { us: 1, them: 0, kicks: 2 }, result: "W" });
    expect(g2.derived.periods.map((p) => p.period)).toEqual([1, 2]);
    expect(g2.derived.lineup.sentOff).toEqual(["e"]);
    expect(g2.review).toMatchObject({ corrections: { e10: { set: { uid: "f" } } }, added: [{ id: "r1", type: "shot_off", uid: "g" }] });
    expect(g2.review).not.toHaveProperty("reviewedBy");
    expect(g2.review.added[0]).not.toHaveProperty("by");
    expect(g2.quality.extendedTracking).toBe(true);
    expect(exp.games.find((g) => g.id === "g1").quality.extendedTracking).toBe(false);
    expect(g2.quality.coverage.spots).toEqual({ mapped: 2, total: 4 });
  });

  it("adds an optional validator's summary and survives a throwing validator", () => {
    const v = buildSeasonExport({ games: [games[2]], eventsByGame: ebg, validate: (norm) => ({ warnings: norm.events.length }) });
    expect(v.games[0].quality.validation).toEqual({ warnings: 7 });
    const bad = buildSeasonExport({ games: [games[2]], eventsByGame: ebg, validate: () => { throw new Error("boom"); } });
    expect(bad.games[0].quality.validation).toEqual({ error: "boom" });
  });

  it("round-trips through JSON text: same games, events and analysis", () => {
    const back = parseSeasonExport(JSON.stringify(exp));
    expect(back.games).toHaveLength(3);
    for (const g of games) {
      const orig = [...ebg[g.id]].map(stripOperator);
      const got = back.eventsByGame[g.id];
      const byId = Object.fromEntries(got.map((e) => [e.id, e]));
      expect(got).toHaveLength(orig.length);
      for (const e of orig) {
        expect(byId[e.id]).toMatchObject({ gameId: g.id, teamId: "t1" });
        expect(stripOperator(byId[e.id])).toEqual(e);
      }
      const og = back.games.find((x) => x.id === g.id);
      for (const k of ["date", "opponent", "starters", "slots", "clock", "possession", "shootout", "roster", "formation", "status", "homeAway"]) expect(og[k]).toEqual(g[k]);
      expect(og).not.toHaveProperty("tracker");
      // Same analysis before and after.
      expect(playerLines(og, got, 0)).toEqual(playerLines(g, ebg[g.id], 0));
      expect(teamTotals(og, got, 0)).toEqual(teamTotals(g, ebg[g.id], 0));
    }
    expect(back.reviews.g2.corrections).toEqual(reviews.g2.corrections);
    expect(back.players).toEqual(exp.players);
  });

  it("an export of the import is identical (stable)", () => {
    const back = parseSeasonExport(exp);
    const again = buildSeasonExport({ team: { id: "t1", name: "ACP" }, season: "2026-27", games: back.games, eventsByGame: back.eventsByGame, reviews: back.reviews, playerById: Object.fromEntries(back.players.map((p) => [p.id, p])), exportedAt: exp.exportedAt });
    expect(again).toEqual(exp);
  });

  it("refuses a file whose counts don't match its summary, and other formats", () => {
    const tampered = JSON.parse(JSON.stringify(exp));
    tampered.games[1].events.pop();
    expect(() => parseSeasonExport(tampered)).toThrow(ExportCountError);
    const retyped = JSON.parse(JSON.stringify(exp));
    retyped.games[1].events[0].type = "goal";
    expect(() => parseSeasonExport(retyped)).toThrow(/counts/);
    expect(() => parseSeasonExport({ format: "other" })).toThrow();
    expect(() => parseSeasonExport({ ...exp, version: 99 })).toThrow(/newer/);
  });

  it("only exports a game's own events (stray events from another game are not counted)", () => {
    const e = buildSeasonExport({ games: [games[2]], eventsByGame: { g1: [...ebg.g1, { id: "x", gameId: "g2", type: "goal" }] } });
    expect(e.summary.events).toBe(7);
  });

  it("empty season", () => {
    const e = buildSeasonExport({ team: { id: "t1" } });
    expect(e.summary).toEqual({ games: 0, events: 0, byType: {}, perGame: {} });
    expect(parseSeasonExport(e).games).toEqual([]);
  });
});

describe("single-game export", () => {
  it("has the same game shape and round-trips", () => {
    const { games, ebg } = season();
    const g = buildGameExport({ team: { id: "t1" }, game: games[2], events: ebg.g1, playerById: P, exportedAt: "x" });
    expect(g.format).toBe("brophy-game");
    expect(g).not.toHaveProperty("games");
    expect(g.game.id).toBe("g1");
    const back = parseSeasonExport(JSON.stringify(g));
    expect(back.eventsByGame.g1).toHaveLength(7);
    expect(playerLines(back.games[0], back.eventsByGame.g1, 0)).toEqual(playerLines(games[2], ebg.g1, 0));
  });
});

describe("helpers", () => {
  it("plain() turns timestamps into ISO and drops functions", () => {
    expect(plain({ a: new Date(0), b: { toDate: () => new Date(0) }, c: () => 1, d: [undefined, 1] })).toEqual({ a: "1970-01-01T00:00:00.000Z", b: "1970-01-01T00:00:00.000Z", d: [null, 1] });
  });
  it("file helper names the file and returns JSON", () => {
    const { games, ebg } = season();
    const f = seasonExportFile({ team: { id: "t1", name: "Brophy ACP" }, season: "2026-27", games, eventsByGame: ebg });
    expect(f.filename).toBe("Brophy-ACP-2026-27-export.json");
    expect(JSON.parse(f.json).summary.games).toBe(3);
  });
});

describe("large season", () => {
  it("20 games × 1,000 events builds and parses in under a second", () => {
    const types = ["pass", "pass", "pass", "won", "lost", "shot_on", "shot_off", "tackle", "foul", "corner"];
    const games = []; const ebg = {};
    for (let g = 0; g < 20; g++) {
      const id = `G${g}`;
      games.push(baseGame(id, `2026-${String(9 + Math.floor(g / 5)).padStart(2, "0")}-${String(1 + g).padStart(2, "0")}`));
      ebg[id] = Array.from({ length: 1000 }, (_, i) => {
        const type = types[i % types.length];
        const uid = S[i % 10];
        return { id: `${id}-${i}`, gameId: id, type, ms: i * 4800, half: i < 500 ? 1 : 2, ts: 1e12 + i, uid, ...(type === "pass" ? { toUid: S[(i + 1) % 10] } : {}) };
      });
    }
    const t0 = performance.now();
    const exp = buildSeasonExport({ team: { id: "t1" }, games, eventsByGame: ebg, playerById: P });
    const back = parseSeasonExport(JSON.stringify(exp));
    const dt = performance.now() - t0;
    expect(exp.summary.events).toBe(20000);
    expect(back.eventsByGame.G7).toHaveLength(1000);
    expect(dt).toBeLessThan(1000);
  });
});
