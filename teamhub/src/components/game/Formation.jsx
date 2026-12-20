// Formation & positions: the pitch, the editor sheet and the summary card.
import { useState } from "react";
import { doc, updateDoc, addDoc, deleteDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "../../firebase";
import { toast } from "../../lib/toast";
import { FORMATIONS, formationSlots, assignStarters, slotTimeline, arrangementAt } from "../../lib/formations";
import { clockMs, minuteOf } from "../../lib/gameStats";
import { HALF_MIN, nowMs, shortName, Face, Sheet } from "./common";
// Roster position (GK / DEF / MID / FWD) of each player, from players.groups.
export const posOfFrom = (players) => {
  const m = {};
  for (const k of ["GK", "DEF", "MID", "FWD"]) for (const p of players?.groups?.[k] || []) m[p.id] = k;
  return (uid) => m[uid];
};

// A vertical pitch with spots placed by x/y (attacking up). renderSpot(slot)
// draws what sits on each spot.
export const FormationPitch = ({ slots = [], renderSpot, onPick, picked = null }) => (
  <div className="relative w-full rounded-2xl overflow-hidden" style={{ aspectRatio: "68 / 100", background: "repeating-linear-gradient(180deg, #1d5a31 0 10%, #1a522d 10% 20%)" }}>
    <svg viewBox="0 0 68 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
      {[["rect", { x: 2, y: 2, width: 64, height: 96 }], ["line", { x1: 2, y1: 50, x2: 66, y2: 50 }], ["circle", { cx: 34, cy: 50, r: 9 }], ["rect", { x: 14, y: 2, width: 40, height: 16 }], ["rect", { x: 14, y: 82, width: 40, height: 16 }]].map(([T, a], i) => <T key={i} {...a} fill="none" stroke="rgba(255,255,255,.6)" strokeWidth=".5" />)}
    </svg>
    {slots.map((sl) => (
      <button key={sl.id} type="button" disabled={!onPick} onClick={() => onPick?.(sl)}
        className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center text-center motion-safe:transition-transform ${picked === sl.id ? "scale-110" : ""}`}
        style={{ left: `${sl.x * 100}%`, top: `${sl.y * 100}%`, width: "26%" }}>
        {renderSpot(sl)}
      </button>
    ))}
  </div>
);

// Edit the starting positions: tap a spot, then another, to swap; or pick a
// different formation (everyone is re-placed by their roster position).
export function FormationSheet({ game, events = [], players, playerById, onClose }) {
  const posOf = posOfFrom(players);
  const starters = game.starters || [];
  const hasSlots = Array.isArray(game.slots) && game.slots.length > 0;
  const initial = hasSlots ? game.slots : assignStarters(formationSlots(game.formation || "4-3-3"), starters, posOf);
  const [formation, setFormation] = useState(game.formation || "4-3-3");
  const [slots, setSlots] = useState(initial);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  // Moments to fix: the start, then every minute subs happened (a mass line
  // change is one moment). At a sub moment the pitch shows who was on the
  // field right after those subs; swap them into the spots they really
  // played. Saved as a "shape" event at that minute; later subs build on it.
  const moments = hasSlots ? [...new Set(events.filter((e) => e.type === "sub").map((e) => e.ms || 0))].sort((x, y) => x - y) : [];
  const [moment, setMoment] = useState(0);
  // Fixes saved in this sheet apply straight away (before the server echoes
  // them back), so the next minute builds on them.
  const [local, setLocal] = useState({}); // ms → { id, assign }
  const evts = [
    ...events.filter((e) => !(e.type === "shape" && local[e.ms || 0])),
    ...Object.entries(local).map(([ms, v]) => ({ id: v.id || `local${ms}`, type: "shape", ms: Number(ms), assign: v.assign, ts: Number.MAX_SAFE_INTEGER })),
  ];
  const shapeAt = (ms) => (local[ms] ? { id: local[ms].id, ...local[ms] } : events.find((e) => e.type === "shape" && (e.ms || 0) === ms));
  const [assign, setAssign] = useState(null); // { slotId: uid } at a sub moment
  const openMoment = (ms, base = slots, extra = evts) => {
    setPicked(null);
    setMoment(ms);
    setAssign(ms ? arrangementAt(base, extra, ms) : null);
  };
  const shown = moment ? slots.map((sl) => ({ ...sl, uid: assign?.[sl.id] || "" })) : slots;
  const pick = (sl) => {
    if (!picked) { setPicked(sl.id); return; }
    if (picked === sl.id) { setPicked(null); return; }
    if (moment) {
      setAssign((cur) => ({ ...cur, [picked]: cur[sl.id] || "", [sl.id]: cur[picked] || "" }));
    } else {
      setSlots((cur) => { const a = cur.find((x) => x.id === picked); const b = cur.find((x) => x.id === sl.id); return cur.map((x) => (x.id === a.id ? { ...x, uid: b.uid } : x.id === b.id ? { ...x, uid: a.uid } : x)); });
    }
    setPicked(null);
  };
  const changeFormation = (f) => { setFormation(f); setSlots(assignStarters(formationSlots(f), starters, posOf)); setPicked(null); };
  const save = async () => {
    setBusy(true);
    try {
      let nextLocal = local;
      if (!moment) {
        await updateDoc(doc(db, "games", game.id), { formation, slots });
      } else {
        const clean = Object.fromEntries(Object.entries(assign || {}).filter(([, u]) => u));
        const existing = shapeAt(moment);
        let id = existing?.id && !String(existing.id).startsWith("local") ? existing.id : null;
        if (id) await updateDoc(doc(db, "gameEvents", id), { assign: clean });
        else id = (await addDoc(collection(db, "gameEvents"), { teamId: game.teamId, gameId: game.id, type: "shape", ms: moment, half: minuteOf(moment) > HALF_MIN ? 2 : 1, assign: clean, ts: nowMs(), createdAt: serverTimestamp(), fixedAfter: true })).id;
        nextLocal = { ...local, [moment]: { id, assign: clean } };
        setLocal(nextLocal);
      }
      toast(moment ? `Positions at ${minuteOf(moment)}′ saved.` : "Positions saved.", "success");
      // Move on to the next sub moment so the whole game can be fixed in order.
      const next = moments.find((m) => m > moment);
      if (next != null) {
        const extra = [
          ...events.filter((e) => !(e.type === "shape" && nextLocal[e.ms || 0])),
          ...Object.entries(nextLocal).map(([ms, v]) => ({ id: v.id, type: "shape", ms: Number(ms), assign: v.assign, ts: Number.MAX_SAFE_INTEGER })),
        ];
        openMoment(next, slots, extra);
      } else onClose();
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  const resetMoment = async () => {
    const existing = shapeAt(moment);
    if (!existing || !confirm(`Undo your position fixes at ${minuteOf(moment)}′?`)) return;
    try { await deleteDoc(doc(db, "gameEvents", existing.id)); toast("Back to the automatic positions.", "success"); onClose(); } catch (e) { toast("Couldn't reset — " + (e?.message || "")); }
  };
  return (
    <Sheet title="Formation & positions" onClose={onClose}>
      {moments.length > 0 && (
        <>
          <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Positions at</div>
          <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
            {[0, ...moments].map((m) => (
              <button key={m} onClick={() => openMoment(m)} className={`press flex-shrink-0 h-11 px-4 rounded-full text-[13px] font-bold border tabular-nums ${moment === m ? "bg-white text-ink-950 border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>
                {m === 0 ? "Start" : `${minuteOf(m)}′`}{m && shapeAt(m) ? " ✓" : ""}
              </button>
            ))}
          </div>
        </>
      )}
      {!moment && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
          {Object.keys(FORMATIONS).map((f) => (
            <button key={f} onClick={() => changeFormation(f)} className={`press flex-shrink-0 h-11 px-4 rounded-full text-[13px] font-bold border tabular-nums ${formation === f ? "bg-brand text-white border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>{f}</button>
          ))}
        </div>
      )}
      <p className="text-[13px] text-zinc-400 leading-snug mb-3">{picked ? "Now tap the spot to swap with." : moment ? `Who was on the field right after the ${minuteOf(moment)}′ subs. Tap a player, then another, to put them in the spots they really played.` : "Starting spots. Tap a player, then another, to swap. Then fix each sub minute above in order."}</p>
      <div className="max-w-[340px] mx-auto">
        <FormationPitch slots={shown} picked={picked} onPick={pick} renderSpot={(sl) => (
          <>
            <span className={`rounded-full ${picked === sl.id ? "ring-4 ring-yellow-300" : "ring-2 ring-white/70"}`}><Face p={playerById[sl.uid] || { initials: "–" }} size={30} /></span>
            <span className="mt-0.5 text-[10px] font-black text-white/85">{sl.label}</span>
            <span className="text-[11px] font-bold text-white leading-tight drop-shadow">{sl.uid ? shortName(playerById[sl.uid]?.name) : "Empty"}</span>
          </>
        )} />
      </div>
      <button onClick={save} disabled={busy} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-50">
        {busy ? "…" : moment ? `Save ${minuteOf(moment)}′${moments.find((m) => m > moment) != null ? " & next" : ""}` : moments.length ? "Save start & next" : "Save positions"}
      </button>
      {moment > 0 && shapeAt(moment) && <button onClick={resetMoment} className="w-full h-11 mt-1 text-[13px] font-semibold text-zinc-300">Undo fixes at {minuteOf(moment)}′</button>}
    </Sheet>
  );
}

// Read-only: the starting formation with each spot's starter and the subs
// who took that spot after them.
// FotMob-style rating badge on the lineup (same colors as RatingChip).
const ratingBg = (r) => (r >= 7.5 ? "#15803d" : r >= 6.5 ? "#65a30d" : r >= 5.5 ? "#ca8a04" : "#dc2626");
export function FormationCard({ game, events, playerById, onEdit, ratings = null }) {
  if (!Array.isArray(game.slots) || !game.slots.length) return null;
  const { bySlot } = slotTimeline(game.slots, events, clockMs(game.clock));
  return (
    <div className="bg-ink-850 rounded-2xl border border-line p-4 sheet-keep [#print-sheet_&]:bg-white [#print-sheet_&]:border-slate-200">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-display text-[20px] text-white [#print-sheet_&]:text-slate-900">Formation <span className="text-zinc-400 tabular-nums [#print-sheet_&]:text-slate-500">{game.formation || "Custom"}</span></h4>
        {onEdit && <button onClick={onEdit} className="press h-11 -my-2 px-4 rounded-full bg-ink-800 border border-line text-[13px] font-semibold text-zinc-200">Edit positions</button>}
      </div>
      <div className="max-w-[360px] mx-auto">
        <FormationPitch slots={game.slots} renderSpot={(sl) => {
          const spells = bySlot[sl.id] || [];
          const first = spells[0];
          return (
            <>
              <span className="text-[10px] font-black text-white/85">{sl.label}</span>
              {first && ratings?.[first.uid] && <span className="font-display text-[13px] text-white px-1.5 py-px rounded-md tabular-nums" style={{ backgroundColor: ratingBg(ratings[first.uid].rating) }}>{ratings[first.uid].rating.toFixed(1)}</span>}
              <span className="text-[11px] font-black text-white leading-tight drop-shadow">{first ? shortName(playerById[first.uid]?.name) || "?" : "—"}</span>
              {spells.slice(1).map((sp, i) => (
                <span key={i} className={`text-[10px] font-semibold leading-tight drop-shadow ${sp.moved ? "text-sky-200" : "text-yellow-200"}`}>{sp.moved ? "↔" : "↳"} {shortName(playerById[sp.uid]?.name) || "?"} {minuteOf(sp.from)}′</span>
              ))}
            </>
          );
        }} />
      </div>
      <p className="text-[12px] text-zinc-400 mt-2 [#print-sheet_&]:text-slate-500">↳ = came on in that spot · ↔ = moved into that spot. Passes are read as forward / back / sideways from these spots.</p>
    </div>
  );
}
