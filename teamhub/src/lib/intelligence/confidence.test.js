import { describe, it, expect } from "vitest";
import { sampleLabel, sampleLabelMs, coverageText, coverageShare, clockText, windowNote, prepareGame, prepareSeason } from "./confidence";
import { mkGame, E, M } from "./__fixtures__/synthetic";

describe("sample labels", () => {
  it("levels by minutes and games", () => {
    expect(sampleLabel(0, 0).level).toBe("none");
    expect(sampleLabel(40, 1).level).toBe("very_small");
    expect(sampleLabel(80, 1).level).toBe("very_small");
    expect(sampleLabel(160, 2).level).toBe("small");
    expect(sampleLabel(300, 4).level).toBe("moderate");
    expect(sampleLabel(600, 8)).toEqual({ level: "season", text: "Season sample (8 games, 600 min)" });
    expect(sampleLabelMs(45 * M, 1).text).toBe("Very small sample (1 game, 45 min)");
  });
});

describe("coverage", () => {
  it("text and share", () => {
    expect(coverageText(9, 11)).toBe("9 of 11 mapped (2 missing)");
    expect(coverageText(11, 11)).toBe("All 11 mapped");
    expect(coverageText(0, 0)).toBe("None recorded");
    expect(coverageShare(0, 0)).toBeNull();
    expect(coverageShare(3, 4)).toBe(0.75);
  });
});

describe("clock and windows", () => {
  it("mm:ss, past 59 minutes, null when unknown", () => {
    expect(clockText(0)).toBe("00:00");
    expect(clockText(83 * M + 7000)).toBe("83:07");
    expect(clockText(null)).toBeNull();
  });
  it("window notes", () => {
    expect(windowNote("Last 5", 5, 5)).toBeNull();
    expect(windowNote("Last 5", 2, 5)).toBe("Last 5: only 2 of 5 games available");
    expect(windowNote("Last 5", 0, 5)).toBe("Last 5: no games yet");
  });
});

describe("prepareGame / prepareSeason", () => {
  it("normalises and reconstructs the line-up", () => {
    const { norm, lineup } = prepareGame(mkGame(), [E("goal", M, { uid: "s1" })]);
    expect(norm.events).toHaveLength(1);
    expect(lineup.minutesMs.s1).toBe(80 * M);
  });
  it("season newest first", () => {
    const s = prepareSeason([mkGame({ id: "a", date: "2026-12-01" }), mkGame({ id: "b", date: "2026-12-09" })], {});
    expect(s.map((p) => p.norm.game.id)).toEqual(["b", "a"]);
  });
});
