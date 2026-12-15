import { describe, expect, it } from "vitest";
import { buildWellnessCompliance, daysAgoKey } from "./wellnessCompliance";

const today = "2026-12-14";
const players = [
  { id: "a", name: "Alex Regular", email: "alex@x.com", role: "player" },
  { id: "b", name: "Ben Sometimes", email: "ben@x.com", role: "player" },
  { id: "c", name: "Cal Never", email: "cal@x.com", role: "player" },
  { id: "d", name: "Dan Stale", email: "dan@x.com", role: "player" },
  { id: "coach", name: "Coach", email: "coach@x.com", role: "admin" },
];
const checkins = [
  { uid: "a", date: "2026-12-14" },
  { uid: "a", date: "2026-12-13" },
  { uid: "a", date: "2026-12-08" }, // 7th day of the 7-day window
  { uid: "a", date: "2026-12-07" }, // outside 7, inside 14
  { uid: "a", date: "2026-12-01" }, // 14th day of the 14-day window
  { uid: "a", date: "2026-11-30" }, // outside both
  { uid: "a", date: "2026-12-14" }, // duplicate doc, must not double-count
  { uid: "b", date: "2026-12-12" },
  { uid: "d", date: "2026-11-20" },
  { uid: "ghost", date: "2026-12-14" }, // not on roster, ignored
];
const invites = [
  { email: "alex@x.com", role: "player" },
  { email: "newkid@x.com", role: "player" },
  { email: "helper@x.com", role: "admin" },
];

describe("daysAgoKey", () => {
  it("walks back whole days", () => {
    expect(daysAgoKey(today, 6)).toBe("2026-12-08");
    expect(daysAgoKey(today, 13)).toBe("2026-12-01");
  });
});

describe("buildWellnessCompliance", () => {
  const out = buildWellnessCompliance({ players, invites, checkins, today });

  it("excludes staff and counts only roster players", () => {
    expect(out.total).toBe(4);
    expect(out.rows.map((r) => r.uid)).not.toContain("coach");
  });

  it("counts 7/14-day windows inclusively, deduped", () => {
    const alex = out.rows.find((r) => r.uid === "a");
    expect(alex.loggedToday).toBe(true);
    expect(alex.days7).toBe(3);
    expect(alex.days14).toBe(5);
    expect(alex.lastLogged).toBe("2026-12-14");
  });

  it("groups does vs doesn't, longest-silent first", () => {
    expect(out.loggedToday.map((r) => r.uid)).toEqual(["a"]);
    expect(out.notToday.map((r) => r.uid)).toEqual(["c", "d", "b"]);
    expect(out.loggedTodayCount).toBe(1);
    expect(out.neverCount).toBe(1);
  });

  it("flags never-logged and stale players", () => {
    const cal = out.rows.find((r) => r.uid === "c");
    expect(cal.neverLogged).toBe(true);
    expect(cal.lastLogged).toBeNull();
    const dan = out.rows.find((r) => r.uid === "d");
    expect(dan.days14).toBe(0);
    expect(dan.lastLogged).toBe("2026-11-20");
  });

  it("separates invited players who haven't signed up", () => {
    expect(out.notSignedUp.map((r) => r.email)).toEqual(["newkid@x.com"]);
  });
});
