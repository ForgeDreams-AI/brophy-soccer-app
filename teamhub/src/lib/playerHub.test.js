import { describe, expect, it } from "vitest";
import { durationMin, keptGoal, liftsThisWeek, myAppearances, nextEvent, trend, weekDays, windowTotals } from "./playerHub";

const game = (id, date, extra = {}) => ({ id, date, status: "final", starters: ["me"], clock: { running: false, elapsedMs: 80 * 60000 }, ...extra });
const ev = (gameId, type, uid = "me", ms = 1000) => ({ gameId, type, uid, ms, ts: ms });

describe("myAppearances", () => {
  it("lists finished games the player appeared in, newest first", () => {
    const games = [game("g1", "2026-12-01"), game("g2", "2026-12-08"), game("g3", "2026-12-10", { status: "live" }), game("g4", "2026-12-12", { starters: ["other"] })];
    const events = [ev("g1", "key_pass"), ev("g2", "goal"), ev("g2", "opp_goal", null), ev("g4", "pass", "other")];
    const apps = myAppearances(games, events, "me");
    expect(apps.map((a) => a.game.id)).toEqual(["g2", "g1"]); // g3 not final, g4 never on
    expect(apps[0].line.goal).toBe(1);
    expect(apps[0].line.minutes).toBe(80);
    expect(apps[0].score).toEqual({ us: 1, them: 1 });
  });
  it("counts a sub who only logged an action", () => {
    const games = [game("g1", "2026-12-01", { starters: [] })];
    expect(myAppearances(games, [ev("g1", "tackle")], "me")).toHaveLength(1);
  });
  it("is empty with no uid", () => {
    expect(myAppearances([game("g1", "2026-12-01")], [], "")).toEqual([]);
  });
});

describe("windows", () => {
  const games = Array.from({ length: 7 }, (_, i) => game(`g${i}`, `2026-11-${String(10 + i).padStart(2, "0")}`));
  const events = games.map((g, i) => ev(g.id, i % 2 ? "key_pass" : "won"));
  const apps = myAppearances(games, events, "me");
  it("last five and previous five never overlap, and report the real game count", () => {
    const last = windowTotals(apps, 0, 5), prev = windowTotals(apps, 5, 5);
    expect(last.games).toBe(5);
    expect(prev.games).toBe(2); // only seven games so far
    expect(last.minutes + prev.minutes).toBe(7 * 80);
    expect(last.key_pass + prev.key_pass).toBe(3);
    expect(last.won + prev.won).toBe(4);
  });
  it("trend runs oldest to newest over the last five", () => {
    expect(trend(apps, "won").map((t) => t.gameId)).toEqual(["g2", "g3", "g4", "g5", "g6"]);
    expect(trend(apps, "won").map((t) => t.value)).toEqual([1, 0, 1, 0, 1]);
  });
  it("keptGoal only with saves", () => {
    expect(keptGoal(apps)).toBe(false);
    expect(keptGoal(myAppearances([game("k", "2026-12-01")], [ev("k", "save")], "me"))).toBe(true);
  });
});

describe("nextEvent", () => {
  const evs = [
    { id: "a", date: "2026-12-23", start: "09:00", end: "10:00" },
    { id: "b", date: "2026-12-23", start: "15:30", end: "17:00" },
    { id: "c", date: "2026-12-24", start: "08:00" },
    { id: "x", date: "2026-12-23", start: "12:00", end: "13:00", cancelled: true },
  ];
  it("skips what already ended today and anything cancelled", () => {
    expect(nextEvent(evs, "2026-12-23", "11:00").id).toBe("b");
  });
  it("falls through to a later day after today's last event", () => {
    expect(nextEvent(evs, "2026-12-23", "18:00").id).toBe("c");
  });
  it("is null when nothing is coming", () => {
    expect(nextEvent(evs, "2026-12-25", "08:00")).toBeNull();
  });
});

describe("dates", () => {
  it("duration from start and end", () => {
    expect(durationMin("15:30", "17:00")).toBe(90);
    expect(durationMin("15:30", "")).toBeNull();
    expect(durationMin("17:00", "15:00")).toBeNull();
  });
  it("Monday-to-Sunday week, across a month end", () => {
    expect(weekDays("2026-12-31")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(weekDays("2026-12-28")[0]).toBe("2026-12-28");
    expect(weekDays("2027-01-03")[0]).toBe("2026-12-28");
  });
  it("lifts this week count each log once", () => {
    const lifts = [{ date: "2026-12-21" }, { date: "2026-12-23" }, { date: "2026-12-23" }, { date: "2026-12-20" }];
    expect(liftsThisWeek(lifts, "2026-12-23")).toBe(3);
  });
});
