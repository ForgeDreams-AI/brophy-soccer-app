import { describe, expect, it } from "vitest";
import { buildGameAnalysis } from "./gameAnalysis.js";

const names = { a: "Will Osborne", b: "Conor Byers", c: "Joey Fritz", k: "Brannen Marks", s: "Cade Cicalese" };
const nameOf = (u) => names[u];
const game = {
  id: "g", opponent: "Xavier", date: "2026-11-20", homeAway: "home", status: "final",
  starters: ["a", "b", "c", "k"], clock: { running: false, elapsedMs: 80 * 60000 },
  possession: { usMs: 100, themMs: 100, byHalf: { 1: { us: 60, them: 40 }, 2: { us: 40, them: 60 } } },
};
let n = 0;
const e = (type, extra = {}) => ({ id: `e${n++}`, gameId: "g", type, ms: (n + 1) * 60000, ts: n, half: n > 20 ? 2 : 1, ...extra });

describe("buildGameAnalysis", () => {
  const events = [
    e("pass", { uid: "a", toUid: "b" }), e("pass", { uid: "b", toUid: "a" }), e("pass", { uid: "a", toUid: "b" }),
    e("goal", { uid: "b", x: 0.5, y: 0.05 }), e("assist", { uid: "a" }),
    e("shot_off", { uid: "c", x: 0.5, y: 0.5 }), e("shot_off", { uid: "c", x: 0.1, y: 0.6 }),
    e("lost", { uid: "c" }), e("opp_shot"), e("lost", { uid: "c" }), e("opp_goal"),
    e("won", { uid: "a" }), e("shot_on", { uid: "a", x: 0.4, y: 0.2 }),
    e("save", { uid: "k" }),
    e("sub", { outUid: "c", inUid: "s" }), e("goal", { uid: "s", x: 0.5, y: 0.1 }),
  ];
  const { sections, text } = buildGameAnalysis(game, events, nameOf, 0);
  const sec = (t) => sections.find((s) => s.title === t);

  it("has the sections in spec order, only with data", () => {
    expect(sections.map((s) => s.title)).toEqual(["Result", "Standouts", "Attack", "Passing", "Turnovers", "Possession", "Subs", "Work on"]);
  });
  it("reports the result from the events", () => {
    expect(sec("Result").lines[0]).toMatch(/^Brophy 2–1 Xavier · Win/);
  });
  it("names only positive standouts", () => {
    const s = sec("Standouts").lines.join(" ");
    expect(s).toContain("Conor Byers: 1 goal");
    expect(s).toContain("Will Osborne");
    expect(s).not.toContain("Joey Fritz"); // only shots off target + lost balls
  });
  it("never names a player in Turnovers or Work on for a negative", () => {
    expect(sec("Turnovers").lines.join(" ")).not.toContain("Joey Fritz");
    expect(sec("Work on").lines.join(" ")).not.toContain("Joey Fritz");
    expect(sec("Turnovers").lines[0]).toMatch(/Lost the ball 2 times; 2 led straight to a Xavier shot and 1 goal/);
  });
  it("uses possession by half and subs before/after", () => {
    expect(sec("Possession").lines[0]).toMatch(/^50% possession overall — 1st half 60%/);
    expect(sec("Possession").lines[0]).toContain("2nd half 40%");
    expect(sec("Subs").lines.join(" ")).toContain("Cade Cicalese (1 goal for");
  });
  it("builds a plain text version", () => {
    expect(text).toContain("Result\n• Brophy 2–1 Xavier");
  });
  it("leaves out sections with no data (never guesses)", () => {
    const empty = buildGameAnalysis({ ...game, possession: null, starters: [] }, [], nameOf, 0);
    expect(empty.sections.map((s) => s.title)).toEqual(["Result"]);
    expect(empty.sections[0].lines[0]).toMatch(/0–0 Xavier · Draw/);
  });
  it("away games read opponent first", () => {
    const r = buildGameAnalysis({ ...game, homeAway: "away" }, events, nameOf, 0);
    expect(r.sections[0].lines[0]).toMatch(/^Xavier 1–2 Brophy · Win/);
  });
});
