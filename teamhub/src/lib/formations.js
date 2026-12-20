// ─── Formations, positions and pass direction (pure) ───────────────────────
// A game can store the formation it started in:
//   game.formation = "4-3-3"
//   game.slots = [{ id, x, y, group, label, uid }]  // starting spots
// x/y are 0..1 of the pitch, attacking UP (y small = near their goal), the
// same coordinates as Game Day line-ups. A sub takes over the spot of the
// player they replace, so every pass can be read as forward / back /
// sideways from where the passer and receiver play.

// Formation → outfield rows (defense → attack); the goalkeeper is implied.
export const FORMATIONS = {
  "4-4-2": [4, 4, 2],
  "4-3-3": [4, 3, 3],
  "4-2-3-1": [4, 2, 3, 1],
  "3-5-2": [3, 5, 2],
  "3-4-3": [3, 4, 3],
  "5-3-2": [5, 3, 2],
  "4-5-1": [4, 5, 1],
};
// Hand-set shapes (x/y per outfield spot, defense → attack).
export const FORMATION_LAYOUTS = {
  "4-3-3": [
    [0.2, 0.745], [0.4, 0.745], [0.6, 0.745], [0.8, 0.745],
    [0.5, 0.45],
    [0.34, 0.32], [0.66, 0.32],
    [0.25, 0.155], [0.5, 0.155], [0.75, 0.155],
  ],
};

const side = (x, three = true) => (x < (three ? 0.34 : 0.5) ? "L" : x > (three ? 0.66 : 0.5) ? "R" : "C");
// Short position label from where a spot sits.
export function spotLabel(group, x, y, rowsInMid = 1, midRow = 0) {
  if (group === "GK") return "GK";
  const s = side(x);
  if (group === "DEF") return s === "C" ? "CB" : `${s}B`;
  if (group === "FWD") return s === "C" ? "ST" : `${s}W`;
  // Midfield: deep / attacking when there are two mid rows (4-2-3-1).
  if (rowsInMid > 1) return midRow === 0 ? "DM" : s === "C" ? "AM" : `${s}M`;
  return y >= 0.42 ? "DM" : s === "C" ? "CM" : `${s}M`;
}

// Group of a spot from its height on the pitch (for line-ups / old games
// that only have x/y).
export const groupFromY = (y) => (y >= 0.85 ? "GK" : y >= 0.62 ? "DEF" : y >= 0.27 ? "MID" : "FWD");
export const GROUP_RANK = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

// Position names per row, by how many play in it (left → right).
const ROW_LABELS = {
  DEF: { 3: ["LCB", "CB", "RCB"], 4: ["LB", "CB", "CB", "RB"], 5: ["LWB", "CB", "CB", "CB", "RWB"] },
  MID: { 1: ["CM"], 2: ["CM", "CM"], 3: ["CM", "CM", "CM"], 4: ["LM", "CM", "CM", "RM"], 5: ["LM", "CM", "DM", "CM", "RM"] },
  DM: { 1: ["DM"], 2: ["DM", "DM"], 3: ["DM", "DM", "DM"] },
  AM: { 1: ["AM"], 2: ["AM", "AM"], 3: ["LM", "AM", "RM"] },
  FWD: { 1: ["ST"], 2: ["ST", "ST"], 3: ["LW", "ST", "RW"] },
};
const rowLabel = (kind, count, c) => ROW_LABELS[kind]?.[count]?.[c] || (kind === "DEF" ? "CB" : kind === "FWD" ? "ST" : "CM");

// Empty starting spots for a formation.
export function formationSlots(formation = "4-3-3") {
  const rows = FORMATIONS[formation] || FORMATIONS["4-3-3"];
  const out = [{ id: "gk", x: 0.5, y: 0.92, group: "GK", label: "GK", uid: "" }];
  const layout = FORMATION_LAYOUTS[formation];
  const n = rows.length;
  let k = 0;
  rows.forEach((count, ri) => {
    const group = ri === 0 ? "DEF" : ri === n - 1 ? "FWD" : "MID";
    // Two midfield rows (4-2-3-1): the deeper one is DM, the higher AM.
    const kind = group !== "MID" ? group : n > 3 ? (ri === 1 ? "DM" : "AM") : "MID";
    for (let c = 0; c < count; c++) {
      const [x, y] = layout ? layout[k] : [(c + 1) / (count + 1), n === 1 ? 0.45 : 0.76 - (ri * (0.76 - 0.17)) / (n - 1)];
      // The hand-set 4-3-3 has one holding midfielder behind two.
      const label = layout && formation === "4-3-3" && group === "MID" ? (c === 0 ? "DM" : "CM") : rowLabel(kind, count, c);
      out.push({ id: `s${k}`, x, y, group, label, uid: "" });
      k += 1;
    }
  });
  return out;
}

// Spots from a Game Day line-up (its own x/y, which the coach may have
// dragged). Labels come from the line-up's formation when the spot order
// matches it (line-ups are built GK first, then row by row); otherwise from
// where the spot sits.
export function slotsFromLineup(lineupSlots = [], formation = "") {
  const base = FORMATIONS[formation] ? formationSlots(formation) : null;
  const useBase = base && base.length === lineupSlots.length;
  return lineupSlots.map((s, i) => {
    const x = s.x ?? 0.5; const y = s.y ?? 0.5;
    const group = useBase ? base[i].group : s.label === "GK" ? "GK" : groupFromY(y);
    const label = useBase ? base[i].label : s.label === "GK" ? "GK" : spotLabel(group, x, y);
    return { id: s.id || `l${i}`, x, y, group, label, uid: s.uid || "" };
  });
}

// Put starters into spots by their roster position (GK → GK, DEF → back
// line, …), keeping anyone already placed; leftovers fill the remaining
// spots. posOf(uid) → "GK" | "DEF" | "MID" | "FWD" | undefined.
export function assignStarters(slots, starters = [], posOf = () => undefined) {
  const out = slots.map((s) => ({ ...s, uid: starters.includes(s.uid) ? s.uid : "" }));
  const placed = new Set(out.map((s) => s.uid).filter(Boolean));
  const left = starters.filter((u) => u && !placed.has(u));
  // Same group first.
  for (const u of [...left]) {
    const g = posOf(u);
    const spot = g && out.find((s) => !s.uid && s.group === g);
    if (spot) { spot.uid = u; left.splice(left.indexOf(u), 1); }
  }
  for (const u of left) { const spot = out.find((s) => !s.uid); if (spot) spot.uid = u; }
  return out;
}

// Replay subs: who held each spot when. Returns
//   { bySlot: { slotId: [{ uid, from, to, moved? }] }, slotAt(uid, ms) → slot | null }
// A sub takes the spot of the player going off; "just add a player" (no one
// off) takes the first empty spot. A sub with `slotId` plays in THAT spot
// instead: whoever was there moves into the spot of the player going off
// (so the shape stays full), shown as a move.
export function slotTimeline(slots = [], events = [], endMs = Infinity) {
  const bySlot = Object.fromEntries(slots.map((s) => [s.id, s.uid ? [{ uid: s.uid, from: 0, to: endMs }] : []]));
  const current = Object.fromEntries(slots.map((s) => [s.id, s.uid || ""]));
  const put = (sid, uid, ms, moved = false) => {
    const spell = bySlot[sid][bySlot[sid].length - 1];
    // A spell that would last no time at all (set and corrected at the same
    // minute) is dropped rather than shown.
    if (spell && spell.uid === current[sid] && spell.from === ms && ms > 0) bySlot[sid].pop();
    else if (spell && spell.uid === current[sid] && spell.to >= ms) spell.to = ms;
    current[sid] = uid;
    if (uid) bySlot[sid].push({ uid, from: ms, to: endMs, ...(moved ? { moved: true } : {}) });
  };
  // Subs and position changes ("move": e.uid moves to e.slotId mid-game; the
  // player there swaps into their old spot), in clock order.
  // "shape" = the whole on-field arrangement set by the coach at a moment
  // ({ assign: { slotId: uid } }), applied after the subs at that moment.
  const rank = (e) => (e.type === "shape" ? 1 : 0);
  const subs = events.filter((e) => (e.type === "sub" && e.inUid) || (e.type === "move" && e.uid && e.slotId) || (e.type === "shape" && e.assign))
    .sort((a, b) => (a.ms || 0) - (b.ms || 0) || rank(a) - rank(b) || (a.ts || 0) - (b.ts || 0));
  for (const e of subs) {
    const ms = e.ms || 0;
    if (e.type === "shape") {
      const cameOn = new Set(events.filter((x) => x.type === "sub" && (x.ms || 0) === ms).map((x) => x.inUid));
      const valid = Object.entries(e.assign).filter(([sid]) => sid in current);
      for (const [sid, uid] of valid) {
        if (current[sid] === uid) continue;
        // Clear the player's other spot first so nobody is in two places.
        const elsewhere = Object.keys(current).find((k) => k !== sid && current[k] === uid);
        if (elsewhere && !valid.some(([k]) => k === elsewhere)) put(elsewhere, "", ms);
        put(sid, uid, ms, !cameOn.has(uid));
      }
      continue;
    }
    if (e.type === "move") {
      const from = Object.keys(current).find((k) => current[k] === e.uid);
      if (!from || !(e.slotId in current) || from === e.slotId) continue;
      const other = current[e.slotId];
      put(from, other, ms, true);
      put(e.slotId, e.uid, ms, true);
      continue;
    }
    let sid = Object.keys(current).find((k) => current[k] && current[k] === e.outUid);
    if (!sid) sid = Object.keys(current).find((k) => !current[k]);
    if (!sid) continue;
    const target = e.slotId && e.slotId in current && e.slotId !== sid ? e.slotId : null;
    if (target) {
      const shifted = current[target];
      put(sid, shifted, ms, true); // the player in the chosen spot moves over
      put(target, e.inUid, ms);
    } else {
      put(sid, e.inUid, ms);
    }
  }
  const byId = Object.fromEntries(slots.map((s) => [s.id, s]));
  const slotAt = (uid, ms) => {
    let hit = null;
    for (const [sid, spells] of Object.entries(bySlot)) {
      // Latest spell wins at the exact moment of a change.
      for (const sp of spells) if (sp.uid === uid && ms >= sp.from && ms <= sp.to && (!hit || sp.from >= hit.from)) hit = { from: sp.from, slot: byId[sid] };
    }
    return hit ? hit.slot : null;
  };
  return { bySlot, slotAt, current };
}

// Who is in each spot right after everything up to `ms` (subs, moves and
// corrections at that minute included), optionally ignoring one event.
export function arrangementAt(slots = [], events = [], ms = 0, ignoreId = null) {
  const { current } = slotTimeline(slots, events.filter((e) => e.id !== ignoreId && (e.ms || 0) <= ms));
  return { ...current };
}

// ESTIMATED forward / back / sideways (shown as "estimated forward /
// lateral / backward") from the passer's formation spot to the receiver's
// spot: by height on the pitch (attacking up), with a dead zone so a pass
// across the same line is "sideways". It is where the players are listed in
// the formation, not where the ball actually went.
export function passDirection(from, to, dead = 0.08) {
  if (!from || !to) return null;
  const dy = from.y - to.y; // + = towards their goal
  return dy > dead ? "forward" : dy < -dead ? "back" : "sideways";
}

// Pass tactics for one game (all ESTIMATED from formation spots): direction
// counts, back passes by line, positional line-skipping passes (from one
// line to one two lines up the formation, e.g. DEF → FWD — not proof the
// pass broke an opponent line), runs of forward passes in a row, and
// per-player forward / back. `lineBreaking` is the old key, kept for older
// screens; `lineSkipping` is the same number.
export function passTactics(game, events = []) {
  if (!Array.isArray(game?.slots) || !game.slots.length) return null;
  const { slotAt } = slotTimeline(game.slots, events);
  const ev = [...events].sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
  const out = { forward: 0, back: 0, sideways: 0, total: 0, lineBreaking: 0, backByLine: {}, forwardRuns2: 0, longestForwardRun: 0, perPlayer: {}, links: {} };
  let run = 0; let counted = false;
  const endRun = () => { run = 0; counted = false; };
  for (const e of ev) {
    if (e.type === "pass" && e.uid && e.toUid) {
      const a = slotAt(e.uid, e.ms || 0); const b = slotAt(e.toUid, e.ms || 0);
      const dir = passDirection(a, b);
      if (!dir) { endRun(); continue; }
      out[dir] += 1; out.total += 1;
      const p = (out.perPlayer[e.uid] = out.perPlayer[e.uid] || { forward: 0, back: 0, sideways: 0 });
      p[dir] += 1;
      const key = `${a.group}→${b.group}`;
      out.links[key] = (out.links[key] || 0) + 1;
      if (dir === "back" && a.group !== b.group) out.backByLine[key] = (out.backByLine[key] || 0) + 1;
      if (dir === "forward" && GROUP_RANK[b.group] - GROUP_RANK[a.group] >= 2) out.lineBreaking += 1;
      if (dir === "forward") {
        run += 1;
        out.longestForwardRun = Math.max(out.longestForwardRun, run);
        if (run >= 2 && !counted) { out.forwardRuns2 += 1; counted = true; }
      } else endRun();
    } else if (["lost", "won", "goal", "shot_on", "shot_off", "opp_shot", "opp_goal", "sub"].includes(e.type)) {
      endRun();
    }
  }
  const pct = (n) => (out.total ? Math.round((n / out.total) * 100) : null);
  out.forwardPct = pct(out.forward); out.backPct = pct(out.back); out.sidewaysPct = pct(out.sideways);
  out.lineSkipping = out.lineBreaking;
  out.estimated = true;
  return out;
}
