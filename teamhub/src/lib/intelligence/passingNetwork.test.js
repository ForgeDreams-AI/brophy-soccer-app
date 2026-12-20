import { describe, it, expect } from "vitest";
import { passingNetwork, betweenness, sharedMs } from "./passingNetwork";
import { prepareGame } from "./confidence";
import { mkGame, E, M, pass, acpGame } from "./__fixtures__/synthetic";

const net = (specs, opts) => {
  const pairs = specs.map(([g, ev, review]) => prepareGame(g, ev, review));
  return passingNetwork(pairs.map((p) => p.norm), pairs.map((p) => p.lineup), opts);
};

describe("passing network", () => {
  it("directed edges with counts, inferred counts and per-80 normalised by shared minutes", () => {
    const n = net([[mkGame(), [E("sub", 40 * M, { outUid: "s2", inUid: "b1" }), pass(M, "s1", "s2"), pass(2 * M, "s1", "s2"), pass(3 * M, "s2", "s1"), pass(50 * M, "s1", "b1")]]]);
    const e = (f, t) => n.edges.find((x) => x.from === f && x.to === t);
    expect(e("s1", "s2")).toMatchObject({ count: 2, inferredCount: 2, games: 1, sharedMinutes: 40 });
    expect(e("s1", "s2").per80Together).toBe(4);
    expect(e("s2", "s1").count).toBe(1);
    expect(e("s1", "b1")).toMatchObject({ count: 1, sharedMinutes: 40, per80Together: 2 });
    expect(n.players.s1).toMatchObject({ sent: 3, received: 1, outDegree: 2, inDegree: 1, uniqueConnections: 2 });
    expect(n.totals).toMatchObject({ passes: 4, inferred: 4, connections: 3, players: 3 });
    expect(n.density).toBe(3 / 6);
    expect(n.topDistributors[0].uid).toBe("s1");
    expect(n.caveat).toMatch(/missed tap/);
  });
  it("review-added passes are not inferred; self-passes and unknown recipients are reported, not linked", () => {
    const n = net([[mkGame(), [pass(M, "s1", "s2"), E("pass", 2 * M, { uid: "s3", toUid: "s3", id: "self" }), E("pass", 3 * M, { uid: "s3", id: "norecv" })], { added: [{ id: "add1", type: "pass", uid: "s1", toUid: "s2", ms: 4 * M }] }]]);
    expect(n.edges[0]).toMatchObject({ from: "s1", to: "s2", count: 2, inferredCount: 1 });
    expect(n.issues).toEqual({ selfPasses: ["self"], unknownRecipient: ["norecv"] });
  });
  it("passes inside possessions ending in a shot are counted per link", () => {
    const n = net([[mkGame(), [pass(M, "s1", "s2"), E("shot_off", M + 5000, { uid: "s2" }), pass(2 * M, "s1", "s2"), E("lost", 2 * M + 3000, { uid: "s2", prevSide: "us" })]]]);
    expect(n.edges[0]).toMatchObject({ count: 2, shotChainCount: 1 });
  });
  it("pools games and counts games per link; live games skipped", () => {
    const g2 = mkGame({ id: "g2", date: "2026-12-18" });
    const n = net([[mkGame(), [pass(M, "s1", "s2")]], [g2, [{ ...pass(M, "s1", "s2"), gameId: "g2" }]], [mkGame({ id: "g3", status: "live" }), [{ ...pass(M, "s1", "s2"), gameId: "g3" }]]]);
    expect(n.games).toBe(2);
    expect(n.edges[0]).toMatchObject({ count: 2, games: 2, sharedMinutes: 160 });
  });
  it("ACP-shaped game: 398 passes, every one inferred", () => {
    const { game, events } = acpGame();
    const n = net([[game, events]]);
    expect(n.totals.passes).toBe(398);
    expect(n.totals.inferredShare).toBe(1);
    expect(n.edges.reduce((s, e) => s + e.shotChainCount, 0)).toBeGreaterThan(0);
    for (const e of n.edges) expect(e.sharedMinutes).toBeGreaterThan(0);
  });
  it("empty: nothing to show, ratios null", () => {
    const n = net([[mkGame(), []]]);
    expect(n.edges).toEqual([]); expect(n.density).toBeNull(); expect(n.concentration).toBeNull();
  });
});

describe("betweenness (Brandes, distance = 1 / count)", () => {
  it("a line a → b → c: b sits on the only path", () => {
    const b = betweenness(["a", "b", "c"], [{ from: "a", to: "b", count: 1 }, { from: "b", to: "c", count: 1 }]);
    expect(b).toEqual({ a: 0, b: 0.5, c: 0 });
  });
  it("heavier links are shorter: a→c direct (1 pass, distance 1) loses to a→b→c (5 + 5 passes, distance 0.4)", () => {
    const b = betweenness(["a", "b", "c"], [{ from: "a", to: "c", count: 1 }, { from: "a", to: "b", count: 5 }, { from: "b", to: "c", count: 5 }]);
    expect(b.b).toBe(0.5);
  });
  it("equal shortest paths split the credit", () => {
    const b = betweenness(["a", "b", "c", "d"], [{ from: "a", to: "b", count: 1 }, { from: "a", to: "c", count: 1 }, { from: "b", to: "d", count: 1 }, { from: "c", to: "d", count: 1 }]);
    expect(b.b).toBeCloseTo(0.5 / 6, 12); expect(b.c).toBeCloseTo(0.5 / 6, 12);
  });
  it("shared minutes = overlap of on-field spells", () => {
    expect(sharedMs([{ from: 0, to: 40 }, { from: 60, to: 80 }], [{ from: 30, to: 70 }])).toBe(20);
  });
});
