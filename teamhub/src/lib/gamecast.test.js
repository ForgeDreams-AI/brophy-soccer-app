import { describe, expect, it } from "vitest";
import { buildPublicGame, feedText, newShareId, boxFromFeed, seasonLeaders, seasonRecord, upcomingGames, summaryResult } from "./gamecast.js";

const people = { a: { name: "Conor Byers", num: "11" }, b: { name: "Will Osborne", num: "7" }, s: { name: "Jonah Geist", num: "31" } };
const game = {
  id: "g", teamId: "varsity", opponent: "Xavier", date: "2026-12-05", homeAway: "home", status: "live",
  starters: ["a", "b"], clock: { running: false, elapsedMs: 30 * 60000, half: 1 },
  possession: { holder: "us", carrier: "b", since: null, usMs: 60, themMs: 40 },
  formation: "4-3-3",
  slots: [{ id: "st", x: 0.5, y: 0.15, label: "ST", group: "FWD", uid: "a" }, { id: "cm", x: 0.5, y: 0.45, label: "CM", group: "MID", uid: "b" }],
  createdBy: "secret-uid", roster: { a: { name: "x" } },
};
const events = [
  { id: "1", type: "pass", uid: "b", toUid: "a", ms: 60000, by: "keeper-uid" },
  { id: "2", type: "goal", uid: "a", x: 0.5, y: 0.1, ms: 61000 },
  { id: "3", type: "assist", uid: "b", ms: 62000 },
  { id: "4", type: "lost", uid: "a", ms: 70000 },
  { id: "5", type: "sub", outUid: "a", inUid: "s", ms: 80000 },
  { id: "6", type: "opp_goal", ms: 90000 },
];

describe("buildPublicGame", () => {
  const pub = buildPublicGame(game, events, (u) => people[u], 0);
  it("has score, clock and stats", () => {
    expect(pub.score).toEqual({ us: 1, them: 1 });
    expect(pub.stats.possession).toBe(60);
    expect(pub.status).toBe("live");
  });
  it("feed has goals / subs but no passes or turnovers", () => {
    expect(pub.feed.map((r) => r.t)).toEqual(["goal", "sub", "opp_goal"]);
    expect(feedText(pub.feed[0], "Xavier")).toBe("GOAL! #11 Conor Byers (assist #7 Will Osborne)");
    expect(feedText(pub.feed[1], "Xavier")).toBe("Sub: #31 Jonah Geist on for #11 Conor Byers");
  });
  it("shows who is in each spot now and where the ball is", () => {
    expect(pub.slots.find((s) => s.id === "st").name).toBe("Jonah Geist");
    expect(pub.ball).toMatchObject({ side: "us", slot: "cm", name: "Will Osborne" });
  });
  it("never leaks account ids, emails or photos", () => {
    const s = JSON.stringify(pub);
    for (const leak of ["secret-uid", "keeper-uid", "uid", "photo", "email", "roster"]) expect(s).not.toContain(leak);
  });
  it("opponent ball has no player", () => {
    const p2 = buildPublicGame({ ...game, possession: { holder: "them" } }, events, (u) => people[u], 0);
    expect(p2.ball).toMatchObject({ side: "them", slot: "", name: "" });
  });
});

describe("newShareId", () => {
  it("is long and unique", () => {
    const a = newShareId(); const b = newShareId();
    expect(a).toHaveLength(14); expect(a).not.toBe(b);
  });
});

describe("season page helpers", () => {
  it("shows the live game first and lists newest first", async () => {
    const { seasonView, recapGoals, publicGameSummary } = await import("./gamecast.js");
    const v = seasonView({ a: { date: "2026-11-01", status: "final", us: 2, them: 1 }, b: { date: "2026-11-08", status: "live", us: 0, them: 0 } });
    expect(v.liveId).toBe("b");
    expect(v.list.map((g) => g.shareId)).toEqual(["b", "a"]);
    expect(seasonView({ a: { date: "2026-11-01", status: "final" } }).liveId).toBe("");
    expect(recapGoals([{ t: "goal", min: 12, p: { name: "Sam Lee", num: "9" }, a: { name: "Al Diaz" } }, { t: "opp_goal", min: 40 }, { t: "foul", min: 41 }], "Xavier"))
      .toEqual([{ min: 12, us: true, name: "Sam Lee", num: "9", assist: "Al Diaz" }, { min: 40, us: false, name: "Xavier", num: "", assist: "" }]);
    expect(publicGameSummary({ opponent: "X", date: "d", homeAway: "home", status: "live", score: { us: 1, them: 0 } })).toEqual({ opponent: "X", date: "d", homeAway: "home", status: "live", us: 1, them: 0 });
  });
});

describe("season page: leaders, record, schedule", () => {
  it("box score from the full game, names and numbers only", () => {
    const pub = buildPublicGame({ teamId: "varsity", status: "final" }, [
      { type: "goal", uid: "u1", ms: 1000 }, { type: "assist", uid: "u2", ms: 1001 },
      { type: "shot_on", uid: "u1", ms: 2000 }, { type: "save", uid: "k", ms: 3000 },
      { type: "goal", how: "own", ms: 4000 },
    ], (u) => ({ u1: { name: "Ann A", num: "9" }, u2: { name: "Bo B", num: "7" }, k: { name: "Kip K", num: "1" } })[u], 0);
    const by = Object.fromEntries(pub.box.map((r) => [r.n, r]));
    expect(by["Ann A"]).toMatchObject({ j: "9", g: 1, sh: 2, a: 0 });
    expect(by["Bo B"].a).toBe(1);
    expect(by["Kip K"].sv).toBe(1);
    expect(JSON.stringify(pub.box)).not.toContain("u1");
  });
  it("leaders add up across games; points are 2 per goal + 1 per assist", () => {
    const l = seasonLeaders([[{ n: "Ann", j: "9", g: 2, a: 0, sh: 4, sv: 0 }], [{ n: "Ann", j: "9", g: 1, a: 1, sh: 2, sv: 0 }, { n: "Bo", j: "7", g: 0, a: 3, sh: 1, sv: 0 }]]);
    expect(l.g[0]).toMatchObject({ name: "Ann", g: 3 });
    expect(l.a[0]).toMatchObject({ name: "Bo", a: 3 });
    expect(l.pts.map((r) => [r.name, r.pts])).toEqual([["Ann", 7], ["Bo", 3]]);
    expect(l.sv).toEqual([]);
  });
  it("older games: box from the play-by-play", () => {
    const b = boxFromFeed([{ t: "goal", p: { name: "Ann", num: "9" }, a: { name: "Bo", num: "7" } }, { t: "save", p: { name: "Kip", num: "1" } }]);
    expect(b.find((r) => r.n === "Ann").g).toBe(1);
    expect(b.find((r) => r.n === "Bo").a).toBe(1);
  });
  it("record counts a shootout win; upcoming skips days already played", () => {
    const list = [{ status: "final", us: 2, them: 0 }, { status: "final", us: 1, them: 1, pens: { us: 4, them: 3 } }, { status: "final", us: 0, them: 1 }, { status: "live", us: 0, them: 0 }];
    expect(summaryResult(list[1])).toBe("W");
    expect(seasonRecord(list)).toEqual({ w: 2, d: 0, l: 1, gf: 3, ga: 2, gp: 3, cs: 1 });
    const sched = [{ date: "2026-12-01", title: "old" }, { date: "2026-12-12", title: "played", start: "15:00" }, { date: "2026-12-20", title: "next", start: "18:00" }, { date: "2026-12-15", title: "sooner" }];
    expect(upcomingGames(sched, [{ date: "2026-12-12" }], "2026-12-10").map((e) => e.title)).toEqual(["sooner", "next"]);
  });
});

describe("opponent fouls and cards on the gamecast", () => {
  it("appear in the stats and the play-by-play", () => {
    const pub = buildPublicGame({ opponent: "Jesuit" }, [{ id: "a", type: "opp_foul", ms: 60000 }, { id: "b", type: "opp_yellow", ms: 61000 }], () => ({}), 0);
    expect(pub.stats).toMatchObject({ oppFouls: 1, oppYellow: 1, oppRed: 0 });
    expect(pub.feed.map((r) => feedText(r, "Jesuit"))).toEqual(["Foul by Jesuit", "Yellow card — Jesuit"]);
  });
});

describe("long games and never-ended games", () => {
  it("keeps every goal and card when the play-by-play is trimmed", async () => {
    const { trimFeed } = await import("./gamecast.js");
    const feed = [{ t: "goal", min: 3 }, { t: "yellow", min: 5 }, ...Array.from({ length: 300 }, (_, i) => ({ t: "foul", min: 10 + i }))];
    const out = trimFeed(feed, 150);
    expect(out.length).toBe(152);
    expect(out[0].t).toBe("goal");
    expect(out[1].t).toBe("yellow");
  });
  it("shows a game still live on an earlier day as final", async () => {
    const { seasonView } = await import("./gamecast.js");
    const v = seasonView({ a: { date: "2026-12-01", status: "live", us: 1, them: 0 } }, "2026-12-03");
    expect(v.liveId).toBe("");
    expect(v.list[0].status).toBe("final");
  });
});

describe("pro stats page", () => {
  it("ranks ties as T3 and says how many more are tied", async () => {
    const { seasonPlayers, rankRows } = await import("./gamecast.js");
    const box = [{ n: "A", j: "1", p: 1, g: 5 }, { n: "B", j: "2", p: 1, g: 4 }, { n: "C", j: "3", p: 1, g: 2 }, { n: "D", j: "4", p: 1, g: 2 }, { n: "E", j: "5", p: 1, g: 2 }, { n: "F", j: "6", p: 1, g: 2 }, { n: "G", j: "7", p: 1, g: 0 }];
    const { rows, more } = rankRows(seasonPlayers([box]), "g", 5);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 3, 3]);
    expect(rows[2].tied).toBe(true);
    expect(more).toBe(1);
  });
  it("counts games played and shots on target", async () => {
    const { seasonPlayers } = await import("./gamecast.js");
    const p = seasonPlayers([[{ n: "A", j: "9", p: 1, g: 1, sh: 3, on: 2 }], [{ n: "A", j: "9", p: 1, g: 0, sh: 0, on: 0 }], [{ n: "A", j: "9", g: 1, sh: 1 }]]);
    expect(p[0]).toMatchObject({ gp: 3, g: 2, sh: 4, on: 2, onShots: 3, pts: 4 });
  });
  it("puts everyone who played in the box score, even with no stats", () => {
    const pub = buildPublicGame({ ...game, starters: ["a", "b"] }, [], (u) => people[u]);
    expect(pub.box.map((r) => r.n).sort()).toEqual(["Conor Byers", "Will Osborne"]);
    expect(pub.box.every((r) => r.p === 1)).toBe(true);
  });
});

describe("upcoming games on a doubleheader day", () => {
  it("only hides the scheduled game whose opponent already has a result that day", () => {
    const sched = [{ date: "2026-12-12", title: "vs Jesuit", start: "15:00" }, { date: "2026-12-12", title: "vs Xavier", start: "18:00" }];
    expect(upcomingGames(sched, [{ date: "2026-12-12", opponent: "Jesuit" }], "2026-12-12").map((e) => e.title)).toEqual(["vs Xavier"]);
  });
});

// ── Phase 1 audit fix A9: public box score uses the app's shot definition ──
describe("audit fixes 2026-12-20 (gamecast)", () => {
  const g = { id: "g1", status: "final", starters: ["a"], clock: { running: false, elapsedMs: 80 * 60000 } };
  const A = (type, ms, x = {}) => ({ id: `${type}${ms}`, gameId: "g1", type, ms, ts: 1e12 + ms, ...x });
  it("A9 blocked shots count as shots (not on target), as in the app", () => {
    const ev = [A("shot_blocked", 60000, { uid: "a" }), A("goal", 120000, { uid: "a" }), A("goal", 180000, { how: "own" })];
    const row = buildPublicGame(g, ev, (u) => ({ name: u, num: "1" })).box.find((r) => r.n === "a");
    expect(row).toMatchObject({ sh: 2, on: 1, g: 1 });
  });
  it("public assists need their goal", () => {
    const goal = A("goal", 60000, { uid: "a" });
    const ev = [goal, { ...A("assist", 60000, { uid: "b" }), ts: goal.ts + 1 }, A("assist", 600000, { uid: "b" })];
    const pub = buildPublicGame({ ...g, starters: ["a", "b"] }, ev, (u) => ({ name: u, num: "1" }));
    expect(pub.box.find((r) => r.n === "b").a).toBe(1);
    expect(pub.feed.find((r) => r.t === "goal").a).toMatchObject({ name: "b" });
  });
});
