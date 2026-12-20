// Lift logging: a player writes down the sets they actually did for a
// workout (users/{uid}/liftLogs), sees their history and their personal
// records, and can move a new best into "My maxes" with one tap.
import { useMemo, useState } from "react";
import { addDoc, collection, deleteDoc, doc, limit, orderBy, serverTimestamp, setDoc } from "firebase/firestore";
import { ChevronRight, Plus, Trash2, Trophy, X } from "lucide-react";
import { auth, db } from "../firebase";
import { isLoading, useCollection } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { teamDateKey } from "../lib/dates";
import { bestE1RM, detectPRs, seedLogSets } from "../lib/lifting";
import { useMaxes } from "./home";
import { SkelLine, SkelList } from "../components/Skeleton";

const Shell = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[70] bg-black/70 animate-fade-in flex items-end sm:items-center justify-center" onClick={onClose} role="dialog" aria-label={title}>
    <div className="w-full max-w-md bg-ink-900 border border-line rounded-t-3xl sm:rounded-3xl animate-sheet-up p-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-ink-600 sm:hidden" aria-hidden="true" />
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="font-display text-[22px] text-white truncate">{title}</h3>
        <button onClick={onClose} aria-label="Close" className="press w-11 h-11 -mr-1 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center flex-shrink-0"><X className="w-4 h-4" /></button>
      </div>
      {children}
    </div>
  </div>
);

// Only sets with reps count; weight may be blank (bodyweight / bands).
export const cleanEntries = (rows) => rows
  .map((r) => ({ exerciseId: r.exerciseId || "", name: r.name || "Exercise", sets: (r.sets || []).map((s) => ({ weight: Math.max(0, Number(s.weight) || 0), reps: Math.max(0, Math.round(Number(s.reps) || 0)) })).filter((s) => s.reps > 0) }))
  .filter((r) => r.sets.length);

// Best lift per exercise across logs: [{ key, name, e1rm, weight, reps, date }].
export function personalRecords(logs = []) {
  const best = {};
  for (const l of logs) {
    for (const en of l.entries || []) {
      const { e1rm, set } = bestE1RM(en.sets || []);
      if (!e1rm) continue;
      const key = en.exerciseId || en.name;
      if (!best[key] || e1rm > best[key].e1rm) best[key] = { key, name: en.name, e1rm, weight: set.weight, reps: set.reps, date: l.date || "" };
    }
  }
  return Object.values(best).sort((a, b) => a.name.localeCompare(b.name));
}

export function LogWorkoutSheet({ workout, onClose }) {
  const uid = auth.currentUser?.uid;
  const { maxes } = useMaxes();
  const [rows, setRows] = useState(() => (workout.exercises || []).map((ex) => ({ exerciseId: ex.exerciseId || "", name: ex.name, sets: seedLogSets(ex, maxes).map((s) => ({ weight: s.weight, reps: s.reps })) })));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // PRs after saving
  const setSet = (i, j, field, value) => setRows(rows.map((r, a) => (a !== i ? r : { ...r, sets: r.sets.map((s, b) => (b !== j ? s : { ...s, [field]: value })) })));
  const addSet = (i) => setRows(rows.map((r, a) => (a !== i ? r : { ...r, sets: [...r.sets, { ...(r.sets[r.sets.length - 1] || { weight: "", reps: "" }) }] })));
  const delSet = (i, j) => setRows(rows.map((r, a) => (a !== i ? r : { ...r, sets: r.sets.filter((_, b) => b !== j) })));
  const save = async () => {
    const entries = cleanEntries(rows);
    if (!entries.length) { toast("Enter the reps you did for at least one set."); return; }
    if (!uid) { toast("You're signed out. Sign in again to save."); return; }
    setBusy(true);
    try {
      await addDoc(collection(db, "users", uid, "liftLogs"), { date: teamDateKey(), workoutId: workout.id || "", workoutName: workout.name || "Workout", entries, createdAt: serverTimestamp() });
      setDone(detectPRs(entries.filter((e) => e.exerciseId && e.sets.some((s) => s.weight > 0)), maxes));
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  const updateMaxes = async () => {
    try {
      await Promise.all(done.map((p) => setDoc(doc(db, "users", uid, "maxes", p.exerciseId), { value: p.e1rm, unit: p.unit || "lb", name: p.name, updatedAt: new Date().toISOString() })));
      toast("Maxes updated.", "success"); onClose();
    } catch (e) { toast("Couldn't update — " + (e?.message || "")); }
  };
  if (done) {
    return (
      <Shell title="Workout logged" onClose={onClose}>
        {done.length ? (
          <>
            <p className="text-sm font-semibold text-white mb-2 flex items-center gap-1.5"><Trophy className="w-4 h-4 text-amber-300" /> New personal record{done.length === 1 ? "" : "s"}</p>
            <ul className="space-y-2 mb-4">{done.map((p) => (
              <li key={p.exerciseId} className="rounded-2xl bg-ink-850 border border-line border-l-2 border-l-brand-bright px-3 py-2.5 animate-rise-in">
                <div className="text-sm font-semibold text-white">{p.name}</div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="font-display text-[32px] text-white tabular-nums">{p.weight} × {p.reps}</span>
                  <span className="text-[13px] text-zinc-400">about a {p.e1rm} {p.unit} max</span>
                </div>
              </li>
            ))}</ul>
            <button onClick={updateMaxes} className="press w-full h-12 rounded-xl text-white text-[15px] font-semibold bg-brand hover:bg-brand-deep">Update my maxes</button>
            <button onClick={onClose} className="press w-full h-11 mt-2 rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Not now</button>
            <p className="text-[13px] text-zinc-400 mt-3 leading-snug">The estimated max comes from your heaviest set. Only update it if the set was clean — ask your coach if unsure.</p>
          </>
        ) : (
          <>
            <p className="text-[15px] text-zinc-200 mb-4">Saved to your lift log.</p>
            <button onClick={onClose} className="press w-full h-12 rounded-xl text-white text-[15px] font-semibold bg-brand hover:bg-brand-deep">Done</button>
          </>
        )}
      </Shell>
    );
  }
  return (
    <Shell title={`Log: ${workout.name || "Workout"}`} onClose={onClose}>
      <p className="text-[13px] text-zinc-400 mb-3 leading-snug">Write what you actually did. Leave weight blank for bodyweight or bands.</p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-2xl bg-ink-850 border border-line p-3">
            <div className="font-semibold text-[15px] text-white mb-2">{r.name}</div>
            <div className="space-y-1.5">
              {r.sets.map((s, j) => (
                <div key={j} className="flex items-center gap-2">
                  <span className="w-11 text-[13px] font-semibold text-zinc-400 tabular-nums">Set {j + 1}</span>
                  <input inputMode="decimal" value={s.weight} onChange={(e) => setSet(i, j, "weight", e.target.value)} placeholder="lb" aria-label={`${r.name} set ${j + 1} weight`} className="w-20 h-11 tabular-nums bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2 text-sm text-center" />
                  <span className="text-zinc-400">×</span>
                  <input inputMode="numeric" value={s.reps} onChange={(e) => setSet(i, j, "reps", e.target.value)} placeholder="reps" aria-label={`${r.name} set ${j + 1} reps`} className="w-16 h-11 tabular-nums bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2 text-sm text-center" />
                  <button onClick={() => delSet(i, j)} aria-label={`Remove set ${j + 1}`} className="press ml-auto w-11 h-11 rounded-full text-zinc-400 hover:text-red-400 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <button onClick={() => addSet(i)} className="press mt-1 min-h-[44px] text-sm font-semibold flex items-center gap-1 text-brand-text"><Plus className="w-3.5 h-3.5" /> Add a set</button>
          </div>
        ))}
      </div>
      <button onClick={save} disabled={busy} className="press w-full h-12 mt-4 rounded-xl text-white text-[15px] font-semibold disabled:opacity-60 bg-brand hover:bg-brand-deep">{busy ? "Saving…" : "Save to my log"}</button>
    </Shell>
  );
}

// Coach: pick a player, then see their lift log and records (read only).
export function TeamLiftLogsSheet({ players = [], onClose }) {
  const [who, setWho] = useState(null);
  if (who) return <LiftHistorySheet uid={who.id} name={who.name || "Player"} onClose={() => setWho(null)} />;
  const list = [...players].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  return (
    <Shell title="Players' lift logs" onClose={onClose}>
      {list.length === 0 ? <p className="text-sm text-zinc-400 py-6 text-center">No players have joined this team yet.</p> : (
        <ul className="rounded-2xl bg-ink-850 border border-line divide-y divide-line overflow-hidden">
          {list.map((p) => <li key={p.id}><button onClick={() => setWho(p)} className="press w-full text-left min-h-[48px] px-4 py-3 text-[15px] font-semibold text-white hover:bg-ink-800 flex items-center justify-between gap-2"><span className="truncate">{p.name || p.email || "Player"}</span><ChevronRight className="w-4 h-4 text-zinc-400 flex-shrink-0" /></button></li>)}
        </ul>
      )}
    </Shell>
  );
}

// With no uid: the signed-in player's own log. With a uid: a coach reading
// that player's log (no deleting).
export function LiftHistorySheet({ onClose, uid: forUid = "", name = "" }) {
  const uid = forUid || auth.currentUser?.uid;
  const own = !forUid;
  const logs = useCollection(uid ? `users/${uid}/liftLogs` : null, orderBy("createdAt", "desc"), limit(60));
  const prs = useMemo(() => personalRecords(logs.filter((l) => (l.entries || []).some((e) => (e.sets || []).some((s) => s.weight > 0)))), [logs]);
  const del = (l) => { if (confirm("Delete this log?")) deleteDoc(doc(db, "users", uid, "liftLogs", l.id)).catch((e) => toast("Couldn't delete — " + (e?.message || ""))); };
  return (
    <Shell title={own ? "My lift log" : `${name} · lift log`} onClose={onClose}>
      {isLoading(logs) ? (
        <div role="status" aria-label="Loading lift log" className="space-y-3"><SkelLine w="40%" h={14} /><SkelList rows={3} avatar={false} value /></div>
      ) : logs.length === 0 ? (
        <p className="text-sm text-zinc-400 py-6 text-center">{own ? "Nothing logged yet. Open a workout and tap “Log this workout”." : "Nothing logged yet."}</p>
      ) : (
        <>
          {prs.length > 0 && (
            <div className="mb-5">
              <div className="text-[13px] font-semibold text-zinc-400 mb-2 flex items-center gap-1.5"><Trophy className="w-4 h-4 text-amber-300" /> Personal records</div>
              <ul className="rounded-2xl bg-ink-850 border border-line divide-y divide-line overflow-hidden">{prs.map((p) => (
                <li key={p.key} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex-1 min-w-0"><span className="block truncate text-sm font-semibold text-white">{p.name}</span><span className="block text-xs text-zinc-400 tabular-nums">{p.date}</span></span>
                  <span className="font-display text-[28px] text-white tabular-nums">{p.weight} × {p.reps}</span>
                </li>
              ))}</ul>
            </div>
          )}
          <div className="text-[13px] font-semibold text-zinc-400 mb-2">History</div>
          <ul className="space-y-2">
            {logs.map((l) => (
              <li key={l.id} className="rounded-2xl bg-ink-850 border border-line p-3">
                <div className="flex items-center gap-2 mb-1"><span className="flex-1 font-semibold text-sm text-white truncate">{l.workoutName || "Workout"}</span><span className="text-xs text-zinc-400 tabular-nums">{l.date}</span>{own && <button onClick={() => del(l)} aria-label={`Delete ${l.workoutName || "workout"} log from ${l.date || "this day"}`} className="press w-11 h-11 -my-2 -mr-2 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>}</div>
                <ul className="space-y-0.5">{(l.entries || []).map((e, i) => <li key={i} className="text-[13px] text-zinc-300"><b className="text-zinc-100">{e.name}</b> — {(e.sets || []).map((s) => (s.weight ? `${s.weight}×${s.reps}` : `${s.reps}`)).join(", ")}</li>)}</ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </Shell>
  );
}
