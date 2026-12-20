import { describe, it, expect } from "vitest";
import { assistLinks, onFieldSpells, plusMinus, playerProfile, clockMs, possessionTotals, switchPossession, pausePossession, resumePossession, ballOwner, takeBall, possessionEvents, lastPasserTo, score, minutesPlayed, onFieldNow, playerLines, teamTotals, seasonLines, record } from "./gameStats";

describe("clock and possession", () => {
  it("adds running time", () => {
    expect(clockMs({ running: true, startedAt: 1000, elapsedMs: 5000 }, 4000)).toBe(8000);
    expect(clockMs({ running: false, startedAt: 1000, elapsedMs: 5000 }, 9999)).toBe(5000);
  });
  it("splits possession and switches", () => {
    let p = switchPossession(null, "us", 0);
    p = switchPossession(p, "them", 60_000);
    const t = possessionTotals(p, 80_000);
    expect(t.usMs).toBe(60_000);
    expect(t.themMs).toBe(20_000);
    expect(t.usPct).toBe(75);
    expect(possessionTotals(null).usPct).toBeNull();
  });
});

describe("score, minutes, on field", () => {
  const events = [
    { type: "goal", uid: "a" },
    { type: "opp_goal" },
    { type: "goal", uid: "b" },
    { type: "sub", outUid: "a", inUid: "c", ms: 30 * 60000 },
  ];
  it("scores from events", () => expect(score(events)).toEqual({ us: 2, them: 1 }));
  it("minutes follow subs", () => {
    expect(minutesPlayed(["a", "b"], events, 80 * 60000)).toEqual({ a: 30, b: 80, c: 50 });
  });
  it("on field after subs", () => expect(onFieldNow(["a", "b"], events)).toEqual(["c", "b"]));
});

describe("lines and totals", () => {
  const game = { id: "g1", starters: ["a"], clock: { running: false, elapsedMs: 80 * 60000 }, status: "final" };
  const ev = [
    { type: "goal", uid: "a", ms: 60000, ts: 100 }, { type: "shot_off", uid: "a" }, { type: "shot_on", uid: "a" },
    { type: "assist", uid: "b", ms: 60000, ts: 101 }, { type: "opp_shot" }, { type: "corner" },
  ];
  it("per player", () => {
    const l = playerLines(game, ev);
    expect(l.a).toMatchObject({ goal: 1, shots: 3, shot_on: 2, shot_off: 1, minutes: 80, games: 1 });
    expect(l.b.assist).toBe(1);
  });
  it("team totals", () => {
    expect(teamTotals(game, ev)).toMatchObject({ goals: 1, shots: 3, shotsOn: 2, oppShots: 1, corners: 1 });
  });
  it("season + record", () => {
    const g2 = { ...game, id: "g2" };
    const s = seasonLines([game, g2], { g1: ev, g2: [{ type: "opp_goal" }, { type: "opp_goal" }] });
    expect(s.a.goal).toBe(1);
    expect(s.a.games).toBe(2);
    expect(s.a.minutes).toBe(160);
    expect(record([game, g2], { g1: ev, g2: [{ type: "opp_goal" }] })).toEqual({ w: 1, d: 0, l: 1 });
  });
});

describe("edge cases", () => {
  it("pause/resume keeps possession with the same side", () => {
    let p = switchPossession(null, "them", 0);
    p = pausePossession(p, 10_000);
    expect(p.holder).toBeNull();
    expect(p.resume).toBe("them");
    expect(possessionTotals(p, 999_999).themMs).toBe(10_000); // paused time not counted
    p = resumePossession(p, 50_000);
    expect(p.holder).toBe("them");
    expect(possessionTotals(p, 55_000).themMs).toBe(15_000);
  });
  it("resume with nobody remembered stays off", () => {
    expect(resumePossession({ holder: null, usMs: 5, themMs: 0 }, 10).holder).toBeNull();
  });
  it("player subbed off and back on gets both spells", () => {
    const ev = [
      { type: "sub", outUid: "a", inUid: "c", ms: 20 * 60000 },
      { type: "sub", outUid: "c", inUid: "a", ms: 50 * 60000 },
    ];
    expect(minutesPlayed(["a"], ev, 80 * 60000)).toEqual({ a: 50, c: 30 });
    expect(onFieldNow(["a", "b"], ev)).toEqual(["a", "b"]);
  });
  it("adding a player with no one off", () => {
    const ev = [{ type: "sub", outUid: "__none__", inUid: "z", ms: 10 * 60000 }];
    expect(onFieldNow(["a"], ev)).toEqual(["a", "z"]);
    expect(minutesPlayed(["a"], ev, 40 * 60000)).toEqual({ a: 40, z: 30 });
  });
  it("events without ms / unknown types don't crash", () => {
    const l = playerLines({ starters: [] }, [{ type: "weird", uid: "a" }, { type: "goal", uid: "a" }]);
    expect(l.a.goal).toBe(1);
    expect(score([{ type: "goal" }, {}]).us).toBe(1);
  });
  it("cards and fouls count in team totals", () => {
    const t = teamTotals({}, [{ type: "yellow", uid: "a" }, { type: "red", uid: "a" }, { type: "foul", uid: "b" }]);
    expect([t.yellow, t.red, t.fouls]).toEqual([1, 1, 1]);
    expect(t.possession).toBeNull();
  });
});

describe("tap-to-possess", () => {
  const them = { side: "them", uid: null };
  const joey = { side: "us", uid: "j" };
  const kel = { side: "us", uid: "k" };
  it("won / pass / lost are automatic", () => {
    expect(possessionEvents(them, joey)).toEqual([{ type: "won", uid: "j", prevSide: "them", prevUid: null }]);
    expect(possessionEvents(joey, kel)).toEqual([{ type: "pass", uid: "j", toUid: "k", prevSide: "us", prevUid: "j" }]);
    expect(possessionEvents(kel, them)).toEqual([{ type: "lost", uid: "k", prevSide: "us", prevUid: "k" }]);
  });
  it("no stat for kickoff, same player, or unknown carrier", () => {
    expect(possessionEvents({ side: null }, joey)).toEqual([]);
    expect(possessionEvents(joey, joey)).toEqual([]);
    expect(possessionEvents({ side: "us", uid: null }, joey)).toEqual([]);
    expect(possessionEvents(them, them)).toEqual([]);
  });
  it("takeBall counts time only while running and keeps the carrier", () => {
    let p = takeBall(null, "us", "j", true, 0);
    expect(ballOwner(p)).toEqual({ side: "us", uid: "j" });
    p = takeBall(p, "them", null, true, 30_000);
    expect(possessionTotals(p, 40_000)).toMatchObject({ usMs: 30_000, themMs: 10_000 });
    p = pausePossession(p, 40_000);
    p = takeBall(p, "us", "k", false, 50_000); // tapped during a stoppage
    expect(possessionTotals(p, 90_000)).toMatchObject({ usMs: 30_000, themMs: 10_000 });
    expect(ballOwner(p)).toEqual({ side: "us", uid: "k" });
    p = resumePossession(p, 100_000);
    expect(ballOwner(p)).toEqual({ side: "us", uid: "k" });
    expect(possessionTotals(p, 105_000).usMs).toBe(35_000);
  });
  it("last passer only when the pass was the latest tap", () => {
    const ev = [{ type: "pass", uid: "j", toUid: "k", ts: 2 }, { type: "won", uid: "j", ts: 1 }];
    expect(lastPasserTo(ev, "k")).toBe("j");
    expect(lastPasserTo([...ev, { type: "lost", uid: "k", ts: 3 }], "k")).toBeNull();
    expect(lastPasserTo(ev, "x")).toBeNull();
  });
  it("passes and turnovers count", () => {
    const t = teamTotals({}, [{ type: "pass", uid: "j", toUid: "k" }, { type: "lost", uid: "k" }]);
    expect([t.passes, t.turnovers]).toEqual([1, 1]);
    expect(playerLines({}, [{ type: "pass", uid: "j", toUid: "k" }]).j.pass).toBe(1);
  });
});

describe("player profile (My Stats)", () => {
  const g1 = { id: "g1", date: "2026-11-01", starters: ["a", "b"], clock: { elapsedMs: 80 * 60000 }, status: "final" };
  const g2 = { id: "g2", date: "2026-11-08", starters: ["b"], clock: { elapsedMs: 80 * 60000 }, status: "final" };
  const ev = {
    g1: [
      { type: "goal", uid: "a", ms: 10 * 60000, x: 0.5, y: 0.2, ts: 1 },
      { type: "pass", uid: "b", toUid: "a", ms: 20 * 60000, ts: 2 },
      { type: "shot_off", uid: "a", ms: 21 * 60000, ts: 3 },
      { type: "opp_goal", ms: 50 * 60000, ts: 4 },
      { type: "sub", outUid: "a", inUid: "c", ms: 40 * 60000, ts: 5 },
      { type: "lost", uid: "a", ms: 30 * 60000, ts: 6 },
      { type: "pass", uid: "a", toUid: "b", ms: 31 * 60000, ts: 7 },
    ],
    g2: [{ type: "sub", outUid: "b", inUid: "a", ms: 60 * 60000 }, { type: "goal", uid: "a", ms: 70 * 60000 }],
  };
  it("totals, starts, minutes, plus/minus", () => {
    const pr = playerProfile("a", [g1, g2], ev);
    expect(pr.totals).toMatchObject({ games: 2, starts: 1, minutes: 60, goal: 2, shots: 3, pass: 1, lost: 1, received: 1 });
    expect(pr.totals.gf).toBe(2); // goal at 10' (on) + goal at 70' in g2 (on from 60')
    expect(pr.totals.ga).toBe(0); // opp goal at 50' — already subbed off at 40'
    expect(pr.log[0].game.id).toBe("g2"); // newest first
    expect(pr.shots).toHaveLength(1); // only shots with a spot
  });
  it("rates", () => {
    const pr = playerProfile("a", [g1, g2], ev);
    expect(pr.rates.conversion).toBe(67);
    expect(pr.rates.passCompletion).toBe(50);
    expect(pr.rates.goalsPer80).toBe(2.7);
    expect(pr.passFrom[0]).toEqual({ uid: "b", n: 1 });
    expect(pr.passTo[0]).toEqual({ uid: "b", n: 1 });
  });
  it("player with no games", () => {
    const pr = playerProfile("zz", [g1], ev);
    expect(pr.totals.games).toBe(0);
    expect(pr.rates.conversion).toBeNull();
  });
  it("on-field spells", () => {
    expect(onFieldSpells(["a"], ev.g1, 80 * 60000, "a")).toEqual([[0, 40 * 60000]]);
    expect(onFieldSpells(["b"], ev.g2, 80 * 60000, "a")).toEqual([[60 * 60000, 80 * 60000]]);
    expect(plusMinus(g1, ev.g1, "c")).toEqual({ gf: 0, ga: 1, diff: -1 });
  });
});

describe("possession by half is recorded automatically", () => {
  it("splits time into the half being played", () => {
    let p = takeBall({ half: 1 }, "us", "j", true, 0);
    p = takeBall(p, "them", null, true, 30_000);           // 30s us in half 1
    p = { ...switchPossession(p, null, 40_000), half: 2 }; // 10s them, then halftime
    p = takeBall(p, "us", "k", true, 100_000);
    p = switchPossession(p, null, 120_000);                // 20s us in half 2
    expect(p.byHalf).toEqual({ 1: { us: 30_000, them: 10_000 }, 2: { us: 20_000, them: 0 } });
  });
});

describe("applyAliases (not-yet-joined players)", () => {
  it("re-points stand-in ids to the joined account everywhere", async () => {
    const { applyAliases, playerLines } = await import("./gameStats.js");
    const games = Object.assign([{ id: "g", starters: ["sheet:Brannen Marks", "u2"], roster: { "sheet:Brannen Marks": { name: "Brannen Marks" } } }], { loading: false });
    const events = [
      { id: "1", gameId: "g", type: "goal", uid: "sheet:Brannen Marks", ms: 1000 },
      { id: "2", gameId: "g", type: "pass", uid: "u2", toUid: "sheet:Brannen Marks", ms: 2000 },
      { id: "3", gameId: "g", type: "sub", outUid: "sheet:Brannen Marks", inUid: "u3", ms: 3000 },
    ];
    const { games: g, events: e } = applyAliases(games, events, { "sheet:Brannen Marks": "u1" });
    expect(g[0].starters).toEqual(["u1", "u2"]);
    expect(Object.keys(g[0].roster)).toEqual(["u1"]);
    expect(e.map((x) => [x.uid, x.toUid, x.outUid])).toEqual([["u1", undefined, undefined], ["u2", "u1", undefined], [undefined, undefined, "u1"]]);
    expect(playerLines(g[0], e).u1.goal).toBe(1);
  });
  it("is a no-op without aliases and keeps the loading flag", async () => {
    const { applyAliases } = await import("./gameStats.js");
    const games = Object.assign([], { loading: true });
    expect(applyAliases(games, [], {}).games.loading).toBe(true);
    expect(applyAliases(games, [], { a: "b" }).games.loading).toBe(true);
  });
});

describe("trackerStatus (one tracker at a time)", () => {
  it("free / mine / other, and a stale hold is free", async () => {
    const { trackerStatus, TRACKER_STALE_MS } = await import("./gameStats.js");
    const now = 1_000_000;
    expect(trackerStatus(null, "a", now)).toBe("free");
    expect(trackerStatus({ uid: "a", at: now - 1000 }, "a", now)).toBe("mine");
    expect(trackerStatus({ uid: "b", at: now - 1000 }, "a", now)).toBe("other");
    expect(trackerStatus({ uid: "b", at: now - TRACKER_STALE_MS - 1 }, "a", now)).toBe("free");
  });
});

describe("applyAliases covers formation spots and position fixes", () => {
  it("re-points slots and shape assignments", async () => {
    const { applyAliases } = await import("./gameStats.js");
    const games = [{ id: "g", starters: ["sheet:Joey"], slots: [{ id: "st", uid: "sheet:Joey" }, { id: "cm", uid: "u2" }] }];
    const events = [{ id: "s", gameId: "g", type: "shape", ms: 1, assign: { st: "sheet:Joey", cm: "u2" } }];
    const out = applyAliases(games, events, { "sheet:Joey": "u1" });
    expect(out.games[0].slots.map((s) => s.uid)).toEqual(["u1", "u2"]);
    expect(out.events[0].assign).toEqual({ st: "u1", cm: "u2" });
  });
});

import { goalHow, shootoutScore, pensText, oppShotMarks, teamTotals as tt, score as sc2 } from "./gameStats";
import { scorers as sc3 } from "./gameExport";
import { buildPublicGame as bpg, feedText as ft, publicGameSummary as pgs } from "./gamecast";
describe("goal types, own goals, shootouts, opponent shot spots", () => {
  const ev = [
    { id: "1", type: "goal", uid: "a", how: "pen", ms: 60000, ts: 1 },
    { id: "2", type: "goal", how: "own", ms: 120000, ts: 2 },
    { id: "3", type: "opp_goal", how: "corner", x: 0.5, y: 0.1, ms: 180000, ts: 3 },
    { id: "4", type: "save", uid: "k", x: 0.4, y: 0.3, ms: 200000, ts: 4 },
    { id: "5", type: "opp_shot", ms: 210000, ts: 5 },
    { id: "6", type: "goal", uid: "a", ms: 220000, ts: 6 },
  ];
  it("counts goals by type, old goals as not tagged", () => {
    const h = goalHow(ev);
    expect(h.for).toMatchObject({ pen: 1, own: 1, unknown: 1, total: 3 });
    expect(h.against).toMatchObject({ corner: 1, total: 1 });
  });
  it("an own goal scores but is not a shot or a player's goal", () => {
    expect(sc2(ev)).toEqual({ us: 3, them: 1 });
    expect(tt({}, ev).shots).toBe(2);
    expect(sc3(ev, { a: { name: "Al" } }).map((g) => g.name)).toEqual(["Al", "Own goal", "Al"]);
  });
  it("maps opponent shots that have a spot", () => {
    expect(oppShotMarks(ev).map((m) => m.type)).toEqual(["goal", "shot_on"]);
  });
  it("shootout tally and the public copy", () => {
    const game = { status: "final", shootout: { kicks: [{ s: "us", ok: true }, { s: "them", ok: false }, { s: "us", ok: true }] }, clock: { half: 4 } };
    expect(shootoutScore(game)).toMatchObject({ us: 2, them: 0 });
    expect(pensText(game)).toBe("PK 2–0");
    expect(pensText({})).toBe("");
    const pub = bpg(game, ev, () => ({ name: "Al", num: "9" }), 0);
    expect(pub.pens).toEqual({ us: 2, them: 0 });
    expect(pub.clock.half).toBe(4);
    expect(pgs(pub).pens).toEqual({ us: 2, them: 0 });
    const texts = pub.feed.map((r) => ft(r, "Opp"));
    expect(texts[0]).toBe("GOAL! #9 Al (penalty)");
    expect(texts[1]).toBe("GOAL for Brophy — own goal");
    expect(texts[2]).toBe("Goal for Opp (from a corner)");
  });
});

describe("shootout decides a level game", () => {
  it("W / L / D with and without a shootout", async () => {
    const { gameResult, record: rec } = await import("./gameStats");
    const won = { id: "a", status: "final", shootout: { kicks: [{ s: "us", ok: true }, { s: "them", ok: false }] } };
    const lost = { id: "b", status: "final", shootout: { kicks: [{ s: "us", ok: false }, { s: "them", ok: true }] } };
    expect(gameResult({ us: 1, them: 1 }, won)).toBe("W");
    expect(gameResult({ us: 1, them: 1 }, lost)).toBe("L");
    expect(gameResult({ us: 1, them: 1 }, { id: "c" })).toBe("D");
    expect(gameResult({ us: 2, them: 1 }, lost)).toBe("W");
    expect(rec([won, lost, { id: "c", status: "final" }], {})).toEqual({ w: 1, d: 1, l: 1 });
  });
});

describe("opponent fouls and cards", () => {
  it("count on their side only", async () => {
    const { teamTotals: tot } = await import("./gameStats");
    const t = tot({}, [{ type: "opp_foul" }, { type: "opp_foul" }, { type: "opp_yellow" }, { type: "opp_red" }, { type: "foul", uid: "u" }]);
    expect(t).toMatchObject({ fouls: 1, yellow: 0, red: 0, oppFouls: 2, oppYellow: 1, oppRed: 1 });
  });
});

describe("new logging taps", () => {
  it("player lines and team totals count them", () => {
    const game = { starters: ["a"], clock: { elapsedMs: 80 * 60000 } };
    const ev = [
      { type: "shot_blocked", uid: "a", ms: 60000 }, { type: "big_chance", uid: "a", ms: 120000 },
      { type: "tackle", uid: "a", ms: 180000 }, { type: "aerial_won", uid: "a", ms: 240000 },
      { type: "opp_save", ms: 300000 }, { type: "opp_pass", ms: 360000 },
    ];
    const l = playerLines(game, ev).a;
    expect(l).toMatchObject({ shots: 1, shot_blocked: 1, big_chance: 1, tackle: 1, aerial_won: 1 });
    const t = teamTotals(game, ev);
    expect(t).toMatchObject({ shots: 2, shotsOn: 1, bigChances: 1, oppSaves: 1, oppPasses: 1 });
  });
});

describe("audit fixes 2026-12-18", () => {
  it("a clock left running stops counting at the longest possible game", async () => {
    const { MAX_GAME_MS, isAbandoned } = await import("./gameStats");
    const c = { running: true, startedAt: 1, elapsedMs: 0 };
    expect(clockMs(c, 3 * 24 * 3600000)).toBe(MAX_GAME_MS);
    expect(clockMs(c, 30 * 60000 + 1)).toBe(30 * 60000);
    expect(isAbandoned({ status: "live", date: "2026-12-01", clock: c }, "2026-12-02", 1000)).toBe(true);
    expect(isAbandoned({ status: "live", date: "2026-12-02", clock: c }, "2026-12-02", 1000)).toBe(false);
    expect(isAbandoned({ status: "final", date: "2026-12-01" }, "2026-12-02")).toBe(false);
    const p = possessionTotals({ holder: "us", since: 1, usMs: 0, themMs: 0 }, 5 * 24 * 3600000);
    expect(p.usMs).toBe(MAX_GAME_MS);
  });
  it("a saved shot already logged as a shot on target isn't counted twice", () => {
    const logged = teamTotals({}, [{ type: "shot_on", uid: "a", ms: 60000, ts: 100 }, { type: "opp_save", ms: 62000, ts: 3000 }]);
    expect(logged.shots).toBe(1);
    expect(logged.shotsOn).toBe(1);
    expect(logged.oppSaves).toBe(1);
    const saveOnly = teamTotals({}, [{ type: "opp_save", ms: 62000, ts: 3000 }]);
    expect(saveOnly.shotsOn).toBe(1);
    const later = teamTotals({}, [{ type: "shot_on", uid: "a", ms: 60000, ts: 100 }, { type: "opp_save", ms: 900000, ts: 900000 }]);
    expect(later.shotsOn).toBe(2);
  });
  it("a goal at the exact moment of a sub belongs to the player going off", () => {
    const game = { starters: ["a"], clock: { running: false, elapsedMs: 80 * 60000 } };
    const ev = [{ type: "opp_goal", ms: 600000 }, { type: "sub", outUid: "a", inUid: "b", ms: 600000 }];
    expect(plusMinus(game, ev, "a").ga).toBe(1);
    expect(plusMinus(game, ev, "b").ga).toBe(0);
  });
});

describe("audit fixes 2026-12-19", () => {
  it("two logged shots on target then two keeper saves are two shots, not three", () => {
    const t = teamTotals({}, [
      { type: "shot_on", uid: "a", ms: 60000, ts: 1000 },
      { type: "shot_on", uid: "b", ms: 62000, ts: 3000 },
      { type: "opp_save", ms: 63000, ts: 4000 },
      { type: "opp_save", ms: 64000, ts: 5000 },
    ]);
    expect(t.shots).toBe(2);
    expect(t.shotsOn).toBe(2);
    expect(t.oppSaves).toBe(2);
  });
  it("an own goal we put in our net is not an opponent shot on the shot map", async () => {
    const { oppShotMarks: marks } = await import("./gameStats");
    const ev = [
      { id: "1", type: "opp_goal", how: "own", x: 0.5, y: 0.05, ms: 60000 },
      { id: "2", type: "opp_goal", x: 0.4, y: 0.2, ms: 120000 },
    ];
    expect(marks(ev).map((m) => m.id)).toEqual(["2"]);
  });
  it("the per-half possession split stops counting at the longest possible game", async () => {
    const { MAX_GAME_MS } = await import("./gameStats");
    const p = switchPossession({ holder: "us", since: 0, usMs: 0, themMs: 0, half: 1 }, "them", 3 * 24 * 3600000);
    expect(p.byHalf["1"].us).toBe(MAX_GAME_MS);
    expect(p.usMs).toBe(MAX_GAME_MS);
  });
});

describe("audit follow-ups 2026-12-19", () => {
  const g = { id: "g", date: "2026-11-01", status: "final", starters: ["f", "k"], clock: { elapsedMs: 80 * 60000 },
    slots: [{ id: "gk", group: "GK", uid: "k" }, { id: "s0", group: "DEF", uid: "f" }] };
  const ev = { g: [{ type: "save", uid: "f", ms: 60000 }, { type: "shot_on", uid: "f", ms: 120000 }, { type: "save", uid: "k", ms: 180000 }, { type: "opp_goal", ms: 240000 }] };
  it("a field player with a stray save isn't a keeper; the player in the GK spot is", () => {
    expect(playerProfile("f", [g], ev).totals.oppGoalsWhileKeeping).toBe(0);
    expect(playerProfile("k", [g], ev).totals.oppGoalsWhileKeeping).toBe(1);
    expect(playerProfile("k", [g], ev).rates.savePct).toBe(50);
  });
  it("without a formation, 2+ saves and no field stats mark the keeper", () => {
    const g2 = { ...g, slots: undefined };
    const ev2 = { g: [{ type: "save", uid: "k", ms: 60000 }, { type: "save", uid: "k", ms: 70000 }, { type: "save", uid: "f", ms: 80000 }, { type: "opp_goal", ms: 240000 }] };
    expect(playerProfile("k", [g2], ev2).totals.oppGoalsWhileKeeping).toBe(1);
    expect(playerProfile("f", [g2], ev2).totals.oppGoalsWhileKeeping).toBe(0);
  });
});

// ── Phase 1 audit fixes (A3, A4, A5, A8, A11, A12) ─────────────────────────
describe("audit fixes 2026-12-20 (gameStats)", () => {
  const S = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "gk"];
  const fin = (extra = {}) => ({ id: "g1", status: "final", starters: S, clock: { running: false, elapsedMs: 80 * 60000, half: 2 }, possession: null, ...extra });
  const A = (type, ms, x = {}) => ({ gameId: "g1", type, ms, ts: 1e12 + ms, half: ms >= 40 * 60000 ? 2 : 1, ...x });

  it("A3 a sub of a bench player doesn't leave 12 on the field", () => {
    expect(onFieldNow(S, [A("sub", 10 * 60000, { outUid: "bench1", inUid: "bench2" })])).toHaveLength(11);
  });
  it("A3 a red-carded player can't be replaced, and can't come back", () => {
    const ev = [A("red", 10 * 60000, { uid: "a" }), A("sub", 20 * 60000, { outUid: "a", inUid: "z" }), A("sub", 30 * 60000, { outUid: "b", inUid: "a" })];
    const on = onFieldNow(S, ev);
    expect(on).toHaveLength(10);
    expect(on).not.toContain("a"); expect(on).not.toContain("z");
    expect(on).toContain("b"); // the re-entry sub was ignored, so b stayed on
    const m = minutesPlayed(S, ev, 80 * 60000);
    expect(m.a).toBe(10); expect(m.z).toBeUndefined();
  });
  it("A3 never more than 11: an extra player with no one going off is ignored", () => {
    expect(onFieldNow(S, [A("sub", 5 * 60000, { outUid: "__none__", inUid: "z" })])).toHaveLength(11);
    expect(onFieldNow(S.slice(0, 10), [A("sub", 5 * 60000, { outUid: "__none__", inUid: "z" })])).toHaveLength(11);
  });
  it("A3 a sub keeps the replaced player's place in the list; re-entry works", () => {
    const ev = [A("sub", 10 * 60000, { outUid: "a", inUid: "z" }), A("sub", 50 * 60000, { outUid: "z", inUid: "a" })];
    expect(onFieldNow(S, ev)[0]).toBe("a");
    expect(minutesPlayed(S, ev, 80 * 60000)).toMatchObject({ a: 40, z: 40 });
    expect(onFieldSpells(S, ev, 80 * 60000, "a")).toEqual([[0, 10 * 60000], [50 * 60000, 80 * 60000]]);
  });
  it("A11 minutes are clamped to [0, end]: negative ms and subs after the whistle", () => {
    const m = minutesPlayed(S, [A("sub", -5 * 60000, { outUid: "a", inUid: "z" }), A("sub", 95 * 60000, { outUid: "b", inUid: "y" })], 80 * 60000);
    expect(m.a).toBe(0); expect(m.z).toBe(80);
    expect(m.b).toBe(80); expect(m.y).toBe(0);
  });
  it("A4 an assist counts only with its goal", () => {
    expect(playerLines(fin(), [A("assist", 5 * 60000, { uid: "b" })]).b.assist).toBe(0);
    const goal = A("goal", 5 * 60000, { uid: "a" });
    expect(playerLines(fin(), [goal, { ...A("assist", 5 * 60000, { uid: "b" }), ts: goal.ts + 1 }]).b.assist).toBe(1); // tracker pairing
    expect(playerLines(fin(), [goal, A("assist", 5 * 60000 + 4000, { uid: "b" })]).b.assist).toBe(1);                   // tapped within 5 s
    expect(playerLines(fin(), [goal, A("assist", 5 * 60000 + 6000, { uid: "b" })]).b.assist).toBe(0);                   // too far
    expect(playerLines(fin(), [goal, A("assist", 5 * 60000, { uid: "a" })]).a.assist).toBe(0);                          // own assist
    const two = [goal, A("assist", 5 * 60000 + 1000, { uid: "b" }), A("assist", 5 * 60000 + 2000, { uid: "c" })];
    expect(assistLinks(two).linked.size).toBe(1); // one assist per goal
  });
  it("A5 team shots = player shots + unattributed shots (an unpaired keeper save is our shot, shooter unknown)", () => {
    const ev = [A("opp_save", 5 * 60000), A("shot_on", 20 * 60000, { uid: "a" }), A("opp_save", 20 * 60000 + 3000), A("goal", 30 * 60000), A("goal", 31 * 60000, { how: "own" })];
    const t = teamTotals(fin(), ev);
    const sum = Object.values(playerLines(fin(), ev)).reduce((n, l) => n + l.shots, 0);
    expect(t.unattributedShots).toBe(2); // the unpaired save + the goal with no scorer
    expect(t.shots).toBe(sum + t.unattributedShots);
    expect(t.shots).toBe(3);
  });
  it("A8 season lines leave out live and abandoned games", () => {
    const now = Date.now();
    const live = { id: "g2", status: "live", starters: S, clock: { running: true, startedAt: now - 3 * 86400000, elapsedMs: 0 } };
    expect(seasonLines([fin(), live], { g1: [], g2: [] }, now).a.minutes).toBe(80);
    expect(playerProfile("a", [fin(), live], { g1: [], g2: [] }, now).totals.games).toBe(1);
  });
  it("A11 a goal after the final whistle still counts in the score (validation reports it)", () => {
    expect(score([A("goal", 95 * 60000, { uid: "a" })]).us).toBe(1);
  });
  it("A12 duplicate taps are never removed by the stats (validation flags them)", () => {
    expect(score([A("goal", 600000, { uid: "a" }), A("goal", 601000, { uid: "a" })]).us).toBe(2);
  });
  it("own goals are goals but not shots; the profile shot map skips them", () => {
    const l = playerLines(fin(), [A("goal", 60000, { uid: "a", how: "own" })]).a;
    expect(l.goal).toBe(1); expect(l.shots).toBe(0); expect(l.shot_on).toBe(0);
  });
  it("retention keeps its math under an honest name", () => {
    const p = playerProfile("a", [fin()], { g1: [A("pass", 1000, { uid: "a", toUid: "b" }), A("lost", 2000, { uid: "a" })] });
    expect(p.rates.retention).toBe(50); expect(p.rates.passCompletion).toBe(50);
  });
});
