// ─── Intelligence: who was on the field, when ──────────────────────────────
// Rebuilds on-field spells from starters, subs (incl. re-entry and several at
// once), red cards and position changes, in exact clock ms. Impossible steps
// (subbing off someone who isn't on, a 12th player, replacing a sent-off
// player) are skipped for the reconstruction and reported, never deleted.
import { slotTimeline } from "../formations";

const NONE = new Set([null, undefined, "", "__none__"]);
export const MAX_ON_FIELD = 11;

export function reconstructLineup(norm) {
  const { game, events, meta } = norm;
  const endMs = Math.max(0, meta.endMs || 0);
  const issues = [];
  const flag = (code, e, detail = {}) => issues.push({ code, eventIds: e?.id ? [e.id] : [], ms: e?.ms ?? null, ...detail });

  const starters = [];
  for (const u of game?.starters || []) {
    if (NONE.has(u)) continue;
    if (starters.includes(u)) { issues.push({ code: "duplicate_starter", eventIds: [], uid: u }); continue; }
    starters.push(u);
  }
  if (starters.length > MAX_ON_FIELD) issues.push({ code: "too_many_starters", eventIds: [], count: starters.length });

  const open = new Map(starters.map((u) => [u, 0]));   // uid → since (ms)
  const spells = {};                                    // uid → [{ from, to }]
  const sentOff = new Set();
  const close = (u, ms) => {
    const since = open.get(u);
    (spells[u] = spells[u] || []).push({ from: since, to: Math.max(since, ms) });
    open.delete(u);
  };
  const changes = events.filter((e) => e.type === "sub" || (e.type === "red" && e.uid));
  for (const e of changes) {
    const ms = Math.min(Math.max(0, e.ms ?? 0), endMs || Infinity);
    if (e.ms != null && e.ms < 0) flag("negative_clock", e);
    if (e.type === "red") {
      if (open.has(e.uid)) close(e.uid, ms);
      sentOff.add(e.uid);
      continue;
    }
    const out = NONE.has(e.outUid) ? null : e.outUid;
    const inn = NONE.has(e.inUid) ? null : e.inUid;
    if (out && !open.has(out)) { flag(sentOff.has(out) ? "sub_for_sent_off" : "sub_out_not_on_field", e, { uid: out }); continue; }
    if (inn && open.has(inn)) { flag("sub_in_already_on", e, { uid: inn }); continue; }
    if (inn && sentOff.has(inn)) { flag("sent_off_reentry", e, { uid: inn }); continue; }
    if (!out && inn && open.size >= MAX_ON_FIELD) { flag("more_than_11", e, { uid: inn }); continue; }
    if (out) close(out, ms);
    if (inn) open.set(inn, ms);
  }
  for (const u of [...open.keys()]) close(u, endMs);

  const minutesMs = {};
  for (const [u, list] of Object.entries(spells)) minutesMs[u] = list.reduce((n, s) => n + (s.to - s.from), 0);
  // Total player time can't exceed 11 × game length.
  const totalMs = Object.values(minutesMs).reduce((a, b) => a + b, 0);
  if (endMs > 0 && totalMs > MAX_ON_FIELD * endMs + 1000) issues.push({ code: "player_time_exceeds_11", eventIds: [], totalMs, endMs });

  // Position spells from the formation slots, cut to on-field time.
  const positions = {};
  const slots = Array.isArray(game?.slots) ? game.slots : [];
  if (slots.length) {
    const { bySlot } = slotTimeline(slots, events, endMs);
    const slotInfo = Object.fromEntries(slots.map((s) => [s.id, s]));
    for (const [sid, list] of Object.entries(bySlot || {})) {
      for (const sp of list) {
        for (const on of spells[sp.uid] || []) {
          const from = Math.max(on.from, sp.from); const to = Math.min(on.to, sp.to);
          if (to > from) (positions[sp.uid] = positions[sp.uid] || []).push({ from, to, slotId: sid, label: slotInfo[sid]?.label || "", group: slotInfo[sid]?.group || "" });
        }
      }
    }
  }

  const onAt = (uid, ms) => (spells[uid] || []).some((s) => (s.from === 0 ? ms >= s.from : ms > s.from) && ms <= s.to);
  return { starters, spells, minutesMs, positions, sentOff: [...sentOff], issues, onAt, endMs, endKnown: meta.endKnown };
}

// Minutes for display (rounded at the very end).
export const toMinutes = (ms) => (ms == null ? null : Math.round(ms / 60000));
