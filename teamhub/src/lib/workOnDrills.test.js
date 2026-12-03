import { describe, expect, it } from "vitest";
import { drillsForWorkOn, practiceBlockFor, topicOf } from "./workOnDrills.js";

const drills = [
  { id: "a", name: "Finishing circuit", cat: "Finishing", tags: ["shooting"] },
  { id: "b", name: "4v2 rondo", cat: "Possession in the middle third", desc: "first touch and support angles" },
  { id: "c", name: "Corner defending", cat: "Set pieces" },
  { id: "d", name: "Coaching point", cat: "Finishing", kind: "point" },
  { id: "e", name: "Full session A", cat: "Full Practices", desc: "finish shoot shot" },
];

describe("drillsForWorkOn", () => {
  it("reads the topic from the line", () => {
    expect(topicOf("Shot quality: 20% of shots were on target — work on…")).toBe("shot quality");
  });
  it("suggests only real drills that fit the topic", () => {
    expect(drillsForWorkOn("Shot quality: x", drills).map((d) => d.id)).toEqual(["a"]);
    expect(drillsForWorkOn("Keeping the ball: x", drills).map((d) => d.id)).toEqual(["b"]);
    expect(drillsForWorkOn("Set pieces against: x", drills).map((d) => d.id)).toEqual(["c"]);
  });
  it("returns nothing for an unknown topic or an empty library", () => {
    expect(drillsForWorkOn("Something else: x", drills)).toEqual([]);
    expect(drillsForWorkOn("Shot quality: x", [])).toEqual([]);
  });
  it("builds a practice block", () => {
    expect(practiceBlockFor(drills[0], "n")).toEqual({ drillId: "a", name: "Finishing circuit", cat: "Finishing", dur: "", phase: "", notes: "n" });
  });
});
