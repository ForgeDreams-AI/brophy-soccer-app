// ─── Intelligence: team metrics for one game (first slice of spec §4) ──────
// Every metric is an explainable object:
//   { key, label, value, num, den, unit, formula, eventIds, available, note }
// `formula` is a key into FORMULAS (definitions.js) or TEAM_FORMULAS below,
// so the UI can show definition, numerator, denominator and contributing
// events ("tap a number"). Values keep full precision; round at display.
// Pure, no Firebase.
import { pairedOppSaves } from "../gameStats";
import { FORMULAS, isAttempt, attemptOutcome, isOnTarget, isOppAttempt, isOppOnTarget, isOwnGoal, ratio, pctOf } from "./definitions";
import { possessionAnalysis } from "./possessionAnalysis";

export const TEAM_METRICS_VERSION = 1;

// Formulas the shared registry doesn't have yet (same shape as FORMULAS).
export const TEAM_FORMULAS = {
  goalsFor: { v: 1, label: "Goals for", unit: "count", def: "Our goals, including own goals by the opponent. Shootout kicks are not goals." },
  goalsAgainst: { v: 1, label: "Goals against", unit: "count", def: "Their goals, including own goals by us. Shootout kicks are not goals." },
  shotsByOutcome: { v: 1, label: "Shots by outcome", unit: "count", def: "Our attempts split into goal, saved, off target and blocked. Each attempt is counted once." },
  oppShots: { v: 1, label: "Their shots", unit: "count", def: "Their goals (not our own goals) + saves by our keeper + 'Opponent shot' taps. A save is their shot on target, so it is not counted again." },
  oppShotsOnTarget: { v: 1, label: "Their shots on target", unit: "count", def: "Their goals (not our own goals) plus saves by our keeper." },
  possessions: { v: 1, label: "Possessions", unit: "count", def: "Our possession chains (see 'Possessions ending in a shot' for how a chain starts and ends)." },
  chainLossRate: { v: 1, label: "Possessions ending in a loss", unit: "pct", num: "Our possessions ending in a Lost tap", den: "Our possessions", def: "Only possessions ended by a Lost-the-ball tap. Possessions that ended when the opponent appeared without a Lost tap are 'unknown', not losses." },
  passesPerPossession: { v: 1, label: "Passes per possession", unit: "rate", num: "Passes (inferred from taps)", den: "Our possessions", def: "Average passes in a possession." },
  attemptsPerPossession: { v: 1, label: "Shots per possession", unit: "rate", num: "Our attempts", den: "Our possessions", def: "Attempts per possession. Every attempt is counted, including rebounds that start their own possession." },
  turnoverRate: { v: 1, label: "Losses per possession", unit: "rate", num: "Lost-the-ball taps", den: "Our possessions", def: "How often a possession is given away. Cause of each loss is unknown unless reviewed." },
  corners: { v: 1, label: "Corners", unit: "count", def: "Corner taps (ours / theirs)." },
  fouls: { v: 1, label: "Fouls", unit: "count", def: "Fouls committed (ours / theirs)." },
  cards: { v: 1, label: "Cards", unit: "count", def: "Yellow and red cards (ours / theirs)." },
  bigChances: { v: 1, label: "Big chances", unit: "count", def: "Big chances created, missed and conceded. Only tracked from 2026-12-15; older games show 'not tracked', never zero." },
  oppKeeperSaves: { v: 1, label: "Their keeper's saves", unit: "count", def: "'Their keeper save' taps. A save matched to one of our logged shots on target (within 30 s) is the same shot; unmatched saves are listed but not added to our shots." },
  spatialCoverage: { v: 1, label: "Shot map coverage", unit: "count", def: "Our attempts with a valid spot (0–1 on both axes of the attacking half, goal at y = 0) out of all our attempts, blocked shots included." },
};

export const formulaFor = (key) => FORMULAS[key] || TEAM_FORMULAS[key] || null;

// Build one explainable metric.
export function metric(key, { value = null, num, den, unit, formula = key, eventIds = [], available = true, note } = {}) {
  const f = formulaFor(formula);
  const m = { key, label: f?.label || key, value: available ? value : null, unit: unit || f?.unit || "count", formula, eventIds, available };
  if (num !== undefined) m.num = num;
  if (den !== undefined) m.den = den;
  if (note) m.note = note;
  if (available && value == null && (unit || f?.unit) !== "count") { m.available = false; m.note = note || "Unavailable: nothing to divide by"; }
  return m;
}
const ids = (list) => list.map((e) => e.id).filter(Boolean);
const NOT_TRACKED = "Not tracked before 2026-12-15";

// Their keeper's saves matched to our logged shots on target (same shot),
// using the app's own pairing (gameStats.pairedOppSaves) so every screen
// agrees. A save with no logged shot is still a real attempt on target by us
// (the operator saw their keeper save it), so it counts as a saved attempt
// with the shooter unknown — the same rule as teamTotals.unattributedShots.
export function pairKeeperSaves(events) {
  const paired = pairedOppSaves(events);
  return { unmatched: events.filter((e) => e.type === "opp_save" && !paired.has(e)) };
}
// Our attempts, including unmatched keeper saves (shooter unknown).
export function teamAttempts(events) {
  return [...events.filter(isAttempt), ...pairKeeperSaves(events).unmatched];
}

export function teamMetrics(norm, lineup, { possession: pa } = {}) {
  const ev = norm?.events || [];
  const meta = norm?.meta || {};
  const game = norm?.game || {};
  const of = (pred) => ev.filter(pred);
  const T = (t) => of((e) => e.type === t);

  const goalsFor = T("goal");
  const goalsAgainst = T("opp_goal");
  const attempts = teamAttempts(ev);
  const byOutcome = { goal: [], saved: [], off: [], blocked: [] };
  for (const e of attempts) byOutcome[attemptOutcome(e)].push(e);
  const onTarget = attempts.filter((e) => isOnTarget(e) || e.type === "opp_save");
  const oppAttempts = of(isOppAttempt);
  const oppOn = of(isOppOnTarget);
  const passes = T("pass");
  const won = T("won");
  const lost = T("lost");
  const chains = pa || possessionAnalysis(norm);
  const chainIds = (o) => chains.chains.filter((c) => o.includes(c.outcome)).flatMap((c) => c.eventIds);
  const hasChains = chains.count > 0;
  const ext = Boolean(meta.extendedTracking);
  const extMetric = (key, list) => metric(key, { value: list.length, formula: "bigChances", eventIds: ids(list), available: ext, note: ext ? undefined : NOT_TRACKED });

  const pos = game.possession || {};
  const usMs = Number(pos.usMs) || 0; const themMs = Number(pos.themMs) || 0;
  const posNote = !(usMs + themMs) ? "Possession time was not recorded for this game" : pos.holder ? "Possession clock was still running when the game was saved; only the saved time is used" : undefined;

  const { unmatched } = pairKeeperSaves(ev);
  const spotMapped = attempts.filter((e) => e.spot);

  const m = {
    goalsFor: metric("goalsFor", { value: goalsFor.length, eventIds: ids(goalsFor), note: goalsFor.some(isOwnGoal) ? `${goalsFor.filter(isOwnGoal).length} own goal(s) by the opponent included` : undefined }),
    goalsAgainst: metric("goalsAgainst", { value: goalsAgainst.length, eventIds: ids(goalsAgainst), note: goalsAgainst.some(isOwnGoal) ? `${goalsAgainst.filter(isOwnGoal).length} own goal(s) by us included` : undefined }),
    shots: metric("shots", { value: attempts.length, eventIds: ids(attempts), note: unmatched.length ? `Includes ${unmatched.length} 'Their keeper save' tap(s) with no logged shot (shooter unknown)` : undefined }),
    shotsGoal: metric("shotsGoal", { value: byOutcome.goal.length, formula: "shotsByOutcome", eventIds: ids(byOutcome.goal) }),
    shotsSaved: metric("shotsSaved", { value: byOutcome.saved.length, formula: "shotsByOutcome", eventIds: ids(byOutcome.saved) }),
    shotsOff: metric("shotsOff", { value: byOutcome.off.length, formula: "shotsByOutcome", eventIds: ids(byOutcome.off) }),
    shotsBlocked: metric("shotsBlocked", { value: byOutcome.blocked.length, formula: "shotsByOutcome", eventIds: ids(byOutcome.blocked) }),
    shotsOnTarget: metric("shotsOnTarget", { value: onTarget.length, eventIds: ids(onTarget) }),
    oppShots: metric("oppShots", { value: oppAttempts.length, eventIds: ids(oppAttempts) }),
    oppShotsOnTarget: metric("oppShotsOnTarget", { value: oppOn.length, eventIds: ids(oppOn) }),
    shotDiff: metric("shotDiff", { value: attempts.length - oppAttempts.length, eventIds: ids([...attempts, ...oppAttempts]) }),
    onTargetPct: metric("onTargetPct", { value: pctOf(onTarget.length, attempts.length), num: onTarget.length, den: attempts.length, eventIds: ids(onTarget) }),
    blockedPct: metric("blockedPct", { value: pctOf(byOutcome.blocked.length, attempts.length), num: byOutcome.blocked.length, den: attempts.length, eventIds: ids(byOutcome.blocked) }),
    conversion: metric("conversion", { value: pctOf(byOutcome.goal.length, attempts.length), num: byOutcome.goal.length, den: attempts.length, eventIds: ids(byOutcome.goal) }),
    possession: metric("possession", { value: usMs + themMs ? pctOf(usMs, usMs + themMs) : null, num: usMs, den: usMs + themMs, unit: "pct", available: usMs + themMs > 0, note: posNote }),
    recoveries: metric("recoveries", { value: won.length, eventIds: ids(won) }),
    losses: metric("losses", { value: lost.length, eventIds: ids(lost) }),
    retention: metric("retention", { value: pctOf(passes.length, passes.length + lost.length), num: passes.length, den: passes.length + lost.length, eventIds: ids([...passes, ...lost]), note: "Proxy: every lost ball counts against it, not only failed passes" }),
    possessions: metric("possessions", { value: chains.count, eventIds: [], available: hasChains, note: hasChains ? undefined : "No possession taps in this game" }),
    chainShotRate: metric("chainShotRate", { value: pctOf(chains.endingInShot, chains.count), num: chains.endingInShot, den: chains.count, eventIds: chainIds(["shot", "goal"]), available: hasChains }),
    chainLossRate: metric("chainLossRate", { value: pctOf(chains.endingInLoss, chains.count), num: chains.endingInLoss, den: chains.count, eventIds: chainIds(["loss"]), available: hasChains }),
    passesPerPossession: metric("passesPerPossession", { value: ratio(chains.passes, chains.count), num: chains.passes, den: chains.count, available: hasChains }),
    attemptsPerPossession: metric("attemptsPerPossession", { value: ratio(attempts.length, chains.count), num: attempts.length, den: chains.count, eventIds: ids(attempts), available: hasChains }),
    turnoverRate: metric("turnoverRate", { value: ratio(lost.length, chains.count), num: lost.length, den: chains.count, eventIds: ids(lost), available: hasChains }),
    corners: metric("corners", { value: T("corner").length, eventIds: ids(T("corner")) }),
    oppCorners: metric("oppCorners", { value: T("opp_corner").length, formula: "corners", eventIds: ids(T("opp_corner")) }),
    fouls: metric("fouls", { value: T("foul").length, eventIds: ids(T("foul")) }),
    oppFouls: metric("oppFouls", { value: T("opp_foul").length, formula: "fouls", eventIds: ids(T("opp_foul")) }),
    yellow: metric("yellow", { value: T("yellow").length, formula: "cards", eventIds: ids(T("yellow")) }),
    red: metric("red", { value: T("red").length, formula: "cards", eventIds: ids(T("red")) }),
    oppYellow: metric("oppYellow", { value: T("opp_yellow").length, formula: "cards", eventIds: ids(T("opp_yellow")) }),
    oppRed: metric("oppRed", { value: T("opp_red").length, formula: "cards", eventIds: ids(T("opp_red")) }),
    bigChances: extMetric("bigChances", T("big_chance")),
    bigChancesMissed: extMetric("bigChancesMissed", T("big_chance_missed")),
    oppBigChances: extMetric("oppBigChances", T("opp_big_chance")),
    oppKeeperSaves: metric("oppKeeperSaves", { value: T("opp_save").length, eventIds: ids(T("opp_save")), available: ext, note: ext ? (unmatched.length ? `${unmatched.length} had no logged shot; counted as saved attempts, shooter unknown` : undefined) : NOT_TRACKED }),
    spatialCoverage: metric("spatialCoverage", { value: spotMapped.length, num: spotMapped.length, den: attempts.length, eventIds: ids(spotMapped), note: `${attempts.length - spotMapped.length} missing; spots are 0–1 of the attacking half, goal at y = 0` }),
  };
  // Label/unit fix-ups for metrics sharing a formula.
  const labels = { shotsGoal: "Shots: goal", shotsSaved: "Shots: saved", shotsOff: "Shots: off target", shotsBlocked: "Shots: blocked", oppCorners: "Their corners", oppFouls: "Their fouls", yellow: "Yellow cards", red: "Red cards", oppYellow: "Their yellow cards", oppRed: "Their red cards", bigChances: "Big chances created", bigChancesMissed: "Big chances missed", oppBigChances: "Their big chances" };
  for (const [k, l] of Object.entries(labels)) m[k].label = l;

  return {
    version: TEAM_METRICS_VERSION,
    gameId: game.id || null,
    opponent: game.opponent || "",
    final: Boolean(meta.final),
    score: { us: goalsFor.length, them: goalsAgainst.length },
    shootout: Array.isArray(game.shootout?.kicks) && game.shootout.kicks.length
      ? { us: game.shootout.kicks.filter((k) => k.s === "us" && k.ok).length, them: game.shootout.kicks.filter((k) => k.s === "them" && k.ok).length }
      : null,
    extendedTracking: ext,
    coverage: meta.coverage || null,
    lineupIssues: lineup?.issues || [],
    metrics: m,
    possession: chains,
  };
}

// W / D / L from a score (+ shootout when level). Same rule as the app.
export function resultOf(score, shootout) {
  if (score.us !== score.them) return score.us > score.them ? "W" : "L";
  if (shootout && shootout.us !== shootout.them) return shootout.us > shootout.them ? "W" : "L";
  return "D";
}
