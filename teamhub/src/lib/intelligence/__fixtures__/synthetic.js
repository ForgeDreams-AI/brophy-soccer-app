// Synthetic fixtures for the Intelligence engine tests. No real players, no
// real data: every name is "Player N". Deterministic (no randomness).
export const M = 60000;

export const STARTERS = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10", "gk"];
export const BENCH = ["b1", "b2", "b3", "b4", "b5", "b6", "b7"];
export const roster = () => Object.fromEntries([...STARTERS, ...BENCH].map((u, i) => [u, { name: `Player ${i + 1}`, initials: `P${i + 1}` }]));

export const mkGame = (x = {}) => ({
  id: "g1", teamId: "t1", opponent: "Opponent A", date: "2026-12-16", status: "final",
  starters: STARTERS, roster: roster(), clock: { running: false, elapsedMs: 80 * M, half: 2 },
  possession: { usMs: 30 * M, themMs: 30 * M }, ...x,
});

// Small hand-built event list: E("pass", 5 * M, { uid, toUid }).
let seq = 0;
export const E = (type, ms, x = {}) => {
  seq += 1;
  return { id: x.id || `${type}-${ms}-${seq}`, gameId: x.gameId || "g1", type, ms, ts: 1.7e12 + ms * 10 + (seq % 10), half: ms >= 40 * M ? 2 : 1, ...x };
};
// Possession taps the way the tracker writes them.
export const pass = (ms, from, to, x = {}) => E("pass", ms, { uid: from, toUid: to, prevSide: "us", prevUid: from, ...x });
export const won = (ms, uid, x = {}) => E("won", ms, { uid, prevSide: "them", prevUid: null, ...x });
export const lost = (ms, uid, x = {}) => E("lost", ms, { uid, prevSide: "us", prevUid: uid, ...x });

// ── ACP-shaped game ─────────────────────────────────────────────────────────
// Reproduces the published totals of the regression sample (spec §17) with
// invented players and timing: 769 rows; 398 passes; 128 recoveries; 122
// losses; 24 subs; 7 key passes; 11 shots (1 goal, 1 saved, 3 off, 6
// blocked); their 12 shots, 6 on target (3 goals + 3 saves); corners 2 / 5;
// 1–3 loss; possession 60 %. 133 possessions: 128 start with a recovery, 5
// with a restart; 122 end in a loss, 11 in a shot.
export const ACP_EXPECTED = {
  rows: 769, passes: 398, recoveries: 128, losses: 122, subs: 24, keyPasses: 7,
  shots: 11, goal: 1, saved: 1, off: 3, blocked: 6, onTarget: 2,
  oppShots: 12, oppOnTarget: 6, corners: 2, oppCorners: 5, score: { us: 1, them: 3 },
  possessionPct: 60, retention: { num: 398, den: 520 }, possessions: 133,
};

export function acpGame() {
  const CHAINS = 133;
  const restartAt = new Set([20, 45, 70, 95, 120]);
  // Chains ending in a shot and their outcome, in match order.
  const shotAt = new Map([[8, "shot_blocked"], [20, "shot_off"], [33, "shot_blocked"], [45, "shot_on"], [58, "shot_blocked"], [70, "shot_off"], [77, "goal"], [95, "shot_blocked"], [101, "shot_off"], [120, "shot_blocked"], [129, "shot_blocked"]]);
  const keyPassAt = new Set([20, 33, 45, 58, 70, 101, 129]); // 7 key passes (goal has an assist instead)
  // Passes per chain: a repeating pattern, then trimmed to exactly 398.
  const pattern = [0, 2, 3, 1, 4, 6, 2, 3, 5, 1, 2, 8, 3, 4, 12];
  const passes = Array.from({ length: CHAINS }, (_, i) => pattern[i % pattern.length]);
  const minOf = (i) => (restartAt.has(i) || keyPassAt.has(i) || i === 77 ? 1 : 0);
  for (let i = 0; i < CHAINS; i++) passes[i] = Math.max(passes[i], minOf(i));
  let total = passes.reduce((a, b) => a + b, 0);
  for (let i = 0; total > 398; i = (i + 1) % CHAINS) if (passes[i] > Math.max(minOf(i), 1)) { passes[i] -= 1; total -= 1; }
  for (let i = 0; total < 398; i = (i + 7) % CHAINS) { passes[i] += 1; total += 1; }

  // Items between chains (none of them change who has the ball for us).
  const gapItems = [
    ...Array(3).fill("opp_goal"), ...Array(3).fill("save"), ...Array(6).fill("opp_shot"), ...Array(5).fill("opp_corner"),
    "yellow", ...Array(12).fill("foul"), ...Array(11).fill("opp_foul"), ...Array(3).fill("offside"),
    ...Array(10).fill("tackle"), ...Array(10).fill("interception"), ...Array(9).fill("clearance"),
  ];
  // Interleave the types so goals, shots and fouls are spread over the game.
  const order = []; const byType = {};
  for (const t of gapItems) (byType[t] = byType[t] || []).push(t);
  const lists = Object.values(byType);
  while (lists.some((l) => l.length)) for (const l of lists) if (l.length) order.push(l.shift());
  const gaps = Array.from({ length: CHAINS }, () => []);
  order.forEach((t, j) => gaps[Math.floor((j * (CHAINS - 1)) / order.length)].push(t));
  // Restart chains: a stoppage right before them (2 of our corners, 3 of their fouls).
  [20, 45].forEach((i) => gaps[i - 1].push("corner"));
  [70, 95, 120].forEach((i) => gaps[i - 1].push("opp_foul"));
  // Substitutions: 8 batches of 3 (out, then back in: re-entry).
  const subBatches = { 15: [["s1", "b1"], ["s2", "b2"], ["s3", "b3"]], 30: [["b1", "s1"], ["b2", "s2"], ["b3", "s3"]], 50: [["s4", "b4"], ["s5", "b5"], ["s6", "b6"]], 66: [["b4", "s4"], ["b5", "s5"], ["b6", "s6"]], 80: [["s7", "b7"], ["s8", "b1"], ["s9", "b2"]], 95: [["b7", "s7"], ["b1", "s8"], ["b2", "s9"]], 110: [["s10", "b3"], ["s1", "b4"], ["s2", "b5"]], 125: [["b3", "s10"], ["b4", "s1"], ["b5", "s2"]] };

  // Build the play-by-play without clock times first.
  const rows = [];
  const on = [...STARTERS];
  const field = () => on.filter((u) => u !== "gk");
  let k = 0;
  const pick = (not) => { const f = field().filter((u) => u !== not); k += 1; return f[(k * 7) % f.length]; };
  for (let i = 0; i < CHAINS; i++) {
    const restart = restartAt.has(i);
    let carrier = pick();
    if (!restart) rows.push({ type: "won", uid: carrier, prevSide: "them", prevUid: null });
    let last = null;
    for (let p = 0; p < passes[i]; p++) {
      const to = pick(carrier);
      rows.push({ type: "pass", uid: carrier, toUid: to, prevSide: "us", prevUid: carrier });
      last = carrier; carrier = to;
    }
    const shot = shotAt.get(i);
    if (shot) {
      rows.push({ type: shot, uid: carrier, how: shot === "goal" ? "open" : undefined });
      if (shot === "goal") rows.push({ type: "assist", uid: last, assistOf: true });
      else if (keyPassAt.has(i)) rows.push({ type: "key_pass", uid: last });
    } else rows.push({ type: "lost", uid: carrier, prevSide: "us", prevUid: carrier });
    if (i === 66) rows.push({ halftime: true });
    for (const t of gaps[i]) rows.push(t === "save" ? { type: "save", uid: "gk" } : t.startsWith("opp_") ? { type: t } : ["corner"].includes(t) ? { type: t } : { type: t, uid: pick() });
    for (const [out, inn] of subBatches[i] || []) { rows.push({ type: "sub", outUid: out, inUid: inn, subBatch: `sb${i}` }); on.splice(on.indexOf(out), 1, inn); }
  }
  // Clock: first half spread over 0–39:30, second half over 40:00–79:30.
  const h = rows.findIndex((r) => r.halftime);
  const first = rows.slice(0, h); const second = rows.slice(h + 1);
  const events = [];
  const stamp = (list, start, half) => list.forEach((r, j) => {
    const ms = start + Math.floor((j * 39.5 * M) / list.length);
    const prev = events[events.length - 1];
    const sameAsPrev = (r.type === "assist" || r.type === "key_pass" || r.type === "sub") && prev;
    const at = sameAsPrev && (r.type !== "sub" || prev.type === "sub") ? prev.ms : ms;
    const { assistOf, ...rest } = r;
    const ts = assistOf ? prev.ts + 1 : 1.7e12 + events.length * 10;
    events.push({ id: `acp${events.length + 1}`, gameId: "acp", ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), ms: at, half, ts });
  });
  stamp(first, 0, 1);
  stamp(second, 40 * M, 2);
  const game = mkGame({ id: "acp", opponent: "Opponent ACP", date: "2026-12-15", possession: { usMs: 48 * M, themMs: 32 * M } });
  return { game, events };
}

// ── Spatial fixture: 11 attempts, all with valid spots, 6 of them blocked ──
export function spatialGame() {
  const spots = [[0.5, 0.1], [0.3, 0.2], [0.7, 0.25], [0.45, 0.05], [0.55, 0.3], [0.2, 0.4], [0.8, 0.35], [0.5, 0.5], [0.6, 0.15], [0.4, 0.22], [0.35, 0.6]];
  const types = ["goal", "shot_on", "shot_off", "shot_off", "shot_off", "shot_blocked", "shot_blocked", "shot_blocked", "shot_blocked", "shot_blocked", "shot_blocked"];
  const events = spots.map(([x, y], i) => ({ id: `sp${i}`, gameId: "sp", type: types[i], uid: STARTERS[i % 10], ms: (i + 1) * 5 * M, half: (i + 1) * 5 >= 40 ? 2 : 1, ts: 1.7e12 + i, x, y }));
  return { game: mkGame({ id: "sp", date: "2026-12-17" }), events };
}
