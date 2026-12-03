import { describe, expect, it } from "vitest";
import { addDaysKey, repeatDates } from "./calendar";
import { cleanEntries, personalRecords } from "./liftlog";
import { planPublished } from "./shared";

describe("repeating events", () => {
  it("lists every chosen weekday up to the end date", () => {
    // 2026-12-07 is a Monday.
    expect(repeatDates("2026-12-07", [1, 3, 5], "2026-12-18")).toEqual(["2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18"]);
    expect(repeatDates("2026-12-07", [1], "2026-12-06")).toEqual([]);
    expect(repeatDates("2026-12-07", [], "2026-12-30")).toEqual([]);
    expect(addDaysKey("2026-12-31", 1)).toBe("2027-01-01");
  });
});
describe("lift log", () => {
  it("keeps only sets with reps", () => {
    expect(cleanEntries([{ exerciseId: "sq", name: "Squat", sets: [{ weight: "185", reps: "5" }, { weight: "", reps: "" }] }, { name: "Plank", sets: [{ weight: "", reps: "" }] }]))
      .toEqual([{ exerciseId: "sq", name: "Squat", sets: [{ weight: 185, reps: 5 }] }]);
  });
  it("finds the best lift per exercise", () => {
    const prs = personalRecords([
      { date: "2026-11-01", entries: [{ exerciseId: "sq", name: "Squat", sets: [{ weight: 185, reps: 5 }] }] },
      { date: "2026-11-08", entries: [{ exerciseId: "sq", name: "Squat", sets: [{ weight: 205, reps: 3 }, { weight: 135, reps: 10 }] }] },
    ]);
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({ name: "Squat", weight: 205, reps: 3, date: "2026-11-08" });
  });
});

describe("published to players", () => {
  it("older plans stay visible; the switch decides once it has been set", () => {
    expect(planPublished({ published: false })).toBe(true);
    expect(planPublished({ published: false, publishSet: true })).toBe(false);
    expect(planPublished({ published: true, publishSet: true })).toBe(true);
    expect(planPublished(null)).toBe(false);
  });
});
