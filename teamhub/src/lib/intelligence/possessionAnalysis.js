// ─── Intelligence: possession chains (first slice of spec §6) ──────────────
// Splits one normalised game into our possessions ("chains"). Pure.
//
// Definitions (v1):
// • A chain STARTS when we get the ball: a recovery ("won"), or our first
//   on-ball tap after a stoppage, a period boundary, a broken carrier
//   sequence, or one of our shots (rebound).
//     startType "regain"  – a won-the-ball tap (opponent had it before);
//               "restart" – first tap after a stoppage / period start;
//               "rebound" – our tap straight after our own BLOCKED shot,
//                           with no opponent tap or stoppage in between;
//               "unknown" – anything else (e.g. after a saved shot, or the
//                           carrier sequence broke because a tap was missed).
// • A chain ENDS at:
//     "goal"       – our goal (own goals by the opponent count as goals,
//                    not as attempts, so they end the chain as "goal");
//     "shot"       – any other attempt (saved, off target, blocked);
//     "loss"       – a Lost-the-ball tap;
//     "stoppage"   – a dead-ball marker ("dead"), a set piece, foul,
//                    offside, card or substitution;
//     "period_end" – the half / overtime ended, or the game did;
//     "unknown"    – the opponent shows up (their tap, a save by our keeper,
//                    a won-the-ball tap without a Lost before it) without a
//                    Lost tap: we don't know how we lost it, so we don't say.
// • Rebounds: a shot always ends its chain. A tap of ours right after a
//   blocked shot opens a new chain marked "rebound", so the follow-up is not
//   folded into the first chain and the first shot is never counted twice.
// • Dead-ball control: the tracker may clear the carrier without writing an
//   event. We detect that as a broken carrier sequence: a pass or loss whose
//   sender is not the player who last received the ball. That starts a new
//   chain ("unknown") instead of inventing a pass across the gap.
// • The first tap that establishes a carrier writes no event, so a chain's
//   clock start is its first recorded event: durations are a lower bound and
//   are only given when every event has an exact ms clock.
import { LINEUP_TYPES, isAttempt, isOppAttempt } from "./definitions";

export const CHAIN_VERSION = 1;

// Taps that show one of OUR players on the ball.
const ON_BALL = new Set(["pass", "won", "lost", "goal", "shot_on", "shot_off", "shot_blocked"]);
// Our taps that belong to a chain if one is open but never start one.
const ATTACH = new Set(["key_pass", "assist", "big_chance", "big_chance_missed", "cross"]);
// Dead-ball moments: the chain stops, the next tap starts a new one.
export const STOPPAGE_TYPES = new Set(["dead", "corner", "opp_corner", "foul", "opp_foul", "foul_won", "offside", "opp_offside", "yellow", "red", "opp_yellow", "opp_red", "sub"]);
// Opponent on the ball (or shooting at us).
const isOppEvent = (e) => isOppAttempt(e) || (typeof e.type === "string" && e.type.startsWith("opp_") && !STOPPAGE_TYPES.has(e.type));

export const PASS_BUCKETS = [
  { key: "0-1", label: "0–1 passes", min: 0, max: 1 },
  { key: "2-3", label: "2–3 passes", min: 2, max: 3 },
  { key: "4-6", label: "4–6 passes", min: 4, max: 6 },
  { key: "7-10", label: "7–10 passes", min: 7, max: 10 },
  { key: "11+", label: "11+ passes", min: 11, max: Infinity },
];
const START_AFTER = { restart: "restart", kickoff: "restart", blocked: "rebound" };
export const bucketOf =(passes) => PASS_BUCKETS.find((b) => passes >= b.min && passes <= b.max).key;

export function possessionChains(norm) {
  const events = norm?.events || [];
  const precise = norm?.meta?.clockPrecision === "ms" && norm?.meta?.endKnown !== false;
  const chains = [];
  let cur = null;          // open chain
  let carrier = null;      // our player on the ball, as far as the taps say
  let lastClosed = null;   // last closed chain (for trailing key pass / assist)
  let lastBoundary = "restart"; // what happened before the next chain starts
  let period = null;

  const open = (e, startType) => {
    cur = { id: `c${chains.length + 1}`, period: e.period, startMs: e.ms ?? null, endMs: e.ms ?? null, startType, outcome: null, passes: 0, players: [], eventIds: [], passIds: [], shotId: null };
    chains.push(cur);
  };
  const add = (e) => {
    if (e.id) cur.eventIds.push(e.id);
    if (e.ms != null) cur.endMs = e.ms;
    for (const u of [e.uid, e.toUid]) if (u && !cur.players.includes(u)) cur.players.push(u);
  };
  const close = (outcome, boundary) => {
    if (cur) {
      cur.outcome = outcome;
      cur.durationMs = precise && cur.startMs != null && cur.endMs != null ? Math.max(0, cur.endMs - cur.startMs) : null;
      lastClosed = cur;
    }
    cur = null; carrier = null; lastBoundary = boundary;
  };

  for (const e of events) {
    if (LINEUP_TYPES.has(e.type) && e.type !== "sub") continue;
    if (period != null && e.period !== period) close("period_end", "restart");
    period = e.period;

    if (STOPPAGE_TYPES.has(e.type)) { close("stoppage", "restart"); continue; }

    if (ON_BALL.has(e.type) && e.uid) {
      if (e.type === "won") {
        if (cur) close("unknown", "them");   // they had it in between, no Lost tap
        open(e, "regain");
      } else if (!cur) {
        // No won tap after the opponent had it: how we got it back is unknown.
        open(e, START_AFTER[lastBoundary] || "unknown");
      } else if ((e.type === "pass" || e.type === "lost") && carrier && e.uid !== carrier) {
        close("unknown", "gap");             // carrier sequence broke: missed tap or dead ball
        open(e, "unknown");
      }
      add(e);
      if (e.type === "pass") { cur.passes += 1; if (e.id) cur.passIds.push(e.id); carrier = e.toUid || null; }
      else if (e.type === "won") carrier = e.uid;
      else if (e.type === "lost") close("loss", "them");
      else if (e.type === "goal") { cur.shotId = e.id || null; close("goal", "kickoff"); }
      else if (isAttempt(e)) { cur.shotId = e.id || null; close("shot", e.type === "shot_blocked" ? "blocked" : "shot"); }
      continue;
    }
    if (e.type === "goal" && !e.uid) {         // their own goal / unassigned goal
      if (cur) { add(e); close("goal", "kickoff"); } else lastBoundary = "kickoff";
      continue;
    }
    if (ATTACH.has(e.type)) {
      if (cur) add(e);
      // Key pass / assist written right after the shot or goal they belong to.
      else if (lastClosed && lastClosed.shotId && e.id && (e.ms == null || lastClosed.endMs == null || Math.abs(e.ms - lastClosed.endMs) <= 2000)) lastClosed.eventIds.push(e.id);
      continue;
    }
    if (isOppEvent(e) || e.type === "save") { close("unknown", "them"); continue; }
    // Anything else (tackle, clearance, aerial… without a carrier change) is
    // neutral: it neither starts nor ends a chain.
    if (cur && e.uid) add(e);
  }
  close("period_end", "restart");
  return chains;
}

const rateRow = (list) => {
  const shots = list.filter((c) => c.outcome === "shot" || c.outcome === "goal").length;
  const goals = list.filter((c) => c.outcome === "goal").length;
  return { chains: list.length, shots, goals, shotRate: list.length ? shots / list.length : null, goalRate: list.length ? goals / list.length : null, eventIds: list.flatMap((c) => (c.shotId ? [c.shotId] : [])) };
};

// Chains + summary for one game.
export function possessionAnalysis(norm) {
  const chains = possessionChains(norm);
  const by = (o) => chains.filter((c) => c.outcome === o).length;
  const withDur = chains.filter((c) => c.durationMs != null);
  const buckets = PASS_BUCKETS.map((b) => ({ ...b, max: b.max === Infinity ? null : b.max, ...rateRow(chains.filter((c) => bucketOf(c.passes) === b.key)) }));
  const passes = chains.reduce((n, c) => n + c.passes, 0);
  return {
    version: CHAIN_VERSION,
    chains,
    count: chains.length,
    outcomes: { goal: by("goal"), shot: by("shot"), loss: by("loss"), stoppage: by("stoppage"), period_end: by("period_end"), unknown: by("unknown") },
    startTypes: Object.fromEntries(["regain", "restart", "rebound", "unknown"].map((k) => [k, chains.filter((c) => c.startType === k).length])),
    endingInShot: by("shot") + by("goal"),
    endingInLoss: by("loss"),
    passes,
    avgPasses: chains.length ? passes / chains.length : null,
    avgDurationMs: withDur.length ? withDur.reduce((n, c) => n + c.durationMs, 0) / withDur.length : null,
    durationCoverage: { known: withDur.length, total: chains.length },
    buckets,
  };
}

// Several games pooled: bucket volumes and rates over every chain.
export function pooledBuckets(analyses) {
  const all = analyses.flatMap((a) => a.chains);
  return PASS_BUCKETS.map((b) => ({ ...b, max: b.max === Infinity ? null : b.max, ...rateRow(all.filter((c) => bucketOf(c.passes) === b.key)) }));
}
