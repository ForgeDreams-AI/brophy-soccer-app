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
    const titles = sections.map((s) => s.title);
    // Spec order preserved; extra sections slot in between.
    const spec = ["Result", "Standouts", "Attack", "Passing", "Turnovers", "Possession", "Subs", "Work on"];
    expect(titles.filter((t) => spec.includes(t))).toEqual(spec);
    expect(titles[0]).toBe("Summary");
    expect(titles).toContain("Key moments");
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
    expect(empty.sections.map((s) => s.title)).toEqual(["Summary", "Result"]);
    expect(empty.sections[1].lines[0]).toMatch(/0–0 Xavier · Draw/);
    expect(empty.sections[0].lines[0]).toBe("Drew 0–0 vs Xavier.");
  });
  it("summary gives the result and the clearest reasons", () => {
    expect(sec("Summary").lines[0]).toMatch(/^Won 2–1 vs Xavier/);
  });
  it("key moments list goals with minute, scorer and assist", () => {
    const km = sec("Key moments").lines;
    expect(km.some((l) => /′ ⚽ Goal — Conor Byers \(assist Will Osborne\)/.test(l))).toBe(true);
    expect(km.some((l) => /′ Xavier goal/.test(l))).toBe(true);
  });
  it("compares with the season only when there are 2+ other finished games", () => {
    expect(sec("Compared with the season")).toBeUndefined();
    const other = (id, goals) => ({ game: { id, status: "final", starters: [], clock: { elapsedMs: 0 } }, events: Array.from({ length: goals }, (_, i) => ({ id: `${id}${i}`, gameId: id, type: "goal", ms: i })) });
    const r = buildGameAnalysis(game, events, nameOf, 0, { others: [other("o1", 0), other("o2", 1)] });
    const c = r.sections.find((x) => x.title === "Compared with the season").lines[0];
    expect(c).toContain("vs the other 2 games");
    expect(c).toContain("Goals 2 (avg 0.5, better)");
    expect(c).toContain("Against 1 (avg 0, worse)");
  });
  it("keep doing lists data-backed positives", () => {
    const r = buildGameAnalysis(game, events.filter((x) => x.type !== "opp_goal" && x.type !== "opp_shot"), nameOf, 0);
    expect(r.sections.find((x) => x.title === "Keep doing").lines.join(" ")).toContain("Clean sheet");
  });
  it("adds pass direction when the game has positions", () => {
    const slots = [
      { id: "d", x: 0.4, y: 0.75, group: "DEF", label: "CB", uid: "a" },
      { id: "m", x: 0.5, y: 0.45, group: "MID", label: "CM", uid: "b" },
      { id: "f", x: 0.5, y: 0.15, group: "FWD", label: "ST", uid: "c" },
    ];
    const P = (u, t, ms) => ({ id: `p${ms}`, gameId: "g", type: "pass", uid: u, toUid: t, ms, half: 1 });
    const r = buildGameAnalysis({ ...game, formation: "4-3-3", slots }, [P("a", "b", 1), P("b", "c", 2), P("c", "b", 3), P("b", "a", 4), P("a", "b", 5)], nameOf, 0);
    const passing = r.sections.find((x) => x.title === "Passing").lines.join(" ");
    expect(passing).toMatch(/Direction \(4-3-3 positions\): 60% forward, 0% sideways, 40% back; 1 move with 2\+ forward passes in a row/);
  });
  it("away games read opponent first", () => {
    const r = buildGameAnalysis({ ...game, homeAway: "away" }, events, nameOf, 0);
    expect(r.sections.find((x) => x.title === "Result").lines[0]).toMatch(/^Xavier 1–2 Brophy · Win/);
    expect(r.sections[0].lines[0]).toMatch(/^Won 2–1 at Xavier/);
  });
});
