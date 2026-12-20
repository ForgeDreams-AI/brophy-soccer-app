import { describe, it, expect } from "vitest";
import {
  shotZone, shotZones, shotSources, chains, passCompletion, passNetwork, turnoverDamage, regainValue,
  possessionByHalf, goalsByPeriod, firstGoalImpact, scoreStates, pairPlusMinus, startRecords, subImpact,
  minutesLoad, teamSeason, bestXI, momentum, playerRatings, topRated, statSections, periodIndex, KEEPER_CLEAN_SHEET_MIN,
  eventsForHalf, seasonRowAverages, shotQuality, dangerZones, topPerformers, opponentScoutingLine,
} from "./gameAnalytics";

const M = 60000;
let ts = 0; const E = (o) => ({ ts: ++ts, half: 1, ...o });

describe("shots", () => {
  it("zones and distance", () => {
    expect(shotZone(0.5, 0.05)).toMatchObject({ zone: "six", central: true });
    expect(shotZone(0.3, 0.2)).toMatchObject({ zone: "box", central: false });
    expect(shotZone(0.5, 0.5)).toMatchObject({ zone: "outside", yds: 29 });
    const z = shotZones([{ type: "goal", x: 0.5, y: 0.05 }, { type: "shot_off", x: 0.5, y: 0.5 }, { type: "shot_on" }]);
    expect(z.zones.six).toMatchObject({ shots: 1, goals: 1, conversion: 100 });
    expect(z.zones.outside.conversion).toBe(0);
    expect(z.mapped).toBe(2);
  });
  it("sources", () => {
    const s = shotSources([
      E({ type: "pass", uid: "a", toUid: "b", ms: 1 }), E({ type: "goal", uid: "b", ms: 2 }), E({ type: "assist", uid: "a", ms: 2 }),
      E({ type: "won", uid: "c", ms: 3 }), E({ type: "shot_off", uid: "c", ms: 4 }),
      E({ type: "shot_on", uid: "d", ms: 5 }),
    ]);
    expect(s.afterPass).toEqual({ shots: 1, goals: 1 });
    expect(s.afterWin).toEqual({ shots: 1, goals: 0 });
    expect(s.other).toEqual({ shots: 1, goals: 0 });
  });
});

describe("possession & passing", () => {
  const ev = [
    E({ type: "won", uid: "a", ms: 1 }), E({ type: "pass", uid: "a", toUid: "b", ms: 2 }), E({ type: "pass", uid: "b", toUid: "a", ms: 3 }),
    E({ type: "shot_on", uid: "a", ms: 4 }),
    E({ type: "won", uid: "c", ms: 5 }), E({ type: "lost", uid: "c", ms: 6 }),
    E({ type: "opp_shot", ms: 20000 }),
    E({ type: "won", uid: "b", ms: 70000, half: 2 }), E({ type: "pass", uid: "b", toUid: "a", ms: 71000, half: 2 }), E({ type: "goal", uid: "a", ms: 80000, half: 2 }),
  ];
  it("chains", () => {
    const c = chains(ev);
    expect(c.count).toBe(3);
    expect(c.longest).toBe(2);
    expect(c.endedInShot).toBe(67);
    expect(c.buckets.find((b) => b.label === "2–3")).toMatchObject({ count: 1, shots: 1 });
  });
  it("completion by half + network", () => {
    expect(passCompletion(ev)).toMatchObject({ all: 75, half1: 67, half2: 100, passes: 3, lost: 1 });
    expect(passNetwork(ev)[0]).toEqual({ from: "b", to: "a", n: 2 });
  });
  it("turnovers that led to shots, regains that led to shots", () => {
    const t = turnoverDamage(ev);
    expect(t.total).toEqual({ lost: 1, toShot: 1, toGoal: 0 });
    expect(t.perPlayer.c.toShot).toBe(1);
    const r = regainValue(ev);
    expect(r.total).toEqual({ won: 3, toShot: 2, toGoal: 1 });
  });
  it("possession by half (saved by the tracker)", () => {
    expect(possessionByHalf({ possession: { byHalf: { 1: { us: 60, them: 40 }, 2: { us: 30, them: 70 } } } })).toEqual({ 1: 60, 2: 30 });
    expect(possessionByHalf({ possession: { byHalf: {}, holder: "us", since: 0, half: 2 } }, 1000)).toEqual({ 2: 100 });
    expect(possessionByHalf({})).toEqual({});
  });
});

describe("flow", () => {
  const g1 = { id: "g1", status: "final", starters: ["a", "b"], clock: { elapsedMs: 80 * M }, date: "2026-11-01", homeAway: "home", opponent: "Jesuit" };
  const g2 = { id: "g2", status: "final", starters: ["a"], clock: { elapsedMs: 80 * M }, date: "2026-11-08", homeAway: "away", opponent: "Xavier" };
  const ebg = {
    g1: [E({ type: "opp_goal", ms: 10 * M }), E({ type: "goal", uid: "a", ms: 50 * M, half: 2 }), E({ type: "goal", uid: "b", ms: 70 * M, half: 2 }), E({ type: "shot_on", uid: "a", ms: 75 * M, half: 2 })],
    g2: [E({ type: "goal", uid: "a", ms: 5 * M }), E({ type: "sub", outUid: "a", inUid: "b", ms: 40 * M }), E({ type: "opp_goal", ms: 60 * M, half: 2 }), E({ type: "foul", uid: "b", ms: 61 * M }), E({ type: "yellow", uid: "b", ms: 61 * M })],
  };
  it("goals by period and half", () => {
    const g = goalsByPeriod([g1, g2], ebg);
    // 10-minute segments of each 40-minute half; no overtime row without OT goals.
    expect(g.periods.map((p) => p.label)).toEqual(["1–10′", "11–20′", "21–30′", "31–40′", "41–50′", "51–60′", "61–70′", "71–80′"]);
    expect(g.periods[0]).toMatchObject({ label: "1–10′", for: 1, against: 0 });
    expect(g.periods[1]).toMatchObject({ for: 0, against: 1 });
    expect(g.periods[5]).toMatchObject({ label: "51–60′", for: 1, against: 0 });
    expect(g.periods[6]).toMatchObject({ for: 0, against: 1 });
    expect(g.periods[7]).toMatchObject({ for: 1, against: 0 });
    expect(g.halves[2]).toEqual({ for: 2, against: 1 });
  });
  it("first goal impact", () => {
    expect(firstGoalImpact([g1, g2], ebg)).toEqual({ scoredFirst: { w: 0, d: 1, l: 0 }, concededFirst: { w: 1, d: 0, l: 0 }, goalless: 0 });
  });
  it("score states", () => {
    const s = scoreStates([g1], ebg);
    expect(s.losing.min).toBe(40); expect(s.drawing.min).toBe(30); expect(s.winning.min).toBe(10);
    expect(s.winning.shots).toBe(1);
  });
  it("pairs, start records, sub impact, minutes load", () => {
    const pp = pairPlusMinus([g1, g2], ebg, ["a", "b"], 10);
    expect(pp.best[0]).toMatchObject({ minutes: 80, gf: 2, ga: 1, diff: 1 });
    const sr = startRecords([g1, g2], ebg, ["a", "b"]);
    expect(sr.a.starts).toMatchObject({ w: 1, d: 1, games: 2, winPct: 50, ppg: 2 });
    expect(sr.b.without).toMatchObject({ d: 1, games: 1 });
    expect(subImpact([g1, g2], ebg).b).toEqual({ apps: 1, minutes: 40, gf: 0, ga: 1 });
    const ml = minutesLoad([g1, g2], ebg, ["a", "b"]);
    expect(ml.a.season).toBe(120); expect(ml.a.heavy).toBe(false);
  });
  it("team season", () => {
    const t = teamSeason([g1, g2], ebg, ["a"]);
    expect(t.all).toMatchObject({ w: 1, d: 1, l: 0, gf: 3, ga: 2 });
    expect(t.home.w).toBe(1); expect(t.away.d).toBe(1);
    expect(t.form.map((f) => f.r)).toEqual(["W", "D"]);
    expect(t.opponents.map((o) => o.name).sort()).toEqual(["Jesuit", "Xavier"]);
    expect(t.keepers.a).toMatchObject({ games: 2, conceded: 1 }); // the other goal came after "a" was subbed off
    expect(t.discipline[0]).toMatchObject({ uid: "b", foul: 1, yellow: 1 });
  });
  it("best XI by points per start", () => {
    const rec = { a: { starts: { games: 3, ppg: 2 } }, b: { starts: { games: 3, ppg: 1 } }, c: { starts: { games: 1, ppg: 3 } } };
    expect(bestXI(rec, { GK: [], DEF: ["a", "b", "c"], MID: [], FWD: [] }).DEF).toEqual(["a", "b"]);
  });
});

describe("season numbers never mix games", () => {
  it("chains / turnovers / sources are per game", () => {
    const two = [
      { gameId: "a", type: "won", uid: "x", ms: 100, ts: 1 }, { gameId: "a", type: "pass", uid: "x", toUid: "y", ms: 200, ts: 2 },
      { gameId: "b", type: "pass", uid: "y", toUid: "x", ms: 150, ts: 3 }, { gameId: "b", type: "goal", uid: "x", ms: 250, ts: 4 },
      { gameId: "a", type: "lost", uid: "y", ms: 300, ts: 5 }, { gameId: "b", type: "opp_shot", ms: 320, ts: 6 },
    ];
    const c = chains(two);
    expect(c.longest).toBe(1); // not 2: the passes are in different games
    expect(turnoverDamage(two).total.toShot).toBe(0); // the opp shot was in the other game
    expect(shotSources(two).afterPass.goals).toBe(1);
  });
});

import { seasonTotals } from "./gameAnalytics";
import { minutesPlayed as mp, onFieldNow as ofn } from "./gameStats";
describe("season totals and red cards", () => {
  it("adds finished games up, us next to the opponent", () => {
    const g = (id) => ({ id, status: "final", starters: ["a"], clock: { elapsedMs: 80 * 60000 }, possession: null });
    const ev = [{ type: "goal", uid: "a" }, { type: "shot_off", uid: "a" }, { type: "save", uid: "a" }, { type: "opp_goal" }, { type: "pass", uid: "a", toUid: "b" }, { type: "lost", uid: "a" }];
    const t = seasonTotals([g("1"), g("2"), { id: "3", status: "live" }], { 1: ev, 2: ev, 3: ev });
    expect(t.games).toBe(2);
    expect([t.goals, t.oppGoals, t.shots, t.oppShots, t.saves]).toEqual([2, 2, 4, 4, 2]);
    expect(t.conversionPct).toBe(50);
    expect(t.passPct).toBe(50);
    expect(t.savePct).toBe(50);
  });
  it("a red card ends the player's minutes and takes them off the field", () => {
    const ev = [{ type: "red", uid: "a", ms: 20 * 60000 }];
    expect(mp(["a", "b"], ev, 80 * 60000)).toEqual({ a: 20, b: 80 });
    expect(ofn(["a", "b"], ev)).toEqual(["b"]);
  });
});

describe("FotMob-style stat sections", () => {
  const game = { possession: { holder: null, byHalf: { 1: { us: 60000, them: 40000 }, 2: { us: 30000, them: 70000 } }, usMs: 90000, themMs: 110000 } };
  const ev = [
    { type: "goal", uid: "a", how: "corner" }, { type: "goal", uid: "b", how: "open" },
    { type: "shot_on", uid: "a" }, { type: "shot_off", uid: "b" }, { type: "shot_off", uid: "a" },
    { type: "opp_goal", how: "open" }, { type: "save", uid: "gk" }, { type: "opp_shot" },
    { type: "corner" }, { type: "corner" }, { type: "opp_corner" },
    { type: "foul", uid: "a" }, { type: "opp_foul" }, { type: "opp_foul" },
    { type: "yellow", uid: "b" }, { type: "opp_red" },
    { type: "pass", uid: "a", toUid: "b" }, { type: "pass", uid: "b", toUid: "a" },
    { type: "lost", uid: "a" }, { type: "key_pass", uid: "a" }, { type: "assist", uid: "b" }, { type: "won", uid: "b" },
  ];
  const secs = statSections(game, ev);
  const row = (title, label) => secs.find((s) => s.title === title).rows.find((r) => r.label === label);
  it("top stats carry both sides", () => {
    expect(row("Top stats", "Ball possession")).toMatchObject({ us: 45, them: 55, pct: true });
    expect(row("Top stats", "Total shots")).toMatchObject({ us: 5, them: 3 });
    expect(row("Top stats", "Red cards")).toMatchObject({ us: 0, them: 1, lowerBetter: true });
  });
  it("shots section derives off target and accuracy, saves have no opponent side", () => {
    expect(row("Shots", "Shots off target")).toMatchObject({ us: 2, them: 1 });
    expect(row("Shots", "Shot accuracy")).toMatchObject({ us: 60, them: 67, pct: true });
    expect(row("Shots", "Saves")).toMatchObject({ us: 1, them: null });
  });
  it("goals by type only lists types that happened", () => {
    const labels = secs.find((s) => s.title === "Goals by type").rows.map((r) => r.label);
    expect(labels).toEqual(["Open play", "From a corner"]);
  });
  it("passes section is Brophy only and drops empty rows", () => {
    // Retention proxy, labelled as such (A2): same math, honest name.
    expect(row("Passes and ball", "Ball retention")).toMatchObject({ us: 67, them: null });
    expect(row("Passes and ball", "Pass completion")).toBeUndefined();
    const empty = statSections({}, [{ type: "goal", uid: "a" }]);
    expect(empty.find((s) => s.title === "Passes and ball")).toBeUndefined();
    expect(empty.find((s) => s.title === "Possession by half")).toBeUndefined();
  });
  it("possession by half splits each half", () => {
    expect(row("Possession by half", "1st half")).toMatchObject({ us: 60, them: 40 });
    expect(row("Possession by half", "2nd half")).toMatchObject({ us: 30, them: 70 });
  });
});

describe("momentum", () => {
  const game = { clock: { elapsedMs: 80 * M } };
  it("pressure follows goals and chances, goals marked", () => {
    const ev = [
      E({ type: "opp_goal", ms: 10 * M }), E({ type: "opp_shot", ms: 12 * M }),
      E({ type: "shot_on", uid: "a", ms: 30 * M }), E({ type: "big_chance", uid: "b", ms: 32 * M }),
      E({ type: "goal", uid: "a", ms: 33 * M, half: 2 }), E({ type: "corner", ms: 60 * M, half: 2 }),
    ];
    const m = momentum(game, ev);
    expect(m.totalMin).toBe(80);
    expect(m.minutes[10].value).toBeLessThan(0); // their goal minute
    expect(m.minutes[33].value).toBeGreaterThan(0); // our goal minute
    expect(m.goals).toEqual([{ minute: 11, side: "them" }, { minute: 34, side: "us" }]);
    expect(m.possessionOnly).toBe(false);
  });
  it("sparse games hide the graph; possession-only is labeled", () => {
    expect(momentum(game, [E({ type: "goal", uid: "a", ms: M })])).toBeNull();
    expect(momentum({ clock: { elapsedMs: 3 * M } }, Array.from({ length: 9 }, (_, i) => E({ type: "pass", uid: "a", ms: i * 1000 })))).toBeNull();
    const passes = Array.from({ length: 40 }, (_, i) => E({ type: "pass", uid: "a", toUid: "b", ms: i * M }));
    const m = momentum(game, passes);
    expect(m.possessionOnly).toBe(true);
    expect(Math.max(...m.minutes.map((x) => x.value))).toBeLessThanOrEqual(1.2);
  });
});

describe("team rating", () => {
  const game = { starters: ["gk", "def", "fwd"], clock: { elapsedMs: 80 * M } };
  const ev = [
    E({ type: "goal", uid: "fwd", ms: 20 * M }), E({ type: "assist", uid: "def", ms: 20 * M }),
    E({ type: "save", uid: "gk", ms: 30 * M }), E({ type: "save", uid: "gk", ms: 50 * M, half: 2 }),
    E({ type: "tackle", uid: "def", ms: 40 * M, half: 2 }), E({ type: "interception", uid: "def", ms: 55 * M, half: 2 }),
    E({ type: "sub", outUid: "fwd", inUid: "sub", ms: 78 * M, half: 2 }),
    E({ type: "goal", uid: "sub", ms: 79 * M, half: 2 }),
  ];
  const groups = { gk: "GK", def: "DEF", fwd: "FWD", sub: "FWD" };
  it("scorer and keeper rate well, clean sheet helps the back line", () => {
    const r = playerRatings(game, ev, groups);
    expect(r.fwd.rating).toBeGreaterThan(6.5);
    expect(r.gk.rating).toBeGreaterThan(6.5); // 2 saves + clean sheet, no attacking stats needed
    expect(r.def.rating).toBeGreaterThan(6.3);
    for (const v of Object.values(r)) { expect(v.rating).toBeGreaterThanOrEqual(4); expect(v.rating).toBeLessThanOrEqual(10); }
  });
  it("a two-minute cameo cannot top the list", () => {
    const r = playerRatings(game, ev, groups);
    expect(r.sub.eligible).toBe(false);
    expect(r.sub.rating).toBeLessThan(6.5); // pulled toward 6.0
    expect(topRated(r).uid).not.toBe("sub");
  });
  it("cards and conceded goals pull a keeper down", () => {
    const bad = [...ev, E({ type: "opp_goal", ms: 60 * M, half: 2 }), E({ type: "yellow", uid: "def", ms: 61 * M, half: 2 })];
    const r = playerRatings(game, bad, groups);
    const good = playerRatings(game, ev, groups);
    expect(r.gk.rating).toBeLessThan(good.gk.rating);
    expect(r.def.rating).toBeLessThan(good.def.rating);
  });
});

describe("new taps in stat sections", () => {
  const game = { clock: { elapsedMs: 80 * M }, possession: { usMs: 60, themMs: 40 } };
  it("old games show no new sections", () => {
    const titles = statSections(game, [E({ type: "goal", uid: "a", ms: M })]).map((x) => x.title);
    expect(titles).not.toContain("Defense");
    expect(titles).not.toContain("Duels and fouls won");
  });
  it("new events add Defense, Duels and opponent rows", () => {
    const ev = [
      E({ type: "tackle", uid: "a", ms: M }), E({ type: "interception", uid: "b", ms: 2 * M }),
      E({ type: "duel_won", uid: "a", ms: 3 * M }), E({ type: "big_chance", uid: "a", ms: 4 * M }),
      E({ type: "shot_blocked", uid: "c", ms: 5 * M }), E({ type: "opp_big_chance", ms: 6 * M }),
      E({ type: "opp_pass", ms: 7 * M }), E({ type: "opp_save", ms: 8 * M }),
    ];
    const secs = statSections(game, ev);
    const row = (title, label) => secs.find((x) => x.title === title)?.rows.find((r) => r.label === label);
    expect(row("Defense", "Tackles")).toMatchObject({ us: 1 });
    expect(row("Duels and fouls won", "Duels won")).toMatchObject({ us: 1 });
    expect(row("Top stats", "Big chances")).toMatchObject({ us: 1, them: 1 });
    expect(row("Passes and ball", "Passes").them).toBe(1);
    expect(row("Shots", "Blocked shots")).toMatchObject({ us: 1 });
    expect(row("Top stats", "Total shots").us).toBe(2); // blocked + their keeper save
  });
});

describe("half slicing", () => {
  const game = { possession: { holder: null, byHalf: { 1: { us: 60000, them: 40000 }, 2: { us: 30000, them: 70000 } }, usMs: 90000, themMs: 110000 } };
  const ev = [
    E({ type: "goal", uid: "a", ms: 10 * M, half: 1 }),
    E({ type: "shot_on", uid: "a", ms: 20 * M, half: 1 }),
    E({ type: "opp_goal", ms: 55 * M, half: 2 }),
    E({ type: "shot_off", uid: "b", ms: 70 * M, half: 2 }),
    E({ type: "corner", ms: 85 * M, half: 3 }), // overtime counts with the 2nd half
    { type: "foul", uid: "a", ms: 15 * M }, // old event, no half field
    { type: "foul", uid: "b", ms: 65 * M },
  ];
  it("slices by half field, overtime with the 2nd, clock fallback for old events", () => {
    expect(eventsForHalf(ev, 0)).toHaveLength(ev.length);
    expect(eventsForHalf(ev, 1).map((e) => e.type)).toEqual(["goal", "shot_on", "foul"]);
    expect(eventsForHalf(ev, 2).map((e) => e.type)).toEqual(["opp_goal", "shot_off", "corner", "foul"]);
  });
  it("stat sections re-slice and possession comes from the half split", () => {
    const first = statSections(game, eventsForHalf(ev, 1), Date.now(), { half: 1 });
    const row = (secs, label) => secs.find((s) => s.title === "Top stats").rows.find((r) => r.label === label);
    expect(row(first, "Ball possession")).toMatchObject({ us: 60, them: 40 });
    expect(row(first, "Total shots")).toMatchObject({ us: 2, them: 0 });
    expect(first.find((s) => s.title === "Possession by half")).toBeUndefined();
    const second = statSections(game, eventsForHalf(ev, 2), Date.now(), { half: 2 });
    expect(row(second, "Ball possession")).toMatchObject({ us: 30, them: 70 });
    expect(row(second, "Total shots")).toMatchObject({ us: 1, them: 1 });
  });
  it("no possession split recorded means no possession row in a half view", () => {
    const secs = statSections({}, eventsForHalf(ev, 1), Date.now(), { half: 1 });
    expect(secs.find((s) => s.title === "Top stats").rows.find((r) => r.label === "Ball possession")).toBeUndefined();
  });
});

describe("season comparison", () => {
  const mk = (shots) => ({
    game: { possession: { usMs: 50, themMs: 50 } },
    events: Array.from({ length: shots }, () => ({ type: "shot_off", uid: "a" })),
  });
  it("averages rows across other games, hidden under 3 games", () => {
    const avg = seasonRowAverages([mk(10), mk(12), mk(14)]);
    expect(avg["Top stats|Total shots"]).toBe(12);
    expect(seasonRowAverages([mk(10), mk(12)])).toEqual({});
    expect(seasonRowAverages([])).toEqual({});
  });
});

describe("shot quality and danger zones", () => {
  it("close and central beats far and wide", () => {
    expect(shotQuality(0.5, 0.05)).toBeGreaterThan(0.5);
    expect(shotQuality(0.5, 0.5)).toBeLessThan(0.15);
    expect(shotQuality(0.1, 0.3)).toBeLessThan(shotQuality(0.5, 0.3));
    expect(shotQuality(null, 0.2)).toBeNull();
  });
  it("zones split left center right, inside and outside the box", () => {
    const dz = dangerZones([
      { x: 0.5, y: 0.1 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.25 },
      { x: 0.5, y: 0.5 }, { x: 0.1, y: 0.6 }, { type: "shot_on" },
    ]);
    expect(dz.mapped).toBe(5);
    expect(dz.grid.inside).toEqual({ left: 1, center: 1, right: 1 });
    expect(dz.grid.outside).toEqual({ left: 1, center: 1, right: 0 });
  });
});

describe("top performers", () => {
  it("leaders only, empty categories left out", () => {
    const game = { starters: ["a", "b"], clock: { elapsedMs: 80 * M } };
    const ev = [
      E({ type: "goal", uid: "a", ms: 10 * M }), E({ type: "goal", uid: "a", ms: 20 * M }),
      E({ type: "key_pass", uid: "b", ms: 15 * M }), E({ type: "won", uid: "b", ms: 16 * M }),
      E({ type: "won", uid: "b", ms: 17 * M }),
    ];
    const ratings = playerRatings(game, ev, {});
    const top = topPerformers(game, ev, ratings);
    expect(top.find((x) => x.kind === "goals")).toMatchObject({ uid: "a", value: 2 });
    expect(top.find((x) => x.kind === "keyPasses")).toMatchObject({ uid: "b", value: 1 });
    expect(top.find((x) => x.kind === "won")).toMatchObject({ uid: "b", value: 2 });
    expect(topPerformers(game, [], {})).toEqual([]);
  });
});

describe("opponent scouting line", () => {
  it("only claims what the logged numbers support", () => {
    const game = { opponent: "Queen Creek" };
    const ev = [
      E({ type: "opp_goal", how: "corner", x: 0.4, y: 0.1, ms: 10 * M }),
      E({ type: "opp_goal", how: "corner", x: 0.55, y: 0.15, ms: 34 * M }),
      E({ type: "save", uid: "gk", x: 0.3, y: 0.2, ms: 20 * M }),
      E({ type: "opp_shot", x: 0.6, y: 0.25, ms: 50 * M, half: 2 }),
      E({ type: "opp_shot", x: 0.5, y: 0.5, ms: 60 * M, half: 2 }),
    ];
    const line = opponentScoutingLine(game, ev);
    expect(line).toContain("inside the box");
    expect(line).toContain("set pieces");
    expect(line).not.toContain("—");
  });
  it("stays silent with too little logged", () => {
    expect(opponentScoutingLine({ opponent: "X" }, [E({ type: "opp_shot", x: 0.5, y: 0.2, ms: M })])).toBeNull();
    expect(opponentScoutingLine({}, [])).toBeNull();
  });
});

describe("audit fixes 2026-12-19", () => {
  it("overtime possession counts with the 2nd half, like every other half split", () => {
    const g = { possession: { byHalf: { 1: { us: 50, them: 50 }, 2: { us: 30, them: 70 }, 3: { us: 100, them: 0 } } } };
    expect(possessionByHalf(g)).toEqual({ 1: 50, 2: 65 });
  });
  it("overtime with the clock still running counts with the 2nd half", () => {
    const g = { possession: { holder: "us", since: 0, half: 3, byHalf: { 2: { us: 0, them: 100 } } } };
    expect(possessionByHalf(g, 100)["2"]).toBe(50);
  });
  it("a holder left running for days is capped like the overall possession", () => {
    const g = { possession: { holder: "us", since: 0, half: 1, byHalf: { 1: { us: 0, them: 120 * M } } } };
    expect(possessionByHalf(g, 3 * 24 * 3600000)["1"]).toBe(50);
  });
  it("events from before halves were stamped fall back to the clock for pass completion and goals by half", () => {
    const ev = [
      { type: "pass", ms: 10 * M }, { type: "lost", ms: 50 * M }, { type: "pass", ms: 55 * M },
    ];
    expect(passCompletion(ev)).toMatchObject({ half1: 100, half2: 50 });
    const gp = goalsByPeriod([{ id: "g" }], { g: [{ type: "goal", ms: 60 * M }, { type: "opp_goal", ms: 5 * M }] });
    expect(gp.halves).toEqual({ 1: { for: 0, against: 1 }, 2: { for: 1, against: 0 } });
  });
  it("the scouting line doesn't count an own goal as one of their shots", () => {
    const ev = [
      { type: "opp_shot", x: 0.1, y: 0.2 }, { type: "opp_shot", x: 0.1, y: 0.25 }, { type: "opp_shot", x: 0.15, y: 0.2 },
      { type: "opp_goal", how: "own", x: 0.1, y: 0.05 },
    ];
    expect(opponentScoutingLine({ opponent: "Jesuit" }, ev)).toBeNull();
  });
});

describe("audit follow-ups 2026-12-19", () => {
  const full = (id, date, starters) => ({ id, date, status: "final", starters, clock: { running: false, elapsedMs: 80 * M } });
  it("minutes load: last 3 are the player's own games, and a game not kicked off is skipped", () => {
    const games = [full("g1", "2026-11-01", ["a"]), full("g2", "2026-11-08", ["a"]), full("g3", "2026-11-15", ["b"]),
      full("g4", "2026-11-22", ["a"]), { id: "g5", date: "2026-11-29", status: "live", starters: ["a"], clock: { running: false, elapsedMs: 0 } }];
    const ml = minutesLoad(games, {}, ["a", "b"]);
    expect(ml.a.last3.map((x) => x.m)).toEqual([80, 80, 80]);
    expect(ml.a.heavy).toBe(true);
    expect(ml.b.last3).toHaveLength(1);
  });
  it("a keeper who came on in a shutout gets the clean sheet", () => {
    const g = full("g", "2026-11-01", ["k1"]);
    const t = teamSeason([g], { g: [{ type: "sub", outUid: "k1", inUid: "k2", ms: 40 * M }] }, ["k1", "k2"]);
    expect(t.keepers.k1.cleanSheets).toBe(1);
    expect(t.keepers.k2.cleanSheets).toBe(1);
  });
});

// ── Phase 1 audit fixes (A1, A2, A6, A7, A10, A13) ─────────────────────────
describe("audit fixes 2026-12-20 (gameAnalytics)", () => {
  const S = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "gk"];
  const fin = (extra = {}) => ({ id: "g1", status: "final", starters: S, clock: { running: false, elapsedMs: 80 * M, half: 2 }, possession: null, ...extra });
  const A = (type, ms, x = {}) => ({ gameId: "g1", type, ms, ts: 1e12 + ms, half: ms >= 40 * M ? 2 : 1, ...x });

  it("A1 clock never ran: minutes unknown, rated from events without the cameo shrink, never eligible", () => {
    const g = fin({ clock: { running: false, elapsedMs: 0, half: 1 } });
    const r = playerRatings(g, [A("goal", 0, { uid: "a" }), { ...A("goal", 0, { uid: "a" }), ts: 2e12 }, { ...A("goal", 0, { uid: "a" }), ts: 3e12 }]).a;
    expect(r.rating).toBeGreaterThan(6.0);
    expect(r.rating).toBe(9); // 6 + 3 goals × 1.0, the unchanged legacy formula
    expect(r).toMatchObject({ minutesKnown: false, eligible: false });
    expect(topRated({ a: r })).toBeNull();
  });
  it("A1 with a running clock the legacy formula and shrink are unchanged", () => {
    const r = playerRatings(fin(), [A("goal", M, { uid: "a" })]).a;
    expect(r).toMatchObject({ rating: 7, minutesKnown: true, eligible: true }); // 6.0 + 1 goal
    const cameo = playerRatings(fin(), [A("sub", 70 * M, { outUid: "b", inUid: "z" }), A("goal", 75 * M, { uid: "z" })]).z;
    expect(cameo).toMatchObject({ rating: 6.3, minutes: 10, eligible: false }); // shrunk by 10/30
  });
  it("A2 the retention proxy keeps its math but is labelled ball retention", () => {
    const ev = [...Array(9)].map((_, i) => A("pass", i * 1000, { uid: "a", toUid: "b" })).concat([A("lost", 20000, { uid: "c" })]);
    expect(passCompletion(ev).all).toBe(90);
    const rows = statSections(fin(), ev).flatMap((s) => s.rows.map((r) => r.label));
    expect(rows).toContain("Ball retention");
    expect(rows).not.toContain("Pass completion");
  });
  it("A6 goals by period: 10-minute segments of each 40-minute half, halves never mixed", () => {
    const r = goalsByPeriod([fin()], { g1: [A("goal", 35 * M, { uid: "a" }), A("goal", 42 * M, { uid: "a", half: 2 }), A("goal", 41 * M, { uid: "a", half: 1 }), A("opp_goal", 85 * M, { half: 3 })] });
    const at = (label) => r.periods.find((p) => p.label === label);
    expect(at("31–40′").for).toBe(2); // 35′ and 1st-half stoppage at 41′
    expect(at("41–50′").for).toBe(1);
    expect(at("Overtime").against).toBe(1);
    expect(periodIndex({ ms: 45 * M })).toBe(4); // no half stamp: clock says 2nd half
  });
  it("A7 season possession pools time across games", () => {
    const g1 = fin({ id: "g1", possession: { usMs: 70 * M, themMs: 10 * M } });
    const g2 = fin({ id: "g2", possession: { usMs: 1 * M, themMs: 9 * M } });
    const t = seasonTotals([g1, g2], { g1: [], g2: [] });
    expect(t.possession).toBe(79);
    expect(t.possessionMs).toEqual({ us: 71 * M, them: 19 * M });
  });
  it("A10 a keeper's clean sheet needs 30+ minutes on the field", () => {
    const ts = teamSeason([fin()], { g1: [A("sub", 79 * M, { outUid: "gk", inUid: "gk2" })] }, ["gk", "gk2"]);
    expect(ts.keepers.gk2.cleanSheets).toBe(0);
    expect(ts.keepers.gk.cleanSheets).toBe(1);
    expect(KEEPER_CLEAN_SHEET_MIN).toBe(30);
  });
  it("A13 momentum doesn't double count a shot on target and its paired keeper save", () => {
    const ev = [A("shot_on", 10 * M, { uid: "a" }), A("opp_save", 10 * M + 5000), A("corner", 1), A("corner", 2), A("corner", 3), A("corner", 4)];
    const m = momentum(fin(), ev);
    expect(m.minutes[10].value / 0.5).toBeCloseTo(4, 5);
  });
  it("assists in the season totals and stat sections need their goal", () => {
    const goal = A("goal", 5 * M, { uid: "a" });
    const ev = [goal, { ...A("assist", 5 * M, { uid: "b" }), ts: goal.ts + 1 }, A("assist", 30 * M, { uid: "c" })];
    expect(seasonTotals([fin()], { g1: ev }).assists).toBe(1);
    expect(statSections(fin(), ev).flatMap((s) => s.rows).find((r) => r.label === "Assists").us).toBe(1);
  });
});
