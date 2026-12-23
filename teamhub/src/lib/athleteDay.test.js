import {describe,it,expect} from "vitest";
import {cleanDay,loadFor,pastDays,athleteKey,readDays,readiness,withCheckin} from "./athleteDay";
it("keeps unknowns absent and preserves measured zero",()=>{
  expect(cleanDay({sleep:0})).toEqual({sleep:0});
  expect(loadFor({minutes:30})).toBeNull();
  expect(loadFor(cleanDay({minutes:"80",effort:8}))).toBe(640);
});
it("rejects invalid or empty entries",()=>{
  for(const value of [{},{sleep:25},{sleep:-1},{effort:11},{effort:2.3},{energy:"NaN"}]) expect(()=>cleanDay(value)).toThrow();
});
it("handles Phoenix day boundaries using calendar keys",()=>{
  expect(pastDays("2027-01-01")[6]).toBe("2026-12-26");
});
it("scopes account keys and does not silently overwrite corrupted records",()=>{
  expect(athleteKey("abc")).not.toBe(athleteKey("def"));
  expect(readDays({getItem:()=>null},"x")).toEqual({});
  expect(()=>readDays({getItem:()=>"invalid"},"x")).toThrow();
});
import {fuelByDay} from "./athleteDay";
it("ignores retired fields and needs two self reports",()=>{
 const d="2026-12-19";
 expect(readiness({[d]:{sleep:8,hrv:51}},d).score).toBeNull();
 expect(readiness({[d]:{sleep:8,sore:1,energy:5,hrv:51}},d).score).toBe(100);
 expect(readDays({getItem:()=>JSON.stringify({[d]:{hrv:5}})},"k")).toEqual({});
});
it("inverts soreness and avoids summing food and overrides",()=>{
 expect(readiness({d:{energy:5,sore:5}},"2026-12-19").score).toBeNull();
 expect(readiness({"2026-12-19":{energy:5,sore:5}},"2026-12-19").score).toBe(50);
 expect(fuelByDay([{date:"a",p:20},{date:"b",p:15}],{a:{protein:30}},["a","b","c"])).toEqual([30,15,null]);
});

describe("withCheckin", () => {
  it("fills energy and flips soreness from the team check-in", () => {
    const r = withCheckin({ sleep: 7.5 }, { energy: 4, soreness: 4, tiredness: 3 });
    expect(r).toMatchObject({ sleep: 7.5, energy: 4, sore: 2, from: ["energy", "sore"] });
    // The brief's example: 7.5 h, energy 4, soreness 2 → 81.
    expect(readiness({ d: r }, "d", 8).score).toBe(81);
  });
  it("keeps the player's own Athlete OS answers", () => {
    expect(withCheckin({ energy: 2, sore: 5 }, { energy: 5, soreness: 5 })).toMatchObject({ energy: 2, sore: 5, from: [] });
  });
  it("ignores a missing or out-of-range check-in", () => {
    expect(withCheckin({}, null).from).toEqual([]);
    expect(withCheckin({}, { energy: 0, soreness: 9 }).from).toEqual([]);
  });
});
