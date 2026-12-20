// ─── Intelligence: position-rating pilot configuration ─────────────────────
// Versioned, data-only config for the pilot rating (playerRatings.js). It
// runs BESIDE the legacy rating in gameAnalytics.js and never replaces it.
// Change anything here → bump `version`, so every stored or shown pilot
// score names the exact weights and baselines it came from.
//
// Every number below is a PROVISIONAL starting point from the head coach's
// brief (weights) or set by hand (baselines, spreads, curve). None of it is
// calibrated: with ~10 games a season the baselines must be re-checked after
// the games 11–13 validation, against independent staff ratings.

export const CATEGORIES = ["finishing", "creativity", "distribution", "ballSecurity", "defending", "duels", "discipline"];
export const CATEGORY_LABEL = {
  finishing: "Finishing", creativity: "Creativity", distribution: "Distribution", ballSecurity: "Ball security",
  defending: "Defending", duels: "Duels", discipline: "Discipline",
  shotStopping: "Shot stopping",
};
export const GK_CATEGORIES = ["shotStopping", "distribution", "ballSecurity", "discipline"];
export const OUTFIELD_ROLES = ["CB", "FB", "CDM", "CM", "CAM", "W", "ST"];
export const ROLE_LABEL = {
  GK: "Goalkeeper", CB: "Centre-back", FB: "FB / wingback fallback", CDM: "Defensive midfield", CM: "Central midfield",
  CAM: "Attacking midfield", W: "Winger / wide midfield", ST: "Striker", DEF: "Defender (generic: CB + FB average)",
};

// Brief §7 "Proposed outfield weights (%)". Columns must each total 100.
const W = (finishing, creativity, distribution, ballSecurity, defending, duels, discipline) =>
  ({ finishing, creativity, distribution, ballSecurity, defending, duels, discipline });

// Hand-set role baselines, per 80 minutes (ballSecurity: losses per touch).
// [mean, spread]: a player at `mean` scores the centre (6.0); one `spread`
// above or below moves the score along the curve. Fixed and documented on
// purpose: a baseline estimated from ~10 games is unstable, and one that
// includes the match being rated is circular.
const B = (finishing, creativity, distribution, ballSecurity, defending, duels, discipline) =>
  ({ finishing, creativity, distribution, ballSecurity, defending, duels, discipline });

export const PILOT_CONFIG = Object.freeze({
  version: "pilot-1",
  status: "experimental — not validated, coach-only",
  standardMinutes: 80,
  minMinutes: 20,          // below: shown with a warning, never ranked
  warnMinutes: 30,         // below: "limited minutes" warning
  priorMinutes: 60,        // shrinkage: role baseline is worth K minutes of play
  priorTouches: 15,        // ball security: baseline loss rate worth K touches
  priorPassAttempts: 10,   // true completion (classified losses only)
  priorShotsOnTarget: 5,   // keeper save %
  baselinePriorMinutes: 400, // data-derived baselines: fixed baseline worth K role-minutes
  linkWindowMs: 5000,      // one act: same player, tags within 5 s of exact clock (never by minute)
  minSupportedWeight: 50,  // withhold the score when supported categories carry < 50% of the role's weight
  // Category score = 10 / (1 + e^−(slope·z + ln(centre/(10−centre)))): smooth,
  // bounded 0–10, centre at z = 0, diminishing returns both ways (no caps).
  curve: { centre: 6.0, slope: 0.6 },
  // Duels: only "won" is tracked (no duel lost) → volume credit only, z in [0, maxZ].
  duelsMaxZ: 1.5,
  weights: {
    CB: W(5, 5, 20, 15, 30, 20, 5),
    FB: W(5, 15, 20, 15, 25, 15, 5),
    CDM: W(5, 10, 25, 20, 25, 10, 5),
    CM: W(10, 20, 25, 15, 15, 10, 5),
    CAM: W(20, 30, 15, 15, 5, 10, 5),
    W: W(25, 25, 10, 15, 5, 15, 5),
    ST: W(40, 15, 5, 15, 5, 15, 5),
  },
  // Value per act within a category (after de-duplication).
  values: {
    finishing: { goal: 1.0, shot_on: 0.2, shot_off: 0, shot_blocked: 0, big_chance_missed: -0.3 },
    creativity: { assist: 1.0, big_chance: 0.5, key_pass: 0.3, cross: 0.05 },
    distribution: { pass: 1 },
    defending: { recovery: 1.0, clearance: 0.5 },
    duels: { duel_won: 1, aerial_won: 1, foul_won: 0.5 },
    discipline: { foul: 1, yellow: 3, red: 8 },  // penalty points (lower is better)
  },
  baselines: {
    CB: B([0.05, 0.25], [0.1, 0.3], [12, 6], [0.15, 0.08], [6, 3], [3, 2], [1.5, 1.5]),
    FB: B([0.1, 0.25], [0.3, 0.35], [12, 6], [0.18, 0.08], [5, 3], [2, 2], [1.0, 1.5]),
    CDM: B([0.1, 0.25], [0.25, 0.35], [16, 7], [0.18, 0.08], [6, 3], [2.5, 2], [1.5, 1.5]),
    CM: B([0.25, 0.3], [0.45, 0.4], [15, 7], [0.2, 0.08], [4, 2.5], [2, 2], [1.0, 1.5]),
    CAM: B([0.45, 0.4], [0.8, 0.5], [12, 6], [0.25, 0.1], [2.5, 2], [1.5, 2], [1.0, 1.5]),
    W: B([0.5, 0.4], [0.7, 0.5], [9, 5], [0.28, 0.1], [2.5, 2], [2, 2], [1.0, 1.5]),
    ST: B([0.7, 0.5], [0.5, 0.4], [6, 4], [0.3, 0.1], [1.5, 1.5], [2.5, 2], [1.0, 1.5]),
  },
  // Dedicated keeper model (no difficulty / shot quality invented).
  gk: {
    weights: { shotStopping: 60, distribution: 20, ballSecurity: 10, discipline: 10 },
    baselines: { shotStopping: [0.65, 0.15], distribution: [6, 4], ballSecurity: [0.2, 0.1], discipline: [0.5, 1.5] },
  },
  // Group fallback when only a roster group is known (no formation spot).
  groupFallback: { GK: "GK", DEF: "DEF", MID: "CM", FWD: "ST" },
  // Brief's display bands — NOT CALIBRATED (see bandsCalibrated).
  bands: [
    { min: 9.5, label: "Exceptional" }, { min: 9.0, label: "Outstanding" }, { min: 8.0, label: "Excellent" },
    { min: 7.5, label: "Very good" }, { min: 7.0, label: "Good" }, { min: 6.5, label: "Average" },
    { min: 6.0, label: "Below average" }, { min: 5.0, label: "Poor" }, { min: -Infinity, label: "Very poor" },
  ],
  bandsCalibrated: false,
  // Optional composite (brief: 60/15/25). Only when all three exist on a 0–10 scale.
  composite: { statistical: 60, teamImpact: 15, coach: 25 },
});

// "DEF generic": a defender with no spot → average of the CB and FB columns.
const avg = (a, b) => (a + b) / 2;
export function weightsFor(role, config = PILOT_CONFIG) {
  if (role === "GK") return config.gk.weights;
  if (role === "DEF") return Object.fromEntries(CATEGORIES.map((c) => [c, avg(config.weights.CB[c], config.weights.FB[c])]));
  return config.weights[role] || null;
}
export function baselinesFor(role, config = PILOT_CONFIG) {
  if (role === "GK") return config.gk.baselines;
  if (role === "DEF") return Object.fromEntries(CATEGORIES.map((c) => [c, [avg(config.baselines.CB[c][0], config.baselines.FB[c][0]), avg(config.baselines.CB[c][1], config.baselines.FB[c][1])]]));
  return config.baselines[role] || null;
}

// Errors (strings); [] = valid. Every role column totals 100 (keeper too),
// only known categories, no negative weights, a baseline per category.
export function validateWeights(config = PILOT_CONFIG) {
  const errors = [];
  const check = (name, w, cats) => {
    if (!w || typeof w !== "object") { errors.push(`${name}: missing weights`); return; }
    let sum = 0;
    for (const [k, v] of Object.entries(w)) {
      if (!cats.includes(k)) errors.push(`${name}: unknown category "${k}"`);
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) errors.push(`${name}: weight for ${k} must be a number ≥ 0`);
      else sum += v;
    }
    if (Math.abs(sum - 100) > 1e-9) errors.push(`${name}: weights total ${sum}, not 100`);
  };
  if (!config?.version) errors.push("config: missing version");
  for (const role of Object.keys(config?.weights || {})) {
    if (!OUTFIELD_ROLES.includes(role)) errors.push(`${role}: unknown role`);
    check(role, config.weights[role], CATEGORIES);
    for (const c of CATEGORIES) if (!Array.isArray(config.baselines?.[role]?.[c])) errors.push(`${role}: no baseline for ${c}`);
  }
  for (const role of OUTFIELD_ROLES) if (!config?.weights?.[role]) errors.push(`${role}: missing role`);
  check("GK", config?.gk?.weights, GK_CATEGORIES);
  return errors;
}

// ── Role mapping ───────────────────────────────────────────────────────────
// formations.js labels: GK, CB/LCB/RCB, LB/RB, LWB/RWB, DM, CM, LM/RM, AM,
// ST, LW/RW. Wide midfielders (LM/RM) are rated as wingers (W): there is no
// separate wide-midfield column yet. Wingbacks use FB (labelled fallback).
const LABEL_ROLE = {
  GK: "GK", CB: "CB", LCB: "CB", RCB: "CB",
  LB: "FB", RB: "FB", LWB: "FB", RWB: "FB", WB: "FB",
  DM: "CDM", CDM: "CDM", CM: "CM", LCM: "CM", RCM: "CM",
  LM: "W", RM: "W", AM: "CAM", CAM: "CAM", LW: "W", RW: "W",
  ST: "ST", CF: "ST", LS: "ST", RS: "ST",
};
const NOTES = { LWB: "wingback rated as FB (fallback)", RWB: "wingback rated as FB (fallback)", WB: "wingback rated as FB (fallback)", LM: "wide midfielder rated as winger", RM: "wide midfielder rated as winger" };

// → { role, fallback, source: "label"|"group"|null, note }. role null = withheld.
export function roleFor(label, group, config = PILOT_CONFIG) {
  const key = String(label || "").trim().toUpperCase();
  if (LABEL_ROLE[key]) {
    const fb = Boolean(NOTES[key]?.includes("fallback"));
    return { role: LABEL_ROLE[key], fallback: fb, source: "label", note: NOTES[key] || null };
  }
  const g = String(group || "").trim().toUpperCase();
  const role = config.groupFallback[g];
  if (role) return { role, fallback: role !== "GK", source: "group", note: role === "GK" ? null : `no position label: ${g} rated as ${role === "DEF" ? "generic defender (CB/FB average)" : role}` };
  return { role: null, fallback: true, source: null, note: "no position data: rating withheld" };
}

export function bandFor(display, config = PILOT_CONFIG) {
  if (display == null) return null;
  return config.bands.find((b) => display >= b.min)?.label || null;
}
