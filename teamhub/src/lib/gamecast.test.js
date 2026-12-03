import { describe, expect, it } from "vitest";
import { buildPublicGame, feedText, newShareId } from "./gamecast.js";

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
