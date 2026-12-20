// ─── Intelligence: position-rating PILOT (runs beside the legacy rating) ───
// pilotRatings(norm, lineup, opts) rates every player in one game from the
// same normalised events the legacy playerRatings() sees, and returns both
// side by side. Coach-only, experimental, not validated. Pure, no Firebase.
//
// How raw events become a 0–10 category score (config: ratingConfig.js):
//  1. Acts, not taps. Tags from one action are linked first: the same player,
//     within 5 s of exact clock (ms; phone time only when neither has a clock
//     — never by minute). Creative tags (assist > big chance > key pass >
//     cross) count once at the highest value; a recovery tagged won + tackle
//     (+ interception / duel won) is ONE defending act and its duel tag earns
//     no extra duel credit; a big chance missed linked to a shot replaces that
//     shot's value. An assist only counts as an assist when it belongs to a
//     goal (gameStats.assistLinks); otherwise it is valued as a key pass.
//  2. Per role. Events are split by the position spell they happened in;
//     each spell is rated against its own role baseline and weights, and the
//     player's score is the minutes-weighted average of the spell scores.
//  3. Rates with shrinkage. Count categories are value per 80 minutes, shrunk
//     toward the role baseline as if the player had also played K (60) extra
//     minutes exactly at baseline:  (total + mean·K/80) / ((min + K)/80).
//     Ball security is losses per touch (touches = passes sent + received +
//     attempts + recovery acts + losses), shrunk with a prior of 15 touches.
//     So 25 recoveries and 20 losses do not cancel: recoveries are judged
//     against the role's defending rate, losses against involvement.
//  4. z = (shrunk − mean) / spread (inverted for losses and discipline), then
//     score = 10 / (1 + e^−(0.6·z + ln 1.5)): 6.0 at baseline, smooth
//     diminishing returns toward 0 and 10 instead of hard caps.
//  5. Support. A category with no evidence (stat not tracked in that game, no
//     touches, no shots faced) is unsupported: shown as missing, its weight
//     re-spread over the supported ones (effective weights). If supported
//     categories carry < 50% of the role's weight the score is withheld.
//  Duels: only "won" is tracked, so no success rate — bounded volume credit
//  (z in [0, 1.5]); a duel lost event (future) switches on a success rate.
//  True pass completion only when every loss in the game has a review cause;
//  otherwise distribution is volume only and the retention proxy lives in
//  ball security. Keepers use a dedicated model (save % shrunk toward a
//  baseline, no shot difficulty invented).
import { PILOT_CONFIG, CATEGORIES, GK_CATEGORIES, CATEGORY_LABEL, weightsFor, baselinesFor, roleFor, bandFor } from "./ratingConfig";
import { isAttempt, isOppAttempt, isOwnGoal, LINEUP_TYPES, round1 } from "./definitions";
import { reconstructLineup } from "./lineups";
import { playerRatings as legacyPlayerRatings } from "../gameAnalytics";
import { assistLinks } from "../gameStats";

export const FORMULA_VERSION = PILOT_CONFIG.version;
const MIN = 60000;
const PASS_CAUSES = new Set(["incomplete_pass", "failed_pass", "pass", "failed_cross", "cross"]);
const KIND_LABEL = {
  goal: "Goals", shot_on: "Saved shots", shot_off: "Shots off target", shot_blocked: "Blocked shots", big_chance_missed: "Big chances missed",
  assist: "Assists", big_chance: "Big chances created", key_pass: "Key passes", cross: "Crosses", pass: "Passes sent",
  recovery: "Recoveries (won / tackle / interception, linked)", clearance: "Clearances", save: "Saves (outfield)",
  duel_won: "Duels won", aerial_won: "Aerial duels won", foul_won: "Fouls won", foul: "Fouls", yellow: "Yellow cards", red: "Red cards",
};

// ── Curve and shrinkage ────────────────────────────────────────────────────
export function curveScore(z, config = PILOT_CONFIG) {
  const { centre, slope } = config.curve;
  return 10 / (1 + Math.exp(-(slope * z + Math.log(centre / (10 - centre)))));
}
export const shrinkRate = (total, minutes, mean, K, S = 80) => (total + (mean * K) / S) / ((minutes + K) / S);
export const shrinkRatio = (num, den, base, K) => (num + base * K) / (den + K);

// ── 1. Acts ────────────────────────────────────────────────────────────────
const near = (a, b, w) => {
  if (a.ms != null && b.ms != null) return Math.abs(a.ms - b.ms) <= w;
  if (a.ms == null && b.ms == null && a.ts != null && b.ts != null) return Math.abs(a.ts - b.ts) <= w;
  return false;
};
function clusters(list, w) {
  const out = [];
  for (const e of list) {
    const c = out.find((c) => near(c[0], e, w));
    if (c) c.push(e); else out.push([e]);
  }
  return out;
}
const CREATIVE_RANK = ["assist", "big_chance", "key_pass", "cross"];
const RECOVERY = new Set(["won", "tackle", "interception"]);
const DUEL = new Set(["duel_won", "aerial_won"]);

// Every play turned into attributed items { uid, ms, ts, cat, kind, ids, … }.
export function collectActs(norm, config = PILOT_CONFIG) {
  const w = config.linkWindowMs;
  const plays = norm.events.filter((e) => !LINEUP_TYPES.has(e.type));
  const linked = assistLinks(plays).linked;
  const items = []; const links = []; const notes = { unlinkedAssists: [], selfPasses: [] };
  const item = (e, cat, kind, extra = {}) => items.push({ uid: e.uid, ms: e.ms ?? null, ts: e.ts ?? null, cat, kind, ids: [e.id].filter(Boolean), ...extra });
  const byUid = {};
  for (const e of plays) if (e.uid) (byUid[e.uid] = byUid[e.uid] || []).push(e);

  for (const [uid, evs] of Object.entries(byUid)) {
    // Finishing: each attempt is its own act; a linked big chance missed replaces its value.
    const attempts = evs.filter((e) => isAttempt(e));
    const fin = attempts.map((e) => ({ e, kind: e.type, ids: [e.id] }));
    for (const b of evs.filter((e) => e.type === "big_chance_missed")) {
      const a = fin.find((f) => near(f.e, b, w) && !f.bcm);
      if (a) { a.bcm = true; a.ids.push(b.id); if (a.kind !== "goal") a.kind = "big_chance_missed"; links.push({ uid, kept: a.e.id, absorbed: [b.id], rule: "big chance missed linked to its shot" }); }
      else fin.push({ e: b, kind: "big_chance_missed", ids: [b.id], standalone: true });
    }
    for (const f of fin) items.push({ uid, ms: f.e.ms ?? null, ts: f.e.ts ?? null, cat: "finishing", kind: f.kind, ids: f.ids.filter(Boolean), attempt: !f.standalone });

    // Creativity: one act per cluster, highest value wins.
    const creative = evs.filter((e) => CREATIVE_RANK.includes(e.type));
    for (const c of clusters(creative, w)) {
      const kinds = c.map((e) => {
        if (e.type !== "assist") return e.type;
        if (linked.has(e)) return "assist";
        notes.unlinkedAssists.push(e.id); return "key_pass";
      });
      const kind = CREATIVE_RANK.find((k) => kinds.includes(k));
      items.push({ uid, ms: c[0].ms ?? null, ts: c[0].ts ?? null, cat: "creativity", kind, ids: c.map((e) => e.id).filter(Boolean) });
      if (c.length > 1) links.push({ uid, kept: c[kinds.indexOf(kind)].id, absorbed: c.filter((_, i) => i !== kinds.indexOf(kind)).map((e) => e.id), rule: "creative tags of one act count once" });
    }

    // Defending / duels: won + tackle + interception + duel tags of one act.
    const def = evs.filter((e) => RECOVERY.has(e.type) || DUEL.has(e.type));
    for (const c of clusters(def, w)) {
      const isRec = c.some((e) => RECOVERY.has(e.type));
      const kind = isRec ? "recovery" : c[0].type;
      items.push({ uid, ms: c[0].ms ?? null, ts: c[0].ts ?? null, cat: isRec ? "defending" : "duels", kind, ids: c.map((e) => e.id).filter(Boolean), inferred: c.every((e) => e.src === "inferred") });
      if (c.length > 1) links.push({ uid, kept: c[0].id, absorbed: c.slice(1).map((e) => e.id), rule: isRec ? "one recovery act (won/tackle/interception/duel)" : "one duel" });
    }

    for (const e of evs) {
      if (e.type === "clearance") item(e, "defending", "clearance");
      else if (e.type === "foul_won") item(e, "duels", "foul_won");
      else if (e.type === "duel_lost" || e.type === "aerial_lost") item(e, "duelsLost", e.type);
      else if (e.type === "foul" || e.type === "yellow" || e.type === "red") item(e, "discipline", e.type);
      else if (e.type === "save") item(e, "save", "save");
      else if (e.type === "lost") item(e, "loss", "lost", { cause: e.cause || null });
      else if (e.type === "pass") {
        item(e, "pass", "pass", { inferred: e.src === "inferred" });
        if (e.toUid && e.toUid !== uid) items.push({ uid: e.toUid, ms: e.ms ?? null, ts: e.ts ?? null, cat: "received", kind: "received", ids: [e.id].filter(Boolean) });
        else if (e.toUid === uid) notes.selfPasses.push(e.id);
      }
    }
  }
  // Goals conceded (not own goals) — attributed to the keeper later, by spell.
  const conceded = plays.filter((e) => e.type === "opp_goal" && !isOwnGoal(e));
  const typesSeen = new Set(plays.map((e) => e.type));
  const lossesAll = plays.filter((e) => e.type === "lost");
  const ctx = {
    extended: Boolean(norm.meta?.extendedTracking),
    possessionTracked: ["pass", "won", "lost"].some((t) => typesSeen.has(t)),
    duelLossTracked: typesSeen.has("duel_lost") || typesSeen.has("aerial_lost"),
    lossesClassified: lossesAll.length > 0 && lossesAll.every((e) => e.cause && e.cause !== "unknown"),
  };
  return { items, conceded, links, notes, ctx };
}

// ── 2. Roles per spell ─────────────────────────────────────────────────────
// → { [uid]: [{ from, to, role, fallback, note, label }] } (on-field time only)
export function roleSpells(lineup, groupOf = {}, config = PILOT_CONFIG) {
  const out = {};
  for (const [uid, spells] of Object.entries(lineup.spells || {})) {
    const pos = (lineup.positions?.[uid] || []).filter((p) => p.to > p.from);
    const list = pos.map((p) => ({ from: p.from, to: p.to, label: p.label, ...roleFor(p.label, p.group, config) }));
    // On-field time no position spell covers → roster group fallback (or withheld).
    for (const s of spells) {
      let cursor = s.from;
      const inside = pos.filter((p) => p.to > s.from && p.from < s.to).sort((a, b) => a.from - b.from);
      const gaps = [];
      for (const p of inside) { if (p.from > cursor) gaps.push([cursor, p.from]); cursor = Math.max(cursor, p.to); }
      if (cursor < s.to) gaps.push([cursor, s.to]);
      for (const [from, to] of gaps) if (to > from) list.push({ from, to, label: null, ...roleFor(null, groupOf[uid], config) });
    }
    out[uid] = list.sort((a, b) => a.from - b.from);
  }
  return out;
}
const inSpell = (s, ms) => (s.from === 0 ? ms >= s.from : ms > s.from) && ms <= s.to;

// ── 3. Tally and score one player in one role ──────────────────────────────
export function tally(items) {
  const t = { finishing: {}, creativity: {}, defending: {}, duels: {}, discipline: {}, duelsLost: 0, passes: 0, inferredPasses: 0, received: 0, losses: 0, failedPasses: 0, attempts: 0, saves: 0, conceded: 0, ids: {} };
  const add = (k, id) => { (t.ids[k] = t.ids[k] || []).push(...id); };
  for (const it of items) {
    if (["finishing", "creativity", "defending", "duels", "discipline"].includes(it.cat)) { t[it.cat][it.kind] = (t[it.cat][it.kind] || 0) + 1; add(it.cat, it.ids); }
    if (it.cat === "finishing" && it.attempt) t.attempts += 1;
    if (it.cat === "pass") { t.passes += 1; if (it.inferred) t.inferredPasses += 1; add("distribution", it.ids); }
    if (it.cat === "received") { t.received += 1; add("ballSecurity", it.ids); }
    if (it.cat === "loss") { t.losses += 1; if (PASS_CAUSES.has(it.cause)) t.failedPasses += 1; add("ballSecurity", it.ids); }
    if (it.cat === "duelsLost") { t.duelsLost += 1; add("duels", it.ids); }
    if (it.cat === "save") { t.saves += 1; add("save", it.ids); }
    if (it.cat === "conceded") { t.conceded += 1; add("conceded", it.ids); }
  }
  // Outfield saves (a block on the line) are defending acts.
  t.recoveryActs = t.defending.recovery || 0;
  t.touches = t.passes + t.received + t.attempts + t.recoveryActs + t.losses;
  return t;
}
const valueOf = (parts, values) => Object.entries(parts).reduce((n, [k, c]) => n + c * (values[k] ?? 0), 0);
const contribs = (parts, values, sign = 1) => Object.entries(parts).map(([kind, count]) => ({
  kind, label: KIND_LABEL[kind] || kind, count, each: (values[kind] ?? 0) * sign, total: count * (values[kind] ?? 0) * sign,
}));

function rateCat(cat, total, minutes, [mean, spread], config, { invert = false, zMin = -Infinity, zMax = Infinity } = {}) {
  const S = config.standardMinutes;
  const observed = minutes > 0 ? (total * S) / minutes : null;
  const shrunk = shrinkRate(total, minutes, mean, config.priorMinutes, S);
  const z = Math.min(zMax, Math.max(zMin, (invert ? mean - shrunk : shrunk - mean) / spread));
  return { score: curveScore(z, config), z, observedPer80: observed, shrunkPer80: shrunk, baseline: { mean, spread, unit: "per 80" } };
}
const unsupported = (reason, extra = {}) => ({ score: null, supported: false, reason, ...extra });

export function scoreCategories(role, t, minutes, ctx, base, config = PILOT_CONFIG) {
  const V = config.values;
  const out = {};
  const opp = { minutes };
  const cats = role === "GK" ? GK_CATEGORIES : CATEGORIES;
  for (const cat of cats) {
    const notes = [];
    let r;
    if (cat === "finishing") {
      const parts = { ...t.finishing }; if (!ctx.extended) notes.push("big chances missed not tracked in this game");
      r = { ...rateCat(cat, valueOf(parts, V.finishing), minutes, base.finishing, config), raw: { ...parts, attempts: t.attempts }, contributions: contribs(parts, V.finishing), opportunities: opp };
    } else if (cat === "creativity") {
      const parts = { ...t.creativity }; if (!ctx.extended) notes.push("big chances created and crosses not tracked in this game");
      r = { ...rateCat(cat, valueOf(parts, V.creativity), minutes, base.creativity, config), raw: parts, contributions: contribs(parts, V.creativity), opportunities: opp };
    } else if (cat === "distribution") {
      if (!ctx.possessionTracked) r = unsupported("passes not tracked in this game");
      else {
        r = { ...rateCat(cat, t.passes, minutes, base.distribution, config), raw: { passes: t.passes, inferred: t.inferredPasses }, contributions: contribs({ pass: t.passes }, V.distribution), opportunities: opp };
        if (t.inferredPasses) notes.push(`${t.inferredPasses} of ${t.passes} passes inferred from consecutive taps (assumed completed)`);
        if (ctx.lossesClassified) {
          const att = t.passes + t.failedPasses;
          const c = shrinkRatio(t.passes, att, 0.75, config.priorPassAttempts);
          const zc = (c - 0.75) / 0.1;
          r.raw.failedPasses = t.failedPasses; r.completion = { observed: att ? t.passes / att : null, shrunk: c, attempts: att };
          r.z = (r.z + zc) / 2; r.score = curveScore(r.z, config);
          notes.push("includes true completion (every loss in this game has a reviewed cause)");
        } else notes.push("volume only: true completion needs reviewed loss causes");
      }
    } else if (cat === "ballSecurity") {
      if (!ctx.possessionTracked) r = unsupported("possession taps not tracked in this game");
      else if (!t.touches) r = unsupported("no touches recorded", { raw: { losses: 0, touches: 0 } });
      else {
        const [mean, spread] = base.ballSecurity;
        const shrunk = shrinkRatio(t.losses, t.touches, mean, config.priorTouches);
        const z = (mean - shrunk) / spread;
        r = { score: curveScore(z, config), z, observedRate: t.losses / t.touches, shrunkRate: shrunk, baseline: { mean, spread, unit: "losses per touch" },
          raw: { losses: t.losses, touches: t.touches, passesSent: t.passes, passesReceived: t.received, attempts: t.attempts, recoveries: t.recoveryActs },
          contributions: [{ kind: "lost", label: "Balls lost", count: t.losses, each: null, total: -t.losses }, { kind: "touches", label: "Touches (involvement)", count: t.touches, each: null, total: 0 }],
          opportunities: { touches: t.touches } };
        notes.push("retention proxy: every loss counts, cause unknown unless reviewed");
      }
    } else if (cat === "defending") {
      if (!ctx.possessionTracked && !ctx.extended) r = unsupported("recoveries not tracked in this game");
      else {
        const parts = { ...t.defending }; if (t.saves && role !== "GK") parts.save = t.saves;
        const values = { ...V.defending, save: 1 };
        if (!ctx.extended) notes.push("tackles, interceptions and clearances not tracked in this game (recoveries only)");
        r = { ...rateCat(cat, valueOf(parts, values), minutes, base.defending, config), raw: parts, contributions: contribs(parts, values), opportunities: opp };
      }
    } else if (cat === "duels") {
      if (!ctx.extended) r = unsupported("duels not tracked in this game");
      else if (ctx.duelLossTracked) {
        const won = (t.duels.duel_won || 0) + (t.duels.aerial_won || 0); const att = won + t.duelsLost;
        if (!att) r = unsupported("no duels recorded");
        else {
          const s = shrinkRatio(won, att, 0.5, 6); const z = (s - 0.5) / 0.15;
          r = { score: curveScore(z, config), z, observedRate: won / att, shrunkRate: s, baseline: { mean: 0.5, spread: 0.15, unit: "duel success" }, raw: { won, lost: t.duelsLost }, contributions: contribs(t.duels, V.duels), opportunities: { duels: att } };
        }
      } else {
        const parts = { ...t.duels };
        r = { ...rateCat(cat, valueOf(parts, V.duels), minutes, base.duels, config, { zMin: 0, zMax: config.duelsMaxZ }), raw: parts, contributions: contribs(parts, V.duels), opportunities: opp };
        notes.push("volume credit only (duels lost are not tracked, so no success rate); bounded");
      }
    } else if (cat === "discipline") {
      const parts = { ...t.discipline };
      r = { ...rateCat(cat, valueOf(parts, V.discipline), minutes, base.discipline, config, { invert: true }), raw: parts, contributions: contribs(parts, V.discipline, -1), opportunities: opp };
    } else if (cat === "shotStopping") {
      const faced = t.saves + t.conceded;
      if (!faced) r = unsupported("no shots on target faced", { raw: { saves: 0, conceded: t.conceded, faced: 0 } });
      else {
        const [mean, spread] = base.shotStopping;
        const s = shrinkRatio(t.saves, faced, mean, config.priorShotsOnTarget); const z = (s - mean) / spread;
        r = { score: curveScore(z, config), z, observedRate: t.saves / faced, shrunkRate: s, baseline: { mean, spread, unit: "save %" },
          raw: { saves: t.saves, conceded: t.conceded, faced },
          contributions: [{ kind: "save", label: "Saves", count: t.saves, each: null, total: t.saves }, { kind: "conceded", label: "Goals conceded (on target, not own goals)", count: t.conceded, each: null, total: -t.conceded }],
          opportunities: { shotsOnTargetFaced: faced } };
        notes.push("no shot difficulty available: every shot on target weighs the same; no fault assumed");
      }
    }
    out[cat] = { label: CATEGORY_LABEL[cat], supported: r.supported !== false, ...r, eventIds: t.ids[cat === "shotStopping" ? "save" : cat] || [], notes };
    if (cat === "shotStopping") out[cat].eventIds = [...(t.ids.save || []), ...(t.ids.conceded || [])];
  }
  return out;
}

function combine(role, cats, config) {
  const w = weightsFor(role, config);
  const supported = Object.keys(w).filter((c) => w[c] > 0 && cats[c]?.supported);
  const missing = Object.keys(w).filter((c) => w[c] > 0 && !cats[c]?.supported);
  const share = supported.reduce((n, c) => n + w[c], 0);
  const eff = Object.fromEntries(Object.keys(w).map((c) => [c, supported.includes(c) && share ? (w[c] / share) * 100 : 0]));
  for (const c of Object.keys(w)) if (cats[c]) {
    cats[c].weight = w[c]; cats[c].effectiveWeight = eff[c];
    cats[c].weighted = cats[c].supported ? (eff[c] / 100) * cats[c].score : 0;
    cats[c].vsCentre = cats[c].supported ? (eff[c] / 100) * (cats[c].score - config.curve.centre) : 0;
  }
  if (share < config.minSupportedWeight) return { score: null, reason: `supported categories carry only ${share}% of the ${role} weight`, effectiveWeights: eff, missing, supportedShare: share };
  return { score: supported.reduce((n, c) => n + (eff[c] / 100) * cats[c].score, 0), effectiveWeights: eff, missing, supportedShare: share };
}

// ── Team impact (descriptive) and composite ────────────────────────────────
export function teamImpact(norm, lineup, uid, config = PILOT_CONFIG) {
  const minutes = (lineup.minutesMs?.[uid] || 0) / MIN;
  const on = (e) => e.ms != null && lineup.onAt(uid, e.ms);
  let gf = 0; let ga = 0; let sf = 0; let sa = 0;
  for (const e of norm.events) {
    if (!on(e)) continue;
    if (e.type === "goal") gf += 1;
    if (e.type === "opp_goal") ga += 1;
    if (isAttempt(e)) sf += 1;
    if (isOppAttempt(e)) sa += 1;
  }
  const per80 = (v) => (minutes > 0 ? (v * config.standardMinutes) / minutes : null);
  return {
    minutes, goalsFor: gf, goalsAgainst: ga, shotsFor: sf, shotsAgainst: sa,
    goalDiffPer80: per80(gf - ga), shotDiffPer80: per80(sf - sa),
    sample: minutes < 40 ? "very small" : "one game",
    score: null, descriptive: true,
    note: "Team output while on the field. Descriptive only: not in the statistical score, and overlaps the legacy rating's clean-sheet and goals-conceded terms.",
  };
}

// Optional composite: only when statistical, team impact and coach scores all
// exist on the same 0–10 scale. Never substitutes zero.
export function composite(statistical, impact, coach, weights = PILOT_CONFIG.composite) {
  const parts = { statistical, teamImpact: impact, coach };
  const missing = Object.entries(parts).filter(([, v]) => !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10)).map(([k]) => k);
  if (missing.length) return { value: null, reason: `needs ${missing.join(", ")} on a 0–10 scale` };
  const tot = weights.statistical + weights.teamImpact + weights.coach;
  return { value: (statistical * weights.statistical + impact * weights.teamImpact + coach * weights.coach) / tot, weights, reason: null };
}
const coachScore = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 10 ? v : null);

// ── Baselines from earlier games (never the game being rated) ──────────────
export function deriveBaselines(priorNorms = [], { excludeGameId = null, groupOf = {}, config = PILOT_CONFIG } = {}) {
  const S = config.standardMinutes;
  const acc = {};   // role → { minutes, rate cats totals, losses, touches, saves, faced }
  const games = [];
  for (const norm of priorNorms) {
    if (!norm?.game || norm.game.id === excludeGameId || !norm.meta?.final) continue;
    const lineup = reconstructLineup(norm);
    if (!lineup.endKnown) continue;
    games.push(norm.game.id);
    const { items, conceded, ctx } = collectActs(norm, config);
    const spells = roleSpells(lineup, groupOf, config);
    for (const [uid, list] of Object.entries(spells)) {
      for (const sp of list) {
        if (!sp.role) continue;
        const mine = items.filter((it) => it.uid === uid && it.ms != null && inSpell(sp, it.ms));
        if (sp.role === "GK") for (const g of conceded) if (g.ms != null && inSpell(sp, g.ms)) mine.push({ cat: "conceded", ids: [g.id] });
        const t = tally(mine);
        const a = (acc[sp.role] = acc[sp.role] || { minutes: 0, dist: 0, distMin: 0, def: 0, defMin: 0, duels: 0, duelMin: 0, fin: 0, cre: 0, dis: 0, losses: 0, touches: 0, saves: 0, faced: 0 });
        const m = (sp.to - sp.from) / MIN;
        a.minutes += m; a.fin += valueOf(t.finishing, config.values.finishing); a.cre += valueOf(t.creativity, config.values.creativity);
        a.dis += valueOf(t.discipline, config.values.discipline);
        if (ctx.possessionTracked) { a.dist += t.passes; a.distMin += m; a.losses += t.losses; a.touches += t.touches; }
        if (ctx.possessionTracked || ctx.extended) { a.def += valueOf(t.defending, config.values.defending); a.defMin += m; }
        if (ctx.extended) { a.duels += valueOf(t.duels, config.values.duels); a.duelMin += m; }
        a.saves += t.saves; a.faced += t.saves + t.conceded;
      }
    }
  }
  const Kb = config.baselinePriorMinutes;
  const blend = (fixed, total, min) => [shrinkRate(total, min, fixed[0], Kb, S), fixed[1]];
  const table = {};
  for (const role of [...Object.keys(config.weights), "DEF", "GK"]) {
    const fixed = baselinesFor(role, config); const a = acc[role];
    if (!a) { table[role] = fixed; continue; }
    table[role] = role === "GK"
      ? { ...fixed, shotStopping: [shrinkRatio(a.saves, a.faced, fixed.shotStopping[0], 20), fixed.shotStopping[1]], distribution: blend(fixed.distribution, a.dist, a.distMin), ballSecurity: [shrinkRatio(a.losses, a.touches, fixed.ballSecurity[0], 100), fixed.ballSecurity[1]], discipline: blend(fixed.discipline, a.dis, a.minutes) }
      : { finishing: blend(fixed.finishing, a.fin, a.minutes), creativity: blend(fixed.creativity, a.cre, a.minutes), distribution: blend(fixed.distribution, a.dist, a.distMin),
        ballSecurity: [shrinkRatio(a.losses, a.touches, fixed.ballSecurity[0], 100), fixed.ballSecurity[1]], defending: blend(fixed.defending, a.def, a.defMin),
        duels: blend(fixed.duels, a.duels, a.duelMin), discipline: blend(fixed.discipline, a.dis, a.minutes) };
  }
  return { table, games, roleMinutes: Object.fromEntries(Object.entries(acc).map(([r, a]) => [r, a.minutes])) };
}

// ── Main ───────────────────────────────────────────────────────────────────
// opts: { priorNorms, config, groupOf (roster group per uid, as the legacy
// rating gets), coachScores { uid: 1–10 }, now }
export function pilotRatings(norm, lineup = reconstructLineup(norm), opts = {}) {
  const config = opts.config || PILOT_CONFIG;
  const groupOf = opts.groupOf || {};
  const { items, conceded, links, notes, ctx } = collectActs(norm, config);
  const spells = roleSpells(lineup, groupOf, config);
  const derived = opts.priorNorms?.length ? deriveBaselines(opts.priorNorms, { excludeGameId: norm.game?.id, groupOf, config }) : null;
  const baseFor = (role) => (derived?.table[role]) || baselinesFor(role, config);
  const baselineSource = derived?.games.length ? { kind: "fixed+prior", games: derived.games, roleMinutes: derived.roleMinutes } : { kind: "fixed", games: [] };
  const legacy = legacyPlayerRatings(norm.game, norm.events, groupOf, opts.now ?? Date.now());

  const uids = new Set([...Object.keys(lineup.minutesMs || {}), ...items.map((i) => i.uid).filter(Boolean)]);
  const out = {};
  for (const uid of uids) {
    const minutes = (lineup.minutesMs?.[uid] || 0) / MIN;
    const mine = items.filter((i) => i.uid === uid);
    const list = spells[uid] || [];
    const warnings = [];
    const w = (code, text) => warnings.push({ code, text });
    const leg = legacy[uid] ? { rating: legacy[uid].rating, eligible: legacy[uid].eligible, minutes: legacy[uid].minutes } : null;
    const base = { uid, formulaVersion: config.version, minutes, legacy: leg, baselineSource, coach: coachScore(opts.coachScores?.[uid]), teamImpact: teamImpact(norm, lineup, uid, config) };
    if (!lineup.endKnown) w("clock_unknown", "The clock never ran: minutes are uncertain.");
    if (!(minutes > 0)) {
      out[uid] = { ...base, score: null, display: null, band: null, reason: "0 minutes on the field", roles: [], categories: {}, effectiveWeights: {}, missingCategories: [], confidence: { value: 0, level: "none" }, warnings, eligible: false, diff: null, composite: composite(null, null, base.coach, config.composite) };
      if (mine.length) w("events_without_minutes", `${mine.length} events for a player with no on-field time`);
      continue;
    }
    // Split items by role spell; items outside every spell go to the main role.
    const rated = list.filter((s) => s.role);
    const byRole = {};
    for (const s of rated) { const r = (byRole[s.role] = byRole[s.role] || { role: s.role, ms: 0, fallback: false, notes: new Set(), items: [] }); r.ms += s.to - s.from; r.fallback = r.fallback || s.fallback; if (s.note) r.notes.add(s.note); }
    const main = Object.values(byRole).sort((a, b) => b.ms - a.ms)[0];
    let offField = 0;
    for (const it of mine) {
      const s = it.ms != null ? rated.find((sp) => inSpell(sp, it.ms)) : null;
      if (s) byRole[s.role].items.push(it);
      else if (main) { main.items.push(it); if (it.ms != null && !list.some((sp) => inSpell(sp, it.ms))) offField += 1; }
    }
    if (offField) w("off_field_events", `${offField} events while not on the field (credited to the main role)`);
    for (const r of Object.values(byRole)) if (r.role === "GK") for (const g of conceded) if (g.ms != null && rated.some((sp) => sp.role === "GK" && inSpell(sp, g.ms))) r.items.push({ cat: "conceded", ids: [g.id], uid });
    const withheldMs = list.filter((s) => !s.role).reduce((n, s) => n + (s.to - s.from), 0);

    const roles = Object.values(byRole).map((r) => {
      const t = tally(r.items);
      const rm = r.ms / MIN;
      const cats = scoreCategories(r.role, t, rm, ctx, baseFor(r.role), config);
      const c = combine(r.role, cats, config);
      return { role: r.role, minutes: rm, fallback: r.fallback, notes: [...r.notes], score: c.score, reason: c.reason || null, categories: cats, effectiveWeights: c.effectiveWeights, missingCategories: c.missing, supportedShare: c.supportedShare };
    });
    const scored = roles.filter((r) => r.score != null);
    const scoredMin = scored.reduce((n, r) => n + r.minutes, 0);
    const score = scoredMin > 0 ? scored.reduce((n, r) => n + r.score * r.minutes, 0) / scoredMin : null;
    let reason = null;
    if (!roles.length) reason = "no position data: rating withheld";
    else if (score == null) reason = roles.map((r) => r.reason).filter(Boolean).join("; ") || "unsupported";
    if (withheldMs > 0 && roles.length) w("role_unknown", `${Math.round(withheldMs / MIN)} min with no position data are not rated`);
    if (roles.some((r) => r.fallback)) w("fallback_role", roles.filter((r) => r.fallback).map((r) => r.notes.join(", ") || `${r.role} fallback`).join("; "));
    if (!ctx.extended) w("extended_not_tracked", "Tackles, interceptions, clearances, duels, crosses and big chances were not tracked in this game.");
    if (!ctx.possessionTracked) w("possession_not_tracked", "No pass / won / lost taps in this game.");
    if (minutes < config.warnMinutes) w("limited_minutes", `Only ${Math.round(minutes)} minutes: treat with caution.`);
    if (minutes < config.minMinutes) w("not_ranked", `Under ${config.minMinutes} minutes: not eligible for rankings.`);
    const unlinked = notes.unlinkedAssists.filter((id) => mine.some((i) => i.ids.includes(id)));
    if (unlinked.length) w("unlinked_assist", `${unlinked.length} assist(s) without a goal valued as key passes`);

    // Player-level categories: minutes-weighted over the rated roles.
    // When every role is withheld, categories are still shown (from all roles).
    const shown = scored.length ? scored : roles;
    const categories = {}; const effectiveWeights = {};
    const allCats = [...new Set(shown.flatMap((r) => Object.keys(r.categories)))];
    for (const c of allCats) {
      const sup = shown.filter((r) => r.categories[c]?.supported);
      const m = sup.reduce((n, r) => n + r.minutes, 0);
      const first = shown.find((r) => r.categories[c])?.categories[c];
      categories[c] = shown.length === 1 ? first : {
        label: first.label, supported: sup.length > 0, score: m ? sup.reduce((n, r) => n + r.categories[c].score * r.minutes, 0) / m : null,
        byRole: Object.fromEntries(shown.filter((r) => r.categories[c]).map((r) => [r.role, r.categories[c]])),
        eventIds: shown.flatMap((r) => r.categories[c]?.eventIds || []), notes: [...new Set(shown.flatMap((r) => r.categories[c]?.notes || []))],
        reason: sup.length ? undefined : first.reason,
      };
      effectiveWeights[c] = scoredMin ? scored.reduce((n, r) => n + (r.effectiveWeights[c] || 0) * r.minutes, 0) / scoredMin : 0;
    }
    const missingCategories = [...new Set(shown.flatMap((r) => r.missingCategories))];
    const supportedShare = scoredMin ? scored.reduce((n, r) => n + r.supportedShare * r.minutes, 0) / scoredMin / 100 : 0;
    const fallbackShare = scoredMin ? scored.filter((r) => r.fallback).reduce((n, r) => n + r.minutes, 0) / scoredMin : 0;
    const minutesFactor = minutes / (minutes + config.priorMinutes);
    const cv = score == null ? 0 : minutesFactor * supportedShare * (1 - 0.15 * fallbackShare) * (lineup.endKnown ? 1 : 0.5);
    const display = round1(score);
    out[uid] = {
      ...base, score, display, band: bandFor(display, config), bandCalibrated: config.bandsCalibrated, reason,
      roles: roles.map((r) => ({ role: r.role, minutes: r.minutes, fallback: r.fallback, notes: r.notes, score: r.score, reason: r.reason })),
      roleDetail: roles, categories, effectiveWeights, missingCategories,
      confidence: { value: cv, level: score == null ? "none" : cv >= 0.45 ? "high" : cv >= 0.3 ? "medium" : "low", factors: { minutes: minutesFactor, coverage: supportedShare, fallbackShare, clockKnown: lineup.endKnown } },
      warnings, eligible: score != null && lineup.endKnown && minutes >= config.minMinutes,
      links: links.filter((l) => l.uid === uid),
      diff: score != null && leg ? score - leg.rating : null,
      composite: composite(score, base.teamImpact.score, base.coach, config.composite),
    };
  }
  return out;
}
