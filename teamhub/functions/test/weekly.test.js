const test = require("node:test");
const assert = require("node:assert");
const { buildWeeklySummary, lastDays } = require("../lib/weekly");

test("lastDays crosses a month boundary", () => {
  assert.deepStrictEqual(lastDays("2026-12-02", 3), ["2026-12-02", "2026-12-01", "2026-11-30"]);
});
test("summary names who never checked in, who is flagged and unsigned docs", () => {
  const players = [{ uid: "a", name: "Sam Lee" }, { uid: "b", name: "Al Diaz" }];
  const s = buildWeeklySummary({
    teamName: "Varsity", players, days: 7,
    checkins: [{ uid: "a", date: "2026-12-01", verdict: "Ready" }, { uid: "a", date: "2026-12-02", verdict: "Modified" }, { uid: "coach", date: "2026-12-02", verdict: "Rest" }],
    docs: [{ title: "Waiver", signedUids: ["a"] }, { title: "Done", signedUids: ["a", "b"] }],
  });
  assert.strictEqual(s.title, "📊 Varsity — your week");
  assert.strictEqual(s.body, "Check-ins: 14% of days · none from Al\nSore or tired at last check-in: Sam\nUnsigned: Waiver (1)");
});
test("nothing to say → no push", () => {
  assert.strictEqual(buildWeeklySummary({ players: [], checkins: [], docs: [] }), null);
});
