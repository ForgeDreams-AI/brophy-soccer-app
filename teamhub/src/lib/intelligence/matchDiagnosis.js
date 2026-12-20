// ─── Intelligence: match diagnosis (first slice of spec §12) ───────────────
// Deterministic, template-based full-time notes. Three parts:
//   observations  – up to 3 differences from this team's own baseline
//                   (strength or concern), each with its evidence;
//   filmQuestions – things worth looking at on video, with clock times;
//   keyMoments    – goals, red cards, missed big chances, long moves.
// Rules: the baseline is the earlier FINISHED games of the same team,
// excluding this match; a metric needs at least MIN_BASELINE_GAMES eligible
// earlier games or no comparison is made; a difference must pass the
// metric's documented threshold; the text states what happened, never why,
// and never invents video links or synced video times. Pure, no Firebase.
import { teamAttempts } from "./teamMetrics";
import { isOnTarget, isOppAttempt, LINEUP_TYPES, POSSESSION_TYPES, pctOf, ratio } from "./definitions";
import { possessionAnalysis } from "./possessionAnalysis";
import { clockText } from "./confidence";

export const DIAGNOSIS_VERSION = 1;
export const MIN_BASELINE_GAMES = 3;
const SEC = 1000;

// Metric catalogue. kind "count" → baseline = mean per game; "pct"/"rate" →
// baseline pooled (Σ num ÷ Σ den). Threshold: |difference| must reach BOTH
// `abs` (absolute) and `rel` × baseline. `minDen` = smallest denominator in
// THIS match for a percentage to be judged. `better` = which way is good.
export const DIAGNOSIS_METRICS = {
  shots: { label: "shots", kind: "count", better: "up", abs: 3, rel: 0.3 },
  oppShots: { label: "shots conceded", kind: "count", better: "down", abs: 3, rel: 0.3 },
  onTargetPct: { label: "shots on target", kind: "pct", better: "up", abs: 15, rel: 0, minDen: 5 },
  blockedPct: { label: "shots blocked", kind: "pct", better: "down", abs: 15, rel: 0, minDen: 5 },
  recoveries: { label: "recoveries", kind: "count", better: "up", abs: 5, rel: 0.2, needs: "possession" },
  turnoverRate: { label: "losses per possession", kind: "rate", better: "down", abs: 0.1, rel: 0, minDen: 20, needs: "possession" },
  chainShotRate: { label: "possessions ending in a shot", kind: "pct", better: "up", abs: 3, rel: 0.3, minDen: 20, needs: "possession" },
};

function numbers(norm) {
  const plays = norm.events.filter((e) => !LINEUP_TYPES.has(e.type));
  const attempts = teamAttempts(plays);
  const pa = possessionAnalysis(norm);
  const ids = (l) => l.map((e) => e.id).filter(Boolean);
  const blocked = attempts.filter((e) => e.type === "shot_blocked");
  const on = attempts.filter((e) => isOnTarget(e) || e.type === "opp_save");
  const won = plays.filter((e) => e.type === "won");
  const lost = plays.filter((e) => e.type === "lost");
  const opp = plays.filter(isOppAttempt);
  const shotChains = pa.chains.filter((c) => c.outcome === "shot" || c.outcome === "goal");
  return {
    hasPlays: plays.length > 0,
    hasPossession: plays.some((e) => POSSESSION_TYPES.has(e.type)) && pa.count > 0,
    v: {
      shots: { num: attempts.length, den: 1, events: attempts },
      oppShots: { num: opp.length, den: 1, events: opp },
      onTargetPct: { num: on.length, den: attempts.length, events: on },
      blockedPct: { num: blocked.length, den: attempts.length, events: blocked },
      recoveries: { num: won.length, den: 1, events: won },
      turnoverRate: { num: lost.length, den: pa.count, events: lost },
      chainShotRate: { num: shotChains.length, den: pa.count, events: shotChains.map((c) => ({ id: c.shotId, ms: c.endMs })) },
    },
    ids,
    pa,
  };
}

const valueOf = (kind, num, den) => (kind === "pct" ? pctOf(num, den) : kind === "rate" ? ratio(num, den) : num);
const fmt = (kind, v) => (v == null ? "–" : kind === "pct" ? `${Math.round(v)}%` : kind === "rate" ? (Math.round(v * 100) / 100).toFixed(2) : Number.isInteger(v) ? String(v) : (Math.round(v * 10) / 10).toFixed(1));

export function matchDiagnosis(norm, lineup, priorNorms = []) {
  const game = norm.game || {};
  const nameOf = (u) => game.roster?.[u]?.name || (u ? "Unknown player" : "No player recorded");
  const precise = norm.meta?.clockPrecision === "ms" && norm.meta?.endKnown !== false;
  const at = (ms) => (precise && ms != null ? clockText(ms) : null);
  const atText = (ms) => (at(ms) ? ` at ${at(ms)}` : "");
  const here = numbers(norm);

  // ── Observations vs baseline ──
  const prior = priorNorms.filter((p) => p.meta?.final && p.game?.id !== game.id && (!game.teamId || !p.game?.teamId || p.game.teamId === game.teamId)).map(numbers);
  const candidates = [];
  const skipped = [];
  for (const [key, def] of Object.entries(DIAGNOSIS_METRICS)) {
    const pool = prior.filter((p) => p.hasPlays && (def.needs !== "possession" || p.hasPossession));
    if (!here.hasPlays || (def.needs === "possession" && !here.hasPossession)) { skipped.push({ metric: key, reason: "not recorded in this match" }); continue; }
    if (pool.length < MIN_BASELINE_GAMES) { skipped.push({ metric: key, reason: `only ${pool.length} earlier game(s) with this data (need ${MIN_BASELINE_GAMES})` }); continue; }
    const cur = here.v[key];
    if (def.minDen && cur.den < def.minDen) { skipped.push({ metric: key, reason: `too few in this match (${cur.den})` }); continue; }
    const value = valueOf(def.kind, cur.num, cur.den);
    const sNum = pool.reduce((n, p) => n + p.v[key].num, 0);
    const sDen = pool.reduce((n, p) => n + p.v[key].den, 0);
    const baseline = def.kind === "count" ? sNum / pool.length : valueOf(def.kind, sNum, sDen);
    if (value == null || baseline == null) continue;
    const diff = value - baseline;
    const threshold = Math.max(def.abs, def.rel * Math.abs(baseline));
    if (Math.abs(diff) < threshold) continue;
    const good = def.better === "up" ? diff > 0 : diff < 0;
    const evIds = cur.events.map((e) => e.id).filter(Boolean);
    const minutes = cur.events.map((e) => at(e.ms)).filter(Boolean).slice(0, 12);
    const now = fmt(def.kind, value); const base = fmt(def.kind, baseline);
    const dir = diff > 0 ? "higher than" : "lower than";
    const prefix = def.kind === "count" ? `${now} ${def.label}` : def.kind === "pct" ? `${now} ${def.label} (${cur.num} of ${cur.den})` : `${now} ${def.label} (${cur.num} of ${cur.den})`;
    candidates.push({
      score: Math.abs(diff) / threshold,
      kind: good ? "strength" : "concern",
      text: `${prefix} — ${dir} the average of ${base} over the previous ${pool.length} games.`,
      evidence: { metric: key, value, baseline, baselineGames: pool.length, num: cur.num, den: def.kind === "count" ? null : cur.den, threshold, eventIds: evIds, minutes },
    });
  }
  candidates.sort((a, b) => b.score - a.score || a.evidence.metric.localeCompare(b.evidence.metric));
  const observations = candidates.slice(0, 3).map((o) => { const c = { ...o }; delete c.score; return c; });

  // ── Film questions ──
  const plays = norm.events.filter((e) => !LINEUP_TYPES.has(e.type));
  const filmQuestions = [];
  const lastLossBefore = (ms) => [...plays].reverse().find((e) => e.type === "lost" && e.ms != null && e.ms <= ms);
  for (const g of plays.filter((e) => e.type === "opp_goal")) {
    const l = precise ? lastLossBefore(g.ms) : null;
    const gap = l ? g.ms - l.ms : null;
    if (l && gap <= 60 * SEC) filmQuestions.push({ text: `Their goal${atText(g.ms)} came ${Math.round(gap / SEC)} s after we lost the ball (${nameOf(l.uid)}${atText(l.ms)}). What happened in between?`, clock: at(g.ms), eventIds: [l.id, g.id].filter(Boolean) });
    else filmQuestions.push({ text: `What led to their goal${atText(g.ms) || " (time not recorded)"}?`, clock: at(g.ms), eventIds: [g.id].filter(Boolean) });
  }
  if (precise) {
    const oppShots = plays.filter((e) => isOppAttempt(e) && e.type !== "opp_goal");
    const costly = [];
    for (const l of plays.filter((e) => e.type === "lost" && e.ms != null)) {
      const s = oppShots.find((x) => x.ms != null && x.ms >= l.ms && x.ms - l.ms <= 15 * SEC);
      const regained = s && plays.some((x) => x.type === "won" && x.ms > l.ms && x.ms < s.ms);
      if (s && !regained) costly.push({ l, s });
    }
    for (const { l, s } of costly.slice(0, 3)) filmQuestions.push({ text: `We lost the ball${atText(l.ms)} (${nameOf(l.uid)}) and they had a shot ${Math.round((s.ms - l.ms) / SEC)} s later. What happened after the loss?`, clock: at(l.ms), eventIds: [l.id, s.id].filter(Boolean) });
  }
  const blocked = plays.filter((e) => e.type === "shot_blocked");
  const attempts = teamAttempts(plays);
  if (blocked.length >= 3) {
    const times = blocked.map((e) => at(e.ms)).filter(Boolean);
    filmQuestions.push({ text: `${blocked.length} of our ${attempts.length} shots were blocked${times.length ? ` (${times.join(", ")})` : ""}. Where were they taken from, and who was between the shooter and goal?`, clock: times[0] || null, eventIds: blocked.map((e) => e.id).filter(Boolean) });
  }
  if (norm.meta?.extendedTracking) for (const e of plays.filter((x) => x.type === "big_chance_missed").slice(0, 2)) filmQuestions.push({ text: `Big chance missed${atText(e.ms)} (${nameOf(e.uid)}). How did the chance come about, and what decided the finish?`, clock: at(e.ms), eventIds: [e.id].filter(Boolean) });

  // ── Key moments ──
  const keyMoments = [];
  let us = 0; let them = 0;
  for (const e of plays) {
    if (e.type === "goal") { us += 1; keyMoments.push({ ms: e.ms, clock: at(e.ms), text: `${e.how === "own" ? "Own goal by the opponent" : `Goal — ${nameOf(e.uid)}`} (${us}–${them})`, eventIds: [e.id].filter(Boolean) }); }
    else if (e.type === "opp_goal") { them += 1; keyMoments.push({ ms: e.ms, clock: at(e.ms), text: `${e.how === "own" ? "Own goal (ours)" : "Goal conceded"} (${us}–${them})`, eventIds: [e.id].filter(Boolean) }); }
    else if (e.type === "red") keyMoments.push({ ms: e.ms, clock: at(e.ms), text: `Red card — ${nameOf(e.uid)}`, eventIds: [e.id].filter(Boolean) });
    else if (e.type === "opp_red") keyMoments.push({ ms: e.ms, clock: at(e.ms), text: "Red card for the opponent", eventIds: [e.id].filter(Boolean) });
    else if (e.type === "big_chance_missed" && norm.meta?.extendedTracking) keyMoments.push({ ms: e.ms, clock: at(e.ms), text: `Big chance missed — ${nameOf(e.uid)}`, eventIds: [e.id].filter(Boolean) });
  }
  const OUT = { goal: "a goal", shot: "a shot" };
  for (const c of here.pa.chains.filter((x) => (x.outcome === "shot" || x.outcome === "goal") && x.passes >= 5 && x.outcome !== "goal")) {
    keyMoments.push({ ms: c.endMs, clock: at(c.endMs), text: `Move of ${c.passes} passes ending in ${OUT[c.outcome]}`, eventIds: c.eventIds });
  }
  keyMoments.sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0));

  return {
    version: DIAGNOSIS_VERSION,
    gameId: game.id || null,
    baselineGames: prior.filter((p) => p.hasPlays).length,
    baselineNote: prior.filter((p) => p.hasPlays).length < MIN_BASELINE_GAMES ? `Fewer than ${MIN_BASELINE_GAMES} earlier finished games: no comparisons yet.` : null,
    observations,
    skipped,
    filmQuestions: filmQuestions.slice(0, 6),
    keyMoments: keyMoments.slice(0, 12).map((k) => ({ clock: k.clock, text: k.text, eventIds: k.eventIds })),
    clockNote: precise ? null : "Clock times unavailable for this game (the clock did not run or some events have no time).",
    lineupIssues: lineup?.issues?.length || 0,
  };
}
