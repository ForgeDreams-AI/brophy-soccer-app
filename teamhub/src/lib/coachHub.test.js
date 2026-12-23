import { describe, expect, it } from "vitest";
import { blockTimeline, coachPriority, compareWindows, finishedRows, INSIGHT_METRICS, nextGame, pooledWindow, rsvpCounts, validateLineup } from "./coachHub";
import { teamTotals } from "./gameStats";

const day = "2026-12-23";
const evs = [
  { id: "p1", date: day, start: "15:30", end: "17:00", type: "Practice" },
  { id: "g1", date: day, start: "19:00", end: "21:00", type: "Game" },
  { id: "x", date: day, start: "12:00", end: "13:00", type: "Game", cancelled: true },
  { id: "p2", date: "2026-12-24", start: "15:30", type: "Practice" },
  { id: "e1", date: "2026-12-26", start: "09:00", type: "Team event" },
  { id: "mine", date: day, start: "10:00", type: "Lift", isPrivate: true },
];

describe("coachPriority", () => {
  it("a live match wins", () => {
    expect(coachPriority({ liveGames: [{ id: "L" }], events: evs, todayKey: day, nowHM: "08:00" })).toMatchObject({ kind: "live", game: { id: "L" } });
  });
  it("a game today beats an earlier practice", () => {
    expect(coachPriority({ events: evs, todayKey: day, nowHM: "08:00" })).toMatchObject({ kind: "game", ev: { id: "g1" } });
  });
  it("after today's game, the next practice", () => {
    expect(coachPriority({ events: evs, todayKey: day, nowHM: "21:30" })).toMatchObject({ kind: "practice", ev: { id: "p2" } });
  });
  it("then any team event, never cancelled or personal ones", () => {
    expect(coachPriority({ events: evs, todayKey: "2026-12-25", nowHM: "08:00" })).toMatchObject({ kind: "event", ev: { id: "e1" } });
    expect(coachPriority({ events: [evs[2], evs[5]], todayKey: day, nowHM: "08:00" }).kind).toBe("none");
  });
  it("nextGame skips the one already shown", () => {
    expect(nextGame(evs, day, "08:00", "g1")).toBeNull();
    expect(nextGame(evs, day, "08:00").id).toBe("g1");
  });
});

describe("blockTimeline", () => {
  const blocks = [{ dur: "12" }, { dur: "18" }, { dur: "25" }, { dur: "30" }, { dur: "5" }];
  it("starts each block after the ones before it", () => {
    const t = blockTimeline("15:30", blocks, "17:00");
    expect(t.rows.map((r) => r.at)).toEqual(["15:30", "15:42", "16:00", "16:25", "16:55"]);
    expect(t.total).toBe(90);
    expect(t.over).toBe(0);
  });
  it("warm-up 12 → 13 makes 91 minutes, every later block one minute later, and warns", () => {
    const t = blockTimeline("15:30", [{ dur: "13" }, ...blocks.slice(1)], "17:00");
    expect(t.total).toBe(91);
    expect(t.rows.map((r) => r.at)).toEqual(["15:30", "15:43", "16:01", "16:26", "16:56"]);
    expect(t.over).toBe(1);
    expect(t.endsAt).toBe("17:01");
  });
  it("no start time: totals only", () => {
    expect(blockTimeline("", blocks)).toMatchObject({ total: 90, over: 0, endsAt: "" });
  });
});

describe("rsvpCounts", () => {
  it("splits confirmed, declined and pending; ignores non-roster answers", () => {
    const r = rsvpCounts(["a", "b", "c", "d"], [{ uid: "a", status: "in" }, { uid: "b", status: "out" }, { uid: "zz", status: "in" }]);
    expect(r).toEqual({ confirmed: 1, declined: 1, pending: 2, total: 4 });
  });
});

describe("pooledWindow", () => {
  // Brief fixture: last five shots 11,14,10,13,16 with 4,6,3,5,6 on target.
  const g = (i) => ({ id: `g${i}`, date: `2026-11-${String(10 + i).padStart(2, "0")}` });
  const last = [[11, 4], [14, 6], [10, 3], [13, 5], [16, 6]];
  const prev = [[9, 3], [8, 2], [10, 4], [9, 3], [9, 3]];
  const rows = [...prev, ...last].map(([den, num], i) => ({ game: g(i), num, den }));
  it("pools numerators and denominators", () => {
    const a = pooledWindow(rows, 0, 5);
    expect([a.num, a.den]).toEqual([24, 64]);
    expect(a.rate).toBeCloseTo(0.375);
    expect(a.perGame).toBeCloseTo(4.8);
    const b = pooledWindow(rows, 5, 5);
    expect([b.num, b.den]).toEqual([15, 45]);
    expect(b.rate).toBeCloseTo(0.3333, 3);
    expect(b.perGame).toBeCloseTo(3.0);
  });
  it("is not the mean of per-game percentages", () => {
    const mean = last.reduce((s, [d, n]) => s + n / d, 0) / 5;
    expect(pooledWindow(rows, 0, 5).rate).not.toBeCloseTo(mean, 4);
  });
  it("short windows report the real game count", () => {
    expect(pooledWindow(rows.slice(0, 3), 0, 5).games).toBe(3);
    expect(pooledWindow([], 0, 5)).toMatchObject({ games: 0, rate: null, perGame: null });
  });
});


describe("Insights windows on real game events", () => {
  const games = Array.from({ length: 7 }, (_, i) => ({ id: `g${i}`, date: `2026-11-${String(10 + i).padStart(2, "0")}`, status: i === 6 ? "live" : "final", homeAway: i % 2 ? "away" : "home" }));
  const ev = (gameId, type, n) => Array.from({ length: n }, (_, k) => ({ gameId, type, uid: "p", ms: k, ts: k }));
  const events = games.flatMap((g, i) => [...ev(g.id, "shot_on", 2), ...ev(g.id, "shot_off", i), ...ev(g.id, "goal", 1)]);
  it("counts a goal once as a shot on target and skips unfinished games", () => {
    const rows = finishedRows(games, events, teamTotals);
    expect(rows).toHaveLength(6);
    expect(rows[0].t).toMatchObject({ shots: 3 + 5, shotsOn: 3, goals: 1 });
    const pct = compareWindows(rows, INSIGHT_METRICS[0], 5);
    expect(pct.last.games).toBe(5);
    expect(pct.prev.games).toBe(1);
    // last five: games 5..1 → shots 8+7+6+5+4 = 30, on target 15.
    expect([pct.last.num, pct.last.den]).toEqual([15, 30]);
    expect(pct.last.value).toBeCloseTo(0.5);
  });
  it("venue filter", () => {
    expect(finishedRows(games, events, teamTotals, "away").every((r) => r.game.homeAway === "away")).toBe(true);
    expect(finishedRows(games, events, teamTotals, "home")).toHaveLength(3);
  });
});

describe("validateLineup", () => {
  const ok = [{ label: "GK", uid: "k" }, ...["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((u) => ({ label: "", uid: u }))];
  it("passes a full, valid line-up", () => { expect(validateLineup(ok)).toEqual([]); });
  it("flags empty spots, missing keeper, duplicates and unavailable players", () => {
    const bad = [{ label: "GK", uid: "" }, { label: "", uid: "a" }, { label: "", uid: "a" }, { label: "", uid: "" }];
    expect(validateLineup(bad, { unavailable: ["a"], nameOf: (u) => u.toUpperCase() })).toEqual([
      "2 spots are empty", "No keeper picked", "A is in the line-up 2 times", "A said they can't play",
    ]);
  });
});
