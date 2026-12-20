import { describe, expect, it } from "vitest";
import { formationSlots, assignStarters, slotTimeline, passDirection, passTactics, slotsFromLineup, arrangementAt } from "./formations.js";

describe("formationSlots", () => {
  it("4-3-3: GK + 10 spots with labels and groups", () => {
    const s = formationSlots("4-3-3");
    expect(s).toHaveLength(11);
    expect(s.map((x) => x.group).filter((g) => g === "DEF")).toHaveLength(4);
    expect(s.map((x) => x.label)).toEqual(expect.arrayContaining(["GK", "LB", "CB", "RB", "DM", "ST", "LW", "RW"]));
  });
  it("4-2-3-1 names deep and attacking midfield", () => {
    const labels = formationSlots("4-2-3-1").map((x) => x.label);
    expect(labels.filter((l) => l === "DM")).toHaveLength(2);
    expect(labels).toContain("AM");
  });
});

describe("assignStarters", () => {
  it("puts players in their position group, leftovers anywhere", () => {
    const pos = { g: "GK", d1: "DEF", d2: "DEF", f: "FWD" };
    const s = assignStarters(formationSlots("4-3-3"), ["f", "d1", "g", "d2", "x"], (u) => pos[u]);
    expect(s.find((x) => x.uid === "g").group).toBe("GK");
    expect(s.find((x) => x.uid === "d1").group).toBe("DEF");
    expect(s.find((x) => x.uid === "f").group).toBe("FWD");
    expect(s.some((x) => x.uid === "x")).toBe(true);
  });
});

describe("slotTimeline", () => {
  it("a sub takes the spot of the player going off", () => {
    const slots = [{ id: "a", x: 0.5, y: 0.7, group: "DEF", uid: "d" }, { id: "b", x: 0.5, y: 0.2, group: "FWD", uid: "f" }];
    const { bySlot, slotAt } = slotTimeline(slots, [{ type: "sub", outUid: "f", inUid: "s", ms: 1000 }], 5000);
    expect(bySlot.b.map((x) => x.uid)).toEqual(["f", "s"]);
    expect(slotAt("s", 2000).id).toBe("b");
    expect(slotAt("f", 500).id).toBe("b");
    expect(slotAt("f", 2000)).toBe(null);
  });
});

describe("slotTimeline with a chosen spot", () => {
  it("the sub plays the chosen spot and that player moves to the vacated one", () => {
    const slots = [{ id: "lm", x: 0.2, y: 0.45, group: "MID", uid: "mike" }, { id: "rb", x: 0.8, y: 0.75, group: "DEF", uid: "del" }];
    const { bySlot, slotAt } = slotTimeline(slots, [{ type: "sub", outUid: "mike", inUid: "sam", slotId: "rb", ms: 1000 }], 5000);
    expect(bySlot.rb.map((x) => x.uid)).toEqual(["del", "sam"]);
    expect(bySlot.lm.map((x) => [x.uid, !!x.moved])).toEqual([["mike", false], ["del", true]]);
    expect(slotAt("sam", 2000).id).toBe("rb");
    expect(slotAt("del", 2000).id).toBe("lm");
    expect(slotAt("del", 500).id).toBe("rb");
  });
});

describe("slotTimeline position change", () => {
  it("a move swaps two players' spots from that minute", () => {
    const slots = [{ id: "lb", x: 0.2, y: 0.75, group: "DEF", uid: "dan" }, { id: "cm", x: 0.5, y: 0.45, group: "MID", uid: "mo" }];
    const { slotAt } = slotTimeline(slots, [{ type: "move", uid: "dan", slotId: "cm", ms: 3000 }], 9000);
    expect(slotAt("dan", 1000).id).toBe("lb");
    expect(slotAt("dan", 4000).id).toBe("cm");
    expect(slotAt("mo", 4000).id).toBe("lb");
  });
});

describe("shape corrections after mass subs", () => {
  const slots = [{ id: "cb", x: 0.4, y: 0.75, group: "DEF", uid: "gavin" }, { id: "lw", x: 0.25, y: 0.15, group: "FWD", uid: "conor" }];
  // Tap-order pairing put Gavin's replacement (a forward) at CB and Conor's (a defender) at LW.
  const ev = [
    { id: "a", type: "sub", outUid: "gavin", inUid: "fwd2", ms: 1000, ts: 1 },
    { id: "b", type: "sub", outUid: "conor", inUid: "def2", ms: 1000, ts: 2 },
  ];
  it("arrangementAt shows who is where after the subs", () => {
    expect(arrangementAt(slots, ev, 1000)).toEqual({ cb: "fwd2", lw: "def2" });
  });
  it("a shape at that minute puts everyone in their real spot, with no phantom spells", () => {
    const { bySlot, slotAt } = slotTimeline(slots, [...ev, { id: "s", type: "shape", ms: 1000, ts: 9, assign: { cb: "def2", lw: "fwd2" } }], 5000);
    expect(slotAt("def2", 2000).id).toBe("cb");
    expect(slotAt("fwd2", 2000).id).toBe("lw");
    expect(bySlot.cb.map((x) => x.uid)).toEqual(["gavin", "def2"]);
    expect(bySlot.lw.map((x) => x.uid)).toEqual(["conor", "fwd2"]);
    expect(bySlot.cb[1].moved).toBeFalsy(); // came on, not a move
  });
});

describe("passDirection / passTactics", () => {
  const slots = slotsFromLineup([
    { id: "gk", label: "GK", x: 0.5, y: 0.92, uid: "g" },
    { id: "cb", x: 0.4, y: 0.745, uid: "d" }, { id: "rb", x: 0.8, y: 0.745, uid: "d2" },
    { id: "cm", x: 0.5, y: 0.45, uid: "m" }, { id: "st", x: 0.5, y: 0.155, uid: "f" },
  ]);
  const game = { slots };
  const P = (uid, toUid, ms) => ({ type: "pass", uid, toUid, ms });
  it("classifies by height", () => {
    const by = Object.fromEntries(slots.map((s) => [s.uid, s]));
    expect(passDirection(by.d, by.m)).toBe("forward");
    expect(passDirection(by.m, by.d)).toBe("back");
    expect(passDirection(by.d, by.d2)).toBe("sideways");
  });
  it("counts back passes by line, line-breaking passes and forward runs", () => {
    const t = passTactics(game, [
      P("d", "m", 1), P("m", "d", 2), // MID→DEF back pass
      P("d", "d2", 3), P("d2", "m", 4), P("m", "f", 5), // 2 forward in a row
      { type: "shot_off", uid: "f", ms: 6 },
      P("g", "f", 7), // GK → FWD skips lines
    ]);
    expect(t.total).toBe(6);
    expect(t.back).toBe(1);
    expect(t.backByLine["MID→DEF"]).toBe(1);
    expect(t.forwardRuns2).toBe(1);
    expect(t.longestForwardRun).toBe(2);
    expect(t.lineBreaking).toBe(1);
    expect(t.lineSkipping).toBe(1); // "positional line-skipping": same number, honest name
    expect(t.estimated).toBe(true);
    expect(t.perPlayer.m.forward).toBe(1);
  });
  it("returns null for games without a formation", () => {
    expect(passTactics({}, [P("a", "b", 1)])).toBe(null);
  });
});

describe("several subs at once, each with a chosen spot", () => {
  it("puts every sub in the spot picked for them, in any order", () => {
    const slots = [{ id: "s1", label: "LB", uid: "A" }, { id: "s2", label: "CM", uid: "B" }, { id: "s3", label: "RW", uid: "C" }, { id: "s4", label: "ST", uid: "D" }];
    const sub = (outUid, inUid, slotId, ts) => ({ type: "sub", outUid, inUid, slotId, ms: 60000, ts, subBatch: "b" });
    // X for A but plays CM, Y for B but plays RW, Z for C but plays LB.
    const events = [sub("A", "X", "s2", 1), sub("B", "Y", "s3", 2), sub("C", "Z", "s1", 3)];
    expect(arrangementAt(slots, events, 60000)).toEqual({ s1: "Z", s2: "X", s3: "Y", s4: "D" });
  });
});
