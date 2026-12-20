// ─── Game analytics (derived only) ─────────────────────────────────────────
// Deeper numbers worked out from the same game + event docs the tracker
// already records. Nothing here needs a new tap.
import { score, onFieldSpells, clockMs, minutesPlayed, NON_PLAY, teamTotals, playerLines, plusMinus, gameResult, goalHow, oppShotMarks, MAX_GAME_MS, possessionTotals, pairedOppSaves, assistLinks } from "./gameStats";
import { passTactics } from "./formations";
import { isAttempt, isOppAttempt, HALF_MS } from "./intelligence/definitions";

const MIN = 60000;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
export const byClock = (events) => [...events].sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
const finals = (games) => games.filter((g) => g.status === "final");
// Sequence-based stats must never mix games: split events by game first.
const byGame = (events) => {
  const m = new Map();
  for (const e of events) { const k = e.gameId || "_"; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
  return [...m.values()];
};
const resultOf = gameResult;

// ── Shots ──────────────────────────────────────────────────────────────────
// Shot spots are 0..1 inside the attacking half (goal at the top, see
// HalfPitch). The penalty box spans x 0.208–0.792, y 0–0.303; the 6-yard box
// x 0.375–0.625, y 0–0.106. A half pitch is ~74 × 57 yards.
export function shotZone(x, y) {
  const inSix = x >= 0.375 && x <= 0.625 && y <= 0.106;
  const inBox = x >= 0.208 && x <= 0.792 && y <= 0.303;
  const yds = Math.round(Math.hypot((x - 0.5) * 74, y * 57));
  return { zone: inSix ? "six" : inBox ? "box" : "outside", central: x >= 0.35 && x <= 0.65, yds };
}
export const ZONE_LABEL = { six: "6-yard box", box: "Rest of the box", outside: "Outside the box" };

export function shotZones(shots) {
  const z = { six: { shots: 0, goals: 0 }, box: { shots: 0, goals: 0 }, outside: { shots: 0, goals: 0 } };
  const side = { central: { shots: 0, goals: 0 }, wide: { shots: 0, goals: 0 } };
  let dist = 0; let n = 0;
  for (const s of shots) {
    if (s.x == null || s.y == null) continue;
    const { zone, central, yds } = shotZone(s.x, s.y);
    const goal = s.type === "goal" ? 1 : 0;
    z[zone].shots += 1; z[zone].goals += goal;
    const k = central ? "central" : "wide"; side[k].shots += 1; side[k].goals += goal;
    dist += yds; n += 1;
  }
  for (const v of [...Object.values(z), ...Object.values(side)]) v.conversion = pct(v.goals, v.shots);
  return { zones: z, side, avgYds: n ? Math.round(dist / n) : null, mapped: n };
}

// What happened right before each of our shots: a pass to the shooter, the
// shooter winning the ball, or something else (set piece, rebound, untracked).
export function shotSources(events) {
  const out = { afterPass: { shots: 0, goals: 0 }, afterWin: { shots: 0, goals: 0 }, other: { shots: 0, goals: 0 } };
  for (const group of byGame(events)) {
  const ev = byClock(group).filter((e) => !NON_PLAY.has(e.type));
  ev.forEach((e, i) => {
    if (!isAttempt(e)) return;
    let j = i - 1;
    while (j >= 0 && ["assist", "key_pass"].includes(ev[j].type)) j -= 1;
    const prev = ev[j];
    const k = prev?.type === "pass" && prev.toUid === e.uid ? "afterPass" : prev?.type === "won" && prev.uid === e.uid ? "afterWin" : "other";
    out[k].shots += 1; if (e.type === "goal") out[k].goals += 1;
  });
  }
  return out;
}

// ── Possession & passing ───────────────────────────────────────────────────
// Possession chains: from winning the ball (or the first pass) until we shoot
// or lose it. Counts passes per chain and how chains end.
export function chains(events) {
  const list = [];
  let cur = null;
  const end = (outcome, goal = false) => { if (cur) { list.push({ ...cur, outcome, goal }); cur = null; } };
  for (const group of byGame(events)) {
  for (const e of byClock(group)) {
    if (e.type === "won") { end("other"); cur = { passes: 0 }; }
    else if (e.type === "pass") { if (!cur) cur = { passes: 0 }; cur.passes += 1; }
    else if (isAttempt(e)) { if (!cur) cur = { passes: 0 }; end("shot", e.type === "goal"); }
    else if (e.type === "lost" || e.type === "opp_shot" || e.type === "opp_goal") end("lost");
  }
  end("other"); // a chain never runs into the next game
  }
  const real = list.filter((c) => c.passes > 0 || c.outcome !== "other");
  const buckets = [["0–1", 0, 1], ["2–3", 2, 3], ["4–5", 4, 5], ["6+", 6, 999]].map(([label, a, b]) => {
    const inB = real.filter((c) => c.passes >= a && c.passes <= b);
    return { label, count: inB.length, shots: inB.filter((c) => c.outcome === "shot").length, shotPct: pct(inB.filter((c) => c.outcome === "shot").length, inB.length) };
  });
  return {
    count: real.length,
    avgPasses: real.length ? Math.round((real.reduce((n, c) => n + c.passes, 0) / real.length) * 10) / 10 : null,
    longest: real.reduce((m, c) => Math.max(m, c.passes), 0),
    endedInShot: pct(real.filter((c) => c.outcome === "shot").length, real.length),
    buckets,
  };
}

// Ball retention (passes vs balls lost), overall and per half. Shown as
// "Ball retention", NOT pass completion: every lost ball counts against it
// (tackles, bad touches), and passes are inferred from consecutive taps, so
// there is no record of a misplaced pass. The name stays for older callers.
// See FORMULAS.retention in intelligence/definitions.js.
export function passCompletion(events) {
  const by = { all: { p: 0, l: 0 }, 1: { p: 0, l: 0 }, 2: { p: 0, l: 0 } };
  for (const e of events) {
    if (e.type !== "pass" && e.type !== "lost") continue;
    const k = e.type === "pass" ? "p" : "l";
    by.all[k] += 1; by[eventHalf(e)][k] += 1; // overtime counts with the 2nd half
  }
  return { all: pct(by.all.p, by.all.p + by.all.l), half1: pct(by[1].p, by[1].p + by[1].l), half2: pct(by[2].p, by[2].p + by[2].l), passes: by.all.p, lost: by.all.l };
}

// FotMob-style match stats sections, built only from stats the tracker
// actually logs. Each row: { label, us, them, pct?, lowerBetter? }.
// them = null means we do not track it for the opponent (shown as a dash,
// no bar). Sections with no rows are dropped.
// Half slicing for the stats sheet toggle. half: 0 = full game, 1 = 1st
// half, 2 = 2nd half and overtime. Events carry `half` from the tracker;
// older events fall back to the clock (40 minute halves).
export const HALF_LENGTH_MIN = 40;
export function eventHalf(e) {
  if (e?.half >= 2) return 2;
  if (e?.half === 1) return 1;
  return (e?.ms || 0) > HALF_LENGTH_MIN * MIN ? 2 : 1;
}
export function eventsForHalf(events, half) {
  if (!half) return events;
  return events.filter((e) => eventHalf(e) === half);
}

export function statSections(game, events, now = Date.now(), { half = 0 } = {}) {
  const t = teamTotals(game, events, now);
  const count = (type) => events.filter((e) => e.type === type).length;
  const saves = count("save");
  const keyPasses = count("key_pass");
  const assists = assistLinks(events).linked.size; // assists that go with a goal
  const won = count("won");
  const cnt = (type) => count(type);
  const oppLogged = (n) => (n > 0 ? n : null); // dash until the first tap
  const gh = goalHow(events);
  const ph = possessionByHalf(game, now);
  const pc = passCompletion(events);
  // In a half view, possession comes from that half's split, and pass
  // completion from that half's taps. No split recorded means no row,
  // never a made-up number.
  const possUs = half ? (ph[String(half)] ?? null) : t.possession;
  const passPctUs = half ? (half === 1 ? pc.half1 : pc.half2) : pc.all;
  const row = (label, us, them, extra = {}) => ({ label, us, them, ...extra });
  const sections = [
    { title: "Top stats", rows: [
      ...(possUs != null ? [row("Ball possession", possUs, 100 - possUs, { pct: true })] : []),
      row("Total shots", t.shots, t.oppShots),
      row("Shots on target", t.shotsOn, t.oppShotsOn),
      ...((t.bigChances || t.oppBigChances) ? [row("Big chances", t.bigChances, oppLogged(t.oppBigChances))] : []),
      row("Corners", t.corners, t.oppCorners),
      row("Fouls", t.fouls, t.oppFouls, { lowerBetter: true }),
      row("Yellow cards", t.yellow, t.oppYellow, { lowerBetter: true }),
      row("Red cards", t.red, t.oppRed, { lowerBetter: true }),
    ] },
    { title: "Shots", rows: [
      row("Goals", t.goals, t.oppGoals),
      row("Total shots", t.shots, t.oppShots),
      row("Shots on target", t.shotsOn, t.oppShotsOn),
      row("Shots off target", t.shots - t.shotsOn - cnt("shot_blocked"), t.oppShots - t.oppShotsOn),
      ...(cnt("shot_blocked") ? [row("Blocked shots", cnt("shot_blocked"), null)] : []),
      ...((t.bigChances || t.bigChancesMissed || t.oppBigChances) ? [
        row("Big chances created", t.bigChances, oppLogged(t.oppBigChances)),
        ...(t.bigChancesMissed ? [row("Big chances missed", t.bigChancesMissed, null, { lowerBetter: true })] : []),
      ] : []),
      ...(pct(t.shotsOn, t.shots) != null || pct(t.oppShotsOn, t.oppShots) != null
        ? [row("Shot accuracy", pct(t.shotsOn, t.shots), pct(t.oppShotsOn, t.oppShots), { pct: true })] : []),
      row("Saves", saves, null),
    ] },
    { title: "Goals by type", rows: [
      row("Open play", gh.for.open, gh.against.open),
      row("From a corner", gh.for.corner, gh.against.corner),
      row("From a free kick", gh.for.fk, gh.against.fk),
      row("Penalties", gh.for.pen, gh.against.pen),
      row("Own goals", gh.for.own, gh.against.own),
    ].filter((r) => r.us || r.them) },
    { title: "Passes and ball", note: (t.oppPasses || t.oppKeyPasses || t.oppWon || t.oppLost) ? undefined : "Brophy only. We do not log these for the other team.", rows: [
      row("Passes", t.passes, oppLogged(t.oppPasses)),
      ...(passPctUs != null ? [row("Ball retention", passPctUs, null, { pct: true, hint: "Passes vs passes + balls lost (not true pass completion)" })] : []),
      row("Key passes", keyPasses, oppLogged(t.oppKeyPasses)),
      row("Assists", assists, null),
      ...(cnt("cross") || t.oppCrosses ? [row("Crosses", cnt("cross"), oppLogged(t.oppCrosses))] : []),
      row("Won the ball", won, oppLogged(t.oppWon)),
      row("Lost the ball", t.turnovers, oppLogged(t.oppLost), { lowerBetter: true }),
      ...(t.oppSaves ? [row("Saves", saves, t.oppSaves)] : []),
    ].filter((r) => r.us || r.them) },
    { title: "Defense", rows: [
      ...(cnt("tackle") ? [row("Tackles", cnt("tackle"), null)] : []),
      ...(cnt("interception") ? [row("Interceptions", cnt("interception"), null)] : []),
      ...(cnt("clearance") ? [row("Clearances", cnt("clearance"), null)] : []),
      ...(cnt("shot_blocked") ? [row("Blocked shots", cnt("shot_blocked"), null)] : []),
    ] },
    { title: "Duels and fouls won", rows: [
      ...(cnt("duel_won") ? [row("Duels won", cnt("duel_won"), null)] : []),
      ...(cnt("aerial_won") ? [row("Aerial duels won", cnt("aerial_won"), null)] : []),
      ...(cnt("foul_won") ? [row("Fouls won", cnt("foul_won"), null)] : []),
      ...(cnt("offside") || t.oppOffsides ? [row("Offsides", cnt("offside"), oppLogged(t.oppOffsides), { lowerBetter: true })] : []),
    ] },
    { title: "Discipline", rows: [
      row("Fouls", t.fouls, t.oppFouls, { lowerBetter: true }),
      row("Yellow cards", t.yellow, t.oppYellow, { lowerBetter: true }),
      row("Red cards", t.red, t.oppRed, { lowerBetter: true }),
    ] },
    { title: "Possession by half", rows: half ? [] : [
      ...(ph["1"] != null ? [row("1st half", ph["1"], 100 - ph["1"], { pct: true })] : []),
      ...(ph["2"] != null ? [row("2nd half", ph["2"], 100 - ph["2"], { pct: true })] : []),
    ] },
  ];
  return sections.filter((s) => s.rows.length);
}

// Who passes to whom: [{ from, to, n }] most first.
export function passNetwork(events, limit = 8) {
  const m = {};
  for (const e of events) if (e.type === "pass" && e.uid && e.toUid) { const k = `${e.uid}>${e.toUid}`; m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).map(([k, n]) => { const [from, to] = k.split(">"); return { from, to, n }; }).sort((a, b) => b.n - a.n).slice(0, limit);
}

// After a lost ball: did they shoot / score within `windowMs` before we got
// it back? Per player and in total.
export function turnoverDamage(events, windowMs = MIN) {
  const per = {}; const tot = { lost: 0, toShot: 0, toGoal: 0 };
  for (const group of byGame(events)) {
  const ev = byClock(group);
  ev.forEach((e, i) => {
    if (e.type !== "lost") return;
    const p = (per[e.uid] = per[e.uid] || { lost: 0, toShot: 0, toGoal: 0 });
    p.lost += 1; tot.lost += 1;
    for (let j = i + 1; j < ev.length; j++) {
      const n = ev[j];
      if ((n.ms || 0) - (e.ms || 0) > windowMs) break;
      if (n.type === "won" || n.type === "pass" || n.type === "save") break; // we had it again
      if (n.type === "opp_shot" || n.type === "opp_goal") {
        p.toShot += 1; tot.toShot += 1;
        if (n.type === "opp_goal") { p.toGoal += 1; tot.toGoal += 1; }
        break;
      }
    }
  });
  }
  return { total: tot, perPlayer: per };
}

// After winning the ball: did we shoot / score within `windowMs` before
// losing it?
export function regainValue(events, windowMs = MIN) {
  const per = {}; const tot = { won: 0, toShot: 0, toGoal: 0 };
  for (const group of byGame(events)) {
  const ev = byClock(group);
  ev.forEach((e, i) => {
    if (e.type !== "won") return;
    const p = (per[e.uid] = per[e.uid] || { won: 0, toShot: 0, toGoal: 0 });
    p.won += 1; tot.won += 1;
    for (let j = i + 1; j < ev.length; j++) {
      const n = ev[j];
      if ((n.ms || 0) - (e.ms || 0) > windowMs) break;
      if (n.type === "lost" || n.type === "opp_shot" || n.type === "opp_goal") break;
      if (isAttempt(n)) {
        p.toShot += 1; tot.toShot += 1;
        if (n.type === "goal") { p.toGoal += 1; tot.toGoal += 1; }
        break;
      }
    }
  });
  }
  return { total: tot, perPlayer: per };
}

// Possession % per half (saved automatically by the tracker in
// possession.byHalf; older games don't have it).
export function possessionByHalf(game, now = Date.now()) {
  const pos = game?.possession || {};
  // Overtime (halves 3 and 4) counts with the 2nd half, as everywhere else.
  const by = { 1: { us: 0, them: 0 }, 2: { us: 0, them: 0 } };
  const add = (half, side, ms) => { if (side === "us" || side === "them") by[Number(half) >= 2 ? 2 : 1][side] += Number(ms) || 0; };
  for (const [h, v] of Object.entries(pos.byHalf || {})) { add(h, "us", v?.us); add(h, "them", v?.them); }
  // The open stretch is capped like possessionTotals: a holder left
  // running for days adds at most one full game.
  if (pos.holder && pos.since != null) add(pos.half || 1, pos.holder, Math.min(Math.max(0, now - pos.since), MAX_GAME_MS));
  const out = {};
  for (const h of ["1", "2"]) { const v = by[h]; if (v.us || v.them) out[h] = pct(v.us, v.us + v.them); }
  return out;
}

// ── Time & game flow ───────────────────────────────────────────────────────
// Goal timing in 10-minute segments of each 40-minute half, plus overtime.
// The half comes from the event (tracker `half`, else the clock), so a
// 2nd-half goal never lands in a 1st-half segment. Stoppage time goes in the
// last segment of its half. [label, fromMin, toMin, period]
export const PERIODS = [
  ["1–10′", 0, 10, 1], ["11–20′", 10, 20, 1], ["21–30′", 20, 30, 1], ["31–40′", 30, 40, 1],
  ["41–50′", 40, 50, 2], ["51–60′", 50, 60, 2], ["61–70′", 60, 70, 2], ["71–80′", 70, 80, 2],
  ["Overtime", 80, 999, 3],
];
const PERIOD_OT = PERIODS.length - 1;
export function periodIndex(e) {
  const ms = Math.max(0, Number(e?.ms) || 0);
  const half = Number.isInteger(e?.half) && e.half >= 1 ? e.half : ms > HALF_MS ? 2 : 1;
  if (half >= 3) return PERIOD_OT;
  const seg = (fromMs) => Math.min(3, Math.max(0, Math.floor((ms - fromMs) / (10 * MIN))));
  return half === 1 ? seg(0) : 4 + seg(HALF_MS);
}
export function goalsByPeriod(games, eventsByGame) {
  const rows = PERIODS.map(([label]) => ({ label, for: 0, against: 0 }));
  const halves = { 1: { for: 0, against: 0 }, 2: { for: 0, against: 0 } };
  for (const g of games) {
    for (const e of eventsByGame[g.id] || []) {
      if (e.type !== "goal" && e.type !== "opp_goal") continue;
      const k = e.type === "goal" ? "for" : "against";
      rows[periodIndex(e)][k] += 1;
      halves[eventHalf(e)][k] += 1;
    }
  }
  // Overtime only shows when a goal was scored in it.
  return { periods: rows.filter((r, i) => i !== PERIOD_OT || r.for || r.against), halves };
}

// Record when we score first vs concede first.
export function firstGoalImpact(games, eventsByGame) {
  const out = { scoredFirst: { w: 0, d: 0, l: 0 }, concededFirst: { w: 0, d: 0, l: 0 }, goalless: 0 };
  for (const g of finals(games)) {
    const ev = byClock(eventsByGame[g.id] || []);
    const first = ev.find((e) => e.type === "goal" || e.type === "opp_goal");
    const r = resultOf(score(ev), g).toLowerCase();
    if (!first) { out.goalless += 1; continue; }
    out[first.type === "goal" ? "scoredFirst" : "concededFirst"][r] += 1;
  }
  return out;
}

// Minutes spent winning / drawing / losing, and shots + goals in each state.
export function scoreStates(games, eventsByGame, now = Date.now()) {
  const st = { winning: { min: 0, shots: 0, oppShots: 0 }, drawing: { min: 0, shots: 0, oppShots: 0 }, losing: { min: 0, shots: 0, oppShots: 0 } };
  const state = (us, them) => (us > them ? "winning" : us < them ? "losing" : "drawing");
  for (const g of games) {
    const ev = byClock(eventsByGame[g.id] || []);
    const endMs = clockMs(g.clock, now);
    let us = 0; let them = 0; let last = 0;
    for (const e of ev) {
      const s = state(us, them);
      if (isAttempt(e)) st[s].shots += 1;
      if (isOppAttempt(e)) st[s].oppShots += 1;
      if (e.type === "goal" || e.type === "opp_goal") {
        st[s].min += Math.max(0, (e.ms || 0) - last) / MIN; last = e.ms || 0;
        if (e.type === "goal") us += 1; else them += 1;
      }
    }
    st[state(us, them)].min += Math.max(0, endMs - last) / MIN;
  }
  for (const v of Object.values(st)) v.min = Math.round(v.min);
  return st;
}

// ── Players & line-ups ─────────────────────────────────────────────────────
const overlap = (a, b) => {
  const out = [];
  for (const [a1, a2] of a) for (const [b1, b2] of b) { const s = Math.max(a1, b1); const e = Math.min(a2, b2); if (e > s) out.push([s, e]); }
  return out;
};
// Goal difference while two players were on the field together.
export function pairPlusMinus(games, eventsByGame, playerIds, minMinutes = 30, now = Date.now()) {
  const acc = {};
  for (const g of games) {
    const ev = eventsByGame[g.id] || [];
    const endMs = clockMs(g.clock, now);
    const spells = Object.fromEntries(playerIds.map((u) => [u, onFieldSpells(g.starters || [], ev, endMs, u)]).filter(([, s]) => s.length));
    const ids = Object.keys(spells);
    const goals = ev.filter((e) => e.type === "goal" || e.type === "opp_goal");
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const ov = overlap(spells[ids[i]], spells[ids[j]]);
      if (!ov.length) continue;
      const k = [ids[i], ids[j]].sort().join("|");
      const a = (acc[k] = acc[k] || { a: k.split("|")[0], b: k.split("|")[1], minutes: 0, gf: 0, ga: 0 });
      a.minutes += ov.reduce((n, [s, e]) => n + (e - s), 0) / MIN;
      for (const e of goals) if (ov.some(([s, en]) => (s === 0 ? (e.ms || 0) >= s : (e.ms || 0) > s) && (e.ms || 0) <= en)) { if (e.type === "goal") a.gf += 1; else a.ga += 1; }
    }
  }
  const list = Object.values(acc).filter((p) => p.minutes >= minMinutes).map((p) => ({ ...p, minutes: Math.round(p.minutes), diff: p.gf - p.ga }));
  return {
    best: [...list].sort((x, y) => y.diff - x.diff || y.minutes - x.minutes).slice(0, 5),
    worst: [...list].sort((x, y) => x.diff - y.diff || y.minutes - x.minutes).slice(0, 5),
  };
}

// Team record when a player starts vs when they don't.
export function startRecords(games, eventsByGame, playerIds) {
  const out = Object.fromEntries(playerIds.map((u) => [u, { starts: { w: 0, d: 0, l: 0 }, without: { w: 0, d: 0, l: 0 } }]));
  for (const g of finals(games)) {
    const r = resultOf(score(eventsByGame[g.id] || []), g).toLowerCase();
    for (const u of playerIds) out[u][(g.starters || []).includes(u) ? "starts" : "without"][r] += 1;
  }
  for (const v of Object.values(out)) {
    for (const k of ["starts", "without"]) { const s = v[k]; const n = s.w + s.d + s.l; s.games = n; s.winPct = pct(s.w, n); s.ppg = n ? Math.round(((s.w * 3 + s.d) / n) * 10) / 10 : null; }
  }
  return out;
}

// Goals for / against after each substitute came on.
export function subImpact(games, eventsByGame, now = Date.now()) {
  const per = {};
  for (const g of games) {
    const ev = eventsByGame[g.id] || [];
    const endMs = clockMs(g.clock, now);
    for (const s of ev.filter((e) => e.type === "sub" && e.inUid)) {
      const spell = onFieldSpells(g.starters || [], ev, endMs, s.inUid).find(([a]) => a === (s.ms || 0));
      if (!spell) continue;
      const p = (per[s.inUid] = per[s.inUid] || { apps: 0, minutes: 0, gf: 0, ga: 0 });
      p.apps += 1; p.minutes += Math.round((spell[1] - spell[0]) / MIN);
      for (const e of ev) {
        if ((e.ms || 0) <= spell[0] || (e.ms || 0) > spell[1]) continue;
        if (e.type === "goal") p.gf += 1; else if (e.type === "opp_goal") p.ga += 1;
      }
    }
  }
  return per;
}

// Minutes over the season and the last 3 games; flags players who played
// (nearly) the full game in each of their last 3.
export function minutesLoad(games, eventsByGame, playerIds, now = Date.now()) {
  const sorted = [...games].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const per = Object.fromEntries(playerIds.map((u) => [u, { season: 0, last3: [], heavy: false }]));
  for (const g of sorted) {
    const ev = eventsByGame[g.id] || [];
    const endMs = clockMs(g.clock, now);
    if (endMs <= 0) continue; // not kicked off yet: no minutes for anyone
    const mins = minutesPlayed(g.starters || [], ev, endMs);
    const full = Math.max(1, Math.round(endMs / MIN));
    for (const u of playerIds) {
      if (!(u in mins)) continue; // their last 3 = the last 3 games they played in
      const m = mins[u];
      per[u].season += m;
      if (per[u].last3.length < 3) per[u].last3.push({ m, full });
    }
  }
  for (const v of Object.values(per)) v.heavy = v.last3.length === 3 && v.last3.every(({ m, full }) => m >= full * 0.9);
  return per;
}

// ── Team & season ──────────────────────────────────────────────────────────
// A keeper's clean sheet needs at least this many minutes on the field in a
// shutout (a late cameo doesn't count). When the clock never ran (minutes
// unknown) only a keeper who started gets it.
export const KEEPER_CLEAN_SHEET_MIN = 30;
export function teamSeason(games, eventsByGame, keeperIds = []) {
  const fin = finals(games).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const split = () => ({ w: 0, d: 0, l: 0, gf: 0, ga: 0, games: 0 });
  const home = split(); const away = split(); const all = split();
  const opponents = {};
  let cleanSheets = 0;
  const keepers = {};
  const discipline = {};
  for (const g of fin) {
    const ev = eventsByGame[g.id] || [];
    const s = score(ev); const r = resultOf(s, g).toLowerCase();
    for (const b of [all, g.homeAway === "away" ? away : home]) { b[r] += 1; b.gf += s.us; b.ga += s.them; b.games += 1; }
    const key = String(g.opponent || "Opponent").trim();
    const o = (opponents[key] = opponents[key] || split()); o[r] += 1; o.gf += s.us; o.ga += s.them; o.games += 1;
    if (s.them === 0) cleanSheets += 1;
    // Every keeper who played: goals conceded only while they were on.
    const endMs = clockMs(g.clock);
    const mins = minutesPlayed(g.starters || [], ev, endMs);
    for (const gk of keeperIds) {
      if (!(g.starters || []).includes(gk) && !mins[gk]) continue;
      const k = (keepers[gk] = keepers[gk] || { games: 0, saves: 0, conceded: 0, cleanSheets: 0 });
      const ga = plusMinus(g, ev, gk).ga;
      k.games += 1; k.conceded += ga;
      const enough = endMs > 0 ? (mins[gk] || 0) >= KEEPER_CLEAN_SHEET_MIN : (g.starters || []).includes(gk);
      if (s.them === 0 && enough) k.cleanSheets += 1;
      k.saves += ev.filter((e) => e.type === "save" && e.uid === gk).length;
    }
    for (const e of ev) {
      if (!["foul", "yellow", "red"].includes(e.type) || !e.uid) continue;
      const d = (discipline[e.uid] = discipline[e.uid] || { foul: 0, yellow: 0, red: 0 }); d[e.type] += 1;
    }
  }
  for (const k of Object.values(keepers)) k.savePct = pct(k.saves, k.saves + k.conceded);
  const per = (n) => (all.games ? Math.round((n / all.games) * 10) / 10 : null);
  return {
    form: fin.slice(-5).map((g) => ({ id: g.id, opponent: g.opponent, r: resultOf(score(eventsByGame[g.id] || []), g) })),
    all, home, away,
    gfPerGame: per(all.gf), gaPerGame: per(all.ga), cleanSheets,
    opponents: Object.entries(opponents).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
    keepers,
    discipline: Object.entries(discipline).map(([uid, v]) => ({ uid, ...v, points: v.foul + v.yellow * 3 + v.red * 6 })).sort((a, b) => b.points - a.points),
    foulsPerGame: per(Object.values(discipline).reduce((n, d) => n + d.foul, 0)),
  };
}

// Season totals for the team, us next to the opponent where we record both.
export function seasonTotals(games, eventsByGame) {
  const fin = finals(games);
  const t = { games: fin.length, goals: 0, oppGoals: 0, shots: 0, shotsOn: 0, oppShots: 0, oppShotsOn: 0, corners: 0, oppCorners: 0, fouls: 0, yellow: 0, red: 0, oppFouls: 0, oppYellow: 0, oppRed: 0, passes: 0, turnovers: 0, won: 0, assists: 0, saves: 0 };
  // Possession pools time across games (a 10-minute tracked game weighs
  // less than a full one), never an average of game percentages.
  let usMs = 0; let themMs = 0;
  for (const g of fin) {
    const ev = eventsByGame[g.id] || [];
    const x = teamTotals(g, ev);
    t.assists += assistLinks(ev).linked.size;
    for (const k of ["goals", "oppGoals", "shots", "shotsOn", "oppShots", "oppShotsOn", "corners", "oppCorners", "fouls", "yellow", "red", "oppFouls", "oppYellow", "oppRed", "passes", "turnovers"]) t[k] += x[k] || 0;
    for (const e of ev) { if (e.type === "won") t.won += 1; else if (e.type === "save") t.saves += 1; }
    const p = possessionTotals(g.possession);
    usMs += p.usMs; themMs += p.themMs;
  }
  const per = (n) => (t.games ? Math.round((n / t.games) * 10) / 10 : null);
  return {
    ...t,
    possession: pct(usMs, usMs + themMs), possessionMs: { us: usMs, them: themMs },
    onTargetPct: pct(t.shotsOn, t.shots), conversionPct: pct(t.goals, t.shots),
    oppOnTargetPct: pct(t.oppShotsOn, t.oppShots), savePct: pct(t.saves, t.oppShotsOn),
    passPct: pct(t.passes, t.passes + t.turnovers), // ball retention proxy, not pass completion
    shotsPerGame: per(t.shots), oppShotsPerGame: per(t.oppShots), passesPerGame: per(t.passes),
  };
}

// Best XI by results: in a 1-4-3-3 shape, the starters with the best points
// per start (min. `minStarts`), from each position group.
export function bestXI(records, groups, minStarts = 2) {
  const pick = (ids, n) => ids
    .filter((u) => records[u]?.starts.games >= minStarts)
    .sort((a, b) => (records[b].starts.ppg - records[a].starts.ppg) || (records[b].starts.games - records[a].starts.games))
    .slice(0, n);
  return { GK: pick(groups.GK, 1), DEF: pick(groups.DEF, 4), MID: pick(groups.MID, 3), FWD: pick(groups.FWD, 3) };
}

// ── Trends: one row per finished game, oldest first ────────────────────────
// Team: shots, shots on target %, possession, ball retention (passPct), estimated forward-pass %.
export function gameTrends(games, eventsByGame, now = Date.now()) {
  return finals(games).sort((a, b) => String(a.date).localeCompare(String(b.date))).map((g) => {
    const ev = eventsByGame[g.id] || [];
    const t = teamTotals(g, ev, now);
    const s = score(ev);
    const tac = passTactics(g, ev);
    return {
      id: g.id, opponent: g.opponent || "Opponent", date: g.date, r: resultOf(s, g), gf: s.us, ga: s.them,
      shots: t.shots, oppShots: t.oppShots, onTargetPct: pct(t.shotsOn, t.shots), possession: t.possession ?? null,
      passPct: passCompletion(ev).all, forwardPct: tac && tac.total >= 5 ? tac.forwardPct : null,
    };
  });
}
// Player: minutes, goals + assists, shots and passes in each finished game
// they played in.
export function playerTrends(uid, games, eventsByGame, now = Date.now()) {
  return finals(games).sort((a, b) => String(a.date).localeCompare(String(b.date))).map((g) => {
    const l = playerLines(g, eventsByGame[g.id] || [], now)[uid];
    if (!l || !l.minutes) return null;
    return { id: g.id, opponent: g.opponent || "Opponent", date: g.date, minutes: l.minutes, goals: l.goal || 0, assists: l.assist || 0, shots: l.shots || 0, passes: l.pass || 0 };
  }).filter(Boolean);
}
// "Up", "down" or "flat": the last 3 games against the ones before them.
export function trendDirection(values, minDelta = 3) {
  const v = values.filter((x) => x != null);
  if (v.length < 4) return null;
  const avg = (a) => a.reduce((n, x) => n + x, 0) / a.length;
  const d = avg(v.slice(-3)) - avg(v.slice(0, -3));
  return { delta: Math.round(d * 10) / 10, dir: d >= minDelta ? "up" : d <= -minDelta ? "down" : "flat" };
}

// ── Momentum ───────────────────────────────────────────────────────────────
// FotMob-style pressure graph, one bar per minute. Built only from timed
// events we already log (possession itself is stored as totals, not per
// minute, so passes and won/lost ball stand in for it). Positive = Brophy
// pressure, negative = opponent pressure. Returns null when there is not
// enough logged to draw anything honest.
const MOMENTUM_WEIGHTS = {
  goal: 10, opp_goal: -10,
  shot_on: 4, save: -4, opp_save: 4,
  big_chance: 3, opp_big_chance: -3, big_chance_missed: 2,
  shot_off: 2, opp_shot: -2.5, shot_blocked: 1.5,
  corner: 1.5, opp_corner: -1.5,
  key_pass: 1, opp_key_pass: -1,
  cross: 0.5, opp_cross: -0.5,
  tackle: 0.4, interception: 0.4, clearance: 0.3,
  won: 0.3, lost: -0.3, opp_won: -0.3, opp_lost: 0.3,
  foul_won: 0.3, offside: -0.2, opp_offside: 0.2,
  pass: 0.06, opp_pass: -0.06,
};
const MOMENTUM_PASS_CAP = 1.2; // passes alone cannot swamp a minute
export function momentum(game, events, now = Date.now()) {
  // "Their keeper save" paired with a logged shot on target is the same shot:
  // it adds nothing on top of the shot_on (no double count).
  const paired = pairedOppSaves(events);
  const weighted = events.filter((e) => MOMENTUM_WEIGHTS[e.type] != null && !paired.has(e));
  const chances = weighted.filter((e) => !["pass", "opp_pass", "won", "lost", "opp_won", "opp_lost"].includes(e.type));
  if (weighted.length < 5) return null;
  const lastMs = Math.max(clockMs(game?.clock, now), ...weighted.map((e) => e.ms || 0));
  const totalMin = Math.max(1, Math.ceil(lastMs / MIN));
  if (totalMin < 5) return null;
  const raw = new Array(totalMin).fill(0);
  const passPart = new Array(totalMin).fill(0);
  const goals = [];
  for (const e of weighted) {
    const m = Math.min(totalMin - 1, Math.floor((e.ms || 0) / MIN));
    if (e.type === "pass" || e.type === "opp_pass") passPart[m] += MOMENTUM_WEIGHTS[e.type];
    else raw[m] += MOMENTUM_WEIGHTS[e.type];
    if (e.type === "goal" || e.type === "opp_goal") goals.push({ minute: m + 1, side: e.type === "goal" ? "us" : "them" });
  }
  for (let i = 0; i < totalMin; i++) raw[i] += Math.max(-MOMENTUM_PASS_CAP, Math.min(MOMENTUM_PASS_CAP, passPart[i]));
  // Light smoothing so one tap does not look like a mountain on its own.
  const minutes = raw.map((v, i) => ({
    minute: i + 1,
    value: Math.round(((raw[i - 1] || 0) * 0.25 + v * 0.5 + (raw[i + 1] || 0) * 0.25) * 100) / 100,
  }));
  const max = Math.max(2, ...minutes.map((m) => Math.abs(m.value)));
  return { minutes, max, goals, totalMin, possessionOnly: chances.length === 0 };
}

// ── Team rating ────────────────────────────────────────────────────────────
// Our own simple rating from what the tracker logs. Not Opta, not FotMob.
// Base 6.0. Goals and assists move it most; defensive work counts so
// keepers and defenders are not punished for low attacking numbers; a
// clean sheet helps the back line; cards and lost balls pull it down.
// Short cameos are pulled toward 6.0 so two good minutes cannot top the
// list, and the top-rated pick needs real minutes.
// The formula is the preserved baseline (FORMULAS.legacyRating) and is not
// changed. Only its minutes input is: when the clock never ran (stats
// entered after the game) minutes are UNKNOWN, not zero. Then the rating is
// worked out from the events without the cameo shrink, minutesKnown is
// false and the player is never eligible for "Top rated" (no ranking
// without minutes).
export const RATING_MIN_MINUTES = 20;
export function playerRatings(game, events, groupOf = {}, now = Date.now()) {
  const lines = playerLines(game, events, now);
  const minutesKnown = clockMs(game?.clock, now) > 0;
  const cap = (n, max) => Math.min(n, max);
  const out = {};
  for (const [uid, l] of Object.entries(lines)) {
    if (!l.minutes && !Object.values(l).some((v) => v > 0)) continue;
    const group = groupOf[uid] || "NONE";
    const pm = plusMinus(game, events, uid, now);
    let r = 6.0;
    r += l.goal * 1.0 + l.assist * 0.7;
    r += cap(l.key_pass, 5) * 0.15 + cap(l.big_chance, 4) * 0.25 - l.big_chance_missed * 0.3;
    r += cap(l.shot_on - l.goal, 6) * 0.1 - cap(l.shot_off, 6) * 0.05;
    r += cap(l.cross, 6) * 0.05 + cap(l.foul_won, 5) * 0.08 - cap(l.offside, 4) * 0.05;
    r += cap(l.won, 8) * 0.08 - cap(l.lost, 8) * 0.08;
    r += cap(l.tackle + l.interception, 8) * 0.08 + cap(l.clearance, 8) * 0.05;
    r += cap(l.duel_won + l.aerial_won, 8) * 0.05;
    if (l.pass >= 10) r += Math.max(-0.3, Math.min(0.3, ((l.pass / Math.max(1, l.pass + l.lost)) - 0.75) * 1.2));
    r += cap(l.save, 6) * 0.25;
    if (group === "GK") r -= pm.ga * 0.4;
    if (pm.ga === 0 && l.minutes >= 30) r += group === "GK" ? 0.5 : group === "DEF" ? 0.3 : group === "MID" ? 0.15 : 0;
    r -= l.foul * 0.1 + l.yellow * 0.3 + l.red * 1.2;
    const shrink = minutesKnown ? Math.min(1, l.minutes / 30) : 1;
    r = 6.0 + (r - 6.0) * shrink;
    out[uid] = {
      rating: Math.round(Math.max(4.0, Math.min(10.0, r)) * 10) / 10,
      minutes: l.minutes,
      minutesKnown,
      eligible: minutesKnown && l.minutes >= RATING_MIN_MINUTES,
    };
  }
  return out;
}
export function topRated(ratings) {
  const list = Object.entries(ratings || {})
    .filter(([, v]) => v.eligible)
    .sort((a, b) => b[1].rating - a[1].rating || b[1].minutes - a[1].minutes);
  return list.length ? { uid: list[0][0], ...list[0][1] } : null;
}

// ── Season comparison ──────────────────────────────────────────────────────
// Average of each stat row across other finished games, keyed by
// "Section|Label". Needs at least 3 games with that row before it shows,
// so one odd game never sets the baseline.
export function seasonRowAverages(others = [], minGames = 3) {
  const acc = {};
  for (const { game, events } of others) {
    for (const sec of statSections(game, events)) {
      for (const r of sec.rows) {
        if (r.us == null) continue;
        const k = `${sec.title}|${r.label}`;
        const a = (acc[k] = acc[k] || { sum: 0, n: 0 });
        a.sum += r.us; a.n += 1;
      }
    }
  }
  const out = {};
  for (const [k, a] of Object.entries(acc)) {
    if (a.n >= minGames) out[k] = Math.round((a.sum / a.n) * 10) / 10;
  }
  return out;
}

// ── Shot quality estimate ──────────────────────────────────────────────────
// A rough chance-quality estimate from spot alone: distance to goal and
// the angle to the two posts. It is an estimate for sizing dots on the
// shot map, not a trained xG model. Returns 0..1.
export function shotQuality(x, y) {
  if (x == null || y == null) return null;
  // Pitch yards: goal center at (0, 0), posts 4 yards either side.
  const px = (x - 0.5) * 74;
  const py = Math.max(1, y * 57);
  const dist = Math.hypot(px, py);
  const angle = Math.abs(Math.atan2(4 - px, py) - Math.atan2(-4 - px, py)); // radians to posts
  const logit = -1.1 + angle * 2.6 - dist * 0.055;
  const q = 1 / (1 + Math.exp(-logit));
  return Math.round(Math.min(0.92, Math.max(0.01, q)) * 100) / 100;
}

// ── Danger zones ───────────────────────────────────────────────────────────
// Where shots came from: left / center / right across the pitch, inside
// the box or outside it. Mapped shots only. side: "us" | "them" is just a
// label for the caller; the math is the same.
export function dangerZones(shots = []) {
  const grid = {
    inside: { left: 0, center: 0, right: 0 },
    outside: { left: 0, center: 0, right: 0 },
  };
  let mapped = 0;
  for (const s of shots) {
    if (s.x == null || s.y == null) continue;
    const { zone } = shotZone(s.x, s.y);
    const row = zone === "outside" ? "outside" : "inside";
    const col = s.x < 1 / 3 ? "left" : s.x > 2 / 3 ? "right" : "center";
    grid[row][col] += 1;
    mapped += 1;
  }
  return { grid, mapped };
}

// ── Top performers ─────────────────────────────────────────────────────────
// Leaders for the strip under the score. Only real leaders: a category
// with nobody above zero is left out.
export function topPerformers(game, events, ratings = {}, now = Date.now()) {
  const lines = playerLines(game, events, now);
  const leader = (key) => {
    const rows = Object.entries(lines)
      .map(([uid, l]) => ({ uid, value: l[key] || 0, minutes: l.minutes || 0 }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value || b.minutes - a.minutes);
    return rows.length ? rows[0] : null;
  };
  const best = topRated(ratings);
  return [
    ...(best ? [{ kind: "rating", label: "Top rated", uid: best.uid, value: best.rating.toFixed(1) }] : []),
    ...(leader("goal") ? [{ kind: "goals", label: "Goals", ...leader("goal") }] : []),
    ...(leader("key_pass") ? [{ kind: "keyPasses", label: "Key passes", ...leader("key_pass") }] : []),
    ...(leader("won") ? [{ kind: "won", label: "Ball won", ...leader("won") }] : []),
  ];
}

// ── Opponent scouting line ─────────────────────────────────────────────────
// One or two plain sentences from the opponent numbers we actually
// logged. Every claim needs enough data behind it; with too little
// logged it returns null and the card stays hidden.
export function opponentScoutingLine(game, events) {
  const name = game?.opponent || "They";
  const t = teamTotals(game, events);
  const marks = oppShotMarks(events); // own goals are not their shots
  const facts = [];
  if (marks.length >= 4) {
    const dz = dangerZones(marks);
    const inside = dz.grid.inside.left + dz.grid.inside.center + dz.grid.inside.right;
    const cols = ["left", "center", "right"].map((c) => [c, dz.grid.inside[c] + dz.grid.outside[c]]);
    const [topCol, topN] = cols.sort((a, b) => b[1] - a[1])[0];
    if (inside >= Math.ceil(marks.length / 2)) {
      facts.push(`${name} took ${inside} of ${marks.length} mapped shots from inside the box`);
    }
    if (topN >= 3 && topN >= marks.length / 2 && topCol !== "center") {
      facts.push(`${topN} of their ${marks.length} mapped shots came from the ${topCol} side`);
    } else if (topN >= 3 && topCol === "center" && !facts.length) {
      facts.push(`${topN} of their ${marks.length} mapped shots came through the middle`);
    }
  }
  const gh = goalHow(events).against;
  const setPiece = gh.corner + gh.fk + gh.pen;
  if (gh.total >= 2 && setPiece === gh.total) {
    facts.push(`all ${gh.total} of their goals came from set pieces`);
  } else if (gh.corner >= 2) {
    facts.push(`${gh.corner} of their goals came from corners`);
  }
  if (t.oppBigChances >= 3) facts.push(`they created ${t.oppBigChances} big chances`);
  if (t.oppCorners >= 6) facts.push(`they won ${t.oppCorners} corners`);
  if (t.oppCrosses >= 8) facts.push(`they put in ${t.oppCrosses} crosses`);
  if (!facts.length && t.oppShots >= 8 && t.oppShotsOn / t.oppShots >= 0.6) {
    facts.push(`${name} put ${t.oppShotsOn} of ${t.oppShots} shots on target`);
  }
  if (!facts.length) return null;
  const picked = facts.slice(0, 2);
  const sentence = picked.join(", and ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".";
}
