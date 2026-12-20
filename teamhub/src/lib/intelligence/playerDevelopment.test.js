import { describe, it, expect } from "vitest";
import { developmentSummary, windowSummary } from "./playerDevelopment";
import { normalizeGame } from "./eventNormalization";
import { reconstructLineup } from "./lineups";
import { pilotRatings } from "./playerRatings";
import { formationSlots } from "../formations";

// A rating shaped like a pilotRatings() entry.
const R = (score, { minutes = 80, role = "CM", cats = {}, eligible = minutes >= 20 } = {}) => ({
  score, minutes, eligible, roles: [{ role, minutes }],
  categories: Object.fromEntries(Object.entries(cats).map(([c, v]) => [c, v == null ? { supported: false, score: null } : { supported: true, score: v }])),
});
const G = (i, rating) => ({ gameId: `g${i}`, date: `2026-12-${String(i).padStart(2, "0")}`, rating });

describe("development windows", () => {
  const season = [1, 2, 3, 4, 5, 6, 7].map((i) => G(i, R(5 + i * 0.3, { cats: { ballSecurity: 5.8, defending: 7.2, finishing: 6.2, duels: null } })));
  it("last 3 vs previous 3 with appearances and minutes for both windows", () => {
    const d = developmentSummary("p", season);
    expect(d.last3VsPrevious3.last).toMatchObject({ appearances: 3, minutes: 240, gameIds: ["g7", "g6", "g5"] });
    expect(d.last3VsPrevious3.previous).toMatchObject({ appearances: 3, minutes: 240, gameIds: ["g4", "g3", "g2"] });
    expect(d.last3VsPrevious3.delta).toBeCloseTo(0.9, 9);
    expect(d.windows.last5.appearances).toBe(5);
    expect(d.windows.season.score).toBeCloseTo(5 + 4 * 0.3, 9);
  });
  it("windows are minutes-weighted and skip games the player missed", () => {
    const w = windowSummary([G(1, R(8, { minutes: 10 })), G(2, R(6, { minutes: 70 }))]);
    expect(w.score).toBeCloseTo((8 * 10 + 6 * 70) / 80, 12);
    const d = developmentSummary("p", [G(1, null), G(2, R(6)), G(3, { minutes: 0, score: null })]);
    expect(d.appearances).toBe(1);
    expect(d.last3VsPrevious3.delta).toBeNull();
  });
  it("best/worst only from eligible games; consistency needs 3", () => {
    const d = developmentSummary("p", [G(1, R(9.5, { minutes: 10 })), G(2, R(6.1)), G(3, R(7.4))]);
    expect(d.best.gameId).toBe("g3"); expect(d.worst.gameId).toBe("g2");
    expect(d.consistency.stdDev).toBeNull();
    const e = developmentSummary("p", season);
    expect(e.consistency.stdDev).toBeGreaterThan(0);
  });
  it("role changes and minutes by role", () => {
    const d = developmentSummary("p", [G(1, R(6, { role: "CB" })), G(2, R(6, { role: "CB" })), G(3, R(6, { role: "CDM" }))]);
    expect(d.roleChanges).toEqual([{ gameId: "g3", date: "2026-12-03", from: "CB", to: "CDM" }]);
    expect(d.roleMinutes).toEqual({ CB: 160, CDM: 80 });
    expect(d.mainRole).toBe("CB");
  });
});

describe("strengths and priorities", () => {
  it("up to three of each, with evidence and a measurable goal", () => {
    const season = [1, 2, 3, 4].map((i) => G(i, R(6.5, { cats: { ballSecurity: 5.8, defending: 7.2, finishing: 6.2, duels: null } })));
    const d = developmentSummary("p", season);
    expect(d.strengths.map((s) => s.category)).toEqual(["defending"]);
    expect(d.strengths[0].evidence).toHaveLength(4);
    expect(d.priorities.map((p) => p.category)).toEqual(["ballSecurity"]);
    expect(d.priorities[0].goal.text).toBe("Raise ball security from 5.8 to 6.5 over the next 3 games");
    // untracked categories never become a priority
    expect(d.priorities.some((p) => p.category === "duels")).toBe(false);
  });
  it("nothing when evidence is thin", () => {
    const d = developmentSummary("p", [G(1, R(6, { cats: { ballSecurity: 4 } })), G(2, R(6, { cats: { ballSecurity: 4 } }))]);
    expect(d.strengths).toEqual([]); expect(d.priorities).toEqual([]);
    expect(d.evidenceNote).toMatch(/Not enough evidence/);
  });
  it("a category needs 3 supported games even when the player has more", () => {
    const season = [1, 2, 3, 4].map((i) => G(i, R(6.5, { cats: { duels: i <= 2 ? 8 : null, defending: 6.2 } })));
    expect(developmentSummary("p", season).strengths).toEqual([]);
  });
  it("low-weight categories for the role are not priorities", () => {
    const season = [1, 2, 3].map((i) => G(i, R(6.5, { role: "CB", cats: { finishing: 4.5 } })));
    expect(developmentSummary("p", season).priorities).toEqual([]); // finishing is 5% for a CB
  });
});

describe("works on real pilot ratings", () => {
  it("summarises pilotRatings across games", () => {
    const U = ["gk", "lb", "cb1", "cb2", "rb", "dm", "cm1", "cm2", "lw", "st", "rw"];
    const slots = formationSlots("4-3-3").map((s, i) => ({ ...s, uid: U[i] }));
    const per = [1, 2, 3].map((i) => {
      const g = { id: `g${i}`, status: "final", date: `2026-12-1${i + 5}`, slots, starters: U, clock: { elapsedMs: 80 * 60000 } };
      const ev = Array.from({ length: 4 * i }, (_, k) => ({ id: `g${i}w${k}`, gameId: g.id, type: "won", uid: "cb1", ms: 60000 + k * 10000 }));
      const norm = normalizeGame(g, ev);
      return { gameId: g.id, date: g.date, rating: pilotRatings(norm, reconstructLineup(norm), { now: 0 }).cb1 };
    });
    const d = developmentSummary("cb1", per);
    expect(d.appearances).toBe(3);
    expect(d.mainRole).toBe("CB");
    expect(d.windows.season.categories.defending.games).toBe(3);
    expect(d.best.gameId).toBe("g3");
  });
});
