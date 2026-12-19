// Lift logging: a player writes down the sets they actually did for a
// workout (users/{uid}/liftLogs), sees their history and their personal
// records, and can move a new best into "My maxes" with one tap.
import { useMemo, useState } from "react";
import { addDoc, collection, deleteDoc, doc, limit, orderBy, serverTimestamp, setDoc } from "firebase/firestore";
import { Plus, Trash2, Trophy, X } from "lucide-react";
import { auth, db } from "../firebase";
import { isLoading, useCollection } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { teamDateKey } from "../lib/dates";
import { bestE1RM, detectPRs, seedLogSets } from "../lib/lifting";
import { useMaxes } from "./home";
import { COLORS } from "./shared";

const Shell = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose} role="dialog" aria-label={title}>
    <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-bold text-base text-slate-900">{title}</h3>
        <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-1 rounded-full bg-slate-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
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
            <p className="text-sm text-slate-700 mb-2 flex items-center gap-1.5"><Trophy className="w-4 h-4 text-yellow-500" /> New personal record{done.length === 1 ? "" : "s"}</p>
            <ul className="space-y-1.5 mb-3">{done.map((p) => <li key={p.exerciseId} className="text-sm bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2"><b>{p.name}</b> — {p.weight} × {p.reps} <span className="text-slate-500">(about a {p.e1rm} {p.unit} max)</span></li>)}</ul>
            <button onClick={updateMaxes} className="w-full h-12 rounded-2xl text-white font-black" style={{ backgroundColor: COLORS.primary }}>Update my maxes</button>
            <button onClick={onClose} className="w-full h-11 mt-2 rounded-2xl bg-slate-100 text-sm font-bold text-slate-600">Not now</button>
            <p className="text-[11px] text-slate-500 mt-2">The estimated max comes from your heaviest set. Only update it if the set was clean — ask your coach if unsure.</p>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-700 mb-3">Saved to your lift log.</p>
            <button onClick={onClose} className="w-full h-12 rounded-2xl text-white font-black" style={{ backgroundColor: COLORS.primary }}>Done</button>
          </>
        )}
      </Shell>
    );
  }
  return (
    <Shell title={`Log: ${workout.name || "Workout"}`} onClose={onClose}>
      <p className="text-[12px] text-slate-500 mb-3">Write what you actually did. Leave weight blank for bodyweight or bands.</p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-2xl border border-slate-100 p-3">
            <div className="font-semibold text-sm text-slate-900 mb-2">{r.name}</div>
            <div className="space-y-1.5">
              {r.sets.map((s, j) => (
                <div key={j} className="flex items-center gap-2">
                  <span className="w-10 text-[11px] font-bold text-slate-500">Set {j + 1}</span>
                  <input inputMode="decimal" value={s.weight} onChange={(e) => setSet(i, j, "weight", e.target.value)} placeholder="lb" aria-label={`${r.name} set ${j + 1} weight`} className="w-20 border border-slate-200 rounded-lg px-2 py-2 text-sm text-center" />
                  <span className="text-slate-400">×</span>
                  <input inputMode="numeric" value={s.reps} onChange={(e) => setSet(i, j, "reps", e.target.value)} placeholder="reps" aria-label={`${r.name} set ${j + 1} reps`} className="w-16 border border-slate-200 rounded-lg px-2 py-2 text-sm text-center" />
                  <button onClick={() => delSet(i, j)} aria-label={`Remove set ${j + 1}`} className="ml-auto w-11 h-11 rounded-full text-slate-400 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <button onClick={() => addSet(i)} className="mt-1 min-h-[44px] text-xs font-bold flex items-center gap-1" style={{ color: COLORS.primary }}><Plus className="w-3.5 h-3.5" /> Add a set</button>
          </div>
        ))}
      </div>
      <button onClick={save} disabled={busy} className="w-full h-12 mt-4 rounded-2xl text-white font-black disabled:opacity-60" style={{ backgroundColor: COLORS.primary }}>{busy ? "Saving…" : "Save to my log"}</button>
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
      {list.length === 0 ? <p className="text-sm text-slate-500 py-6 text-center">No players have joined this team yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {list.map((p) => <li key={p.id}><button onClick={() => setWho(p)} className="w-full text-left min-h-[44px] py-3 text-sm font-semibold text-slate-900">{p.name || p.email || "Player"}</button></li>)}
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
        <p className="text-sm text-slate-500 py-6 text-center">Loading…</p>
      ) : logs.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">{own ? "Nothing logged yet. Open a workout and tap “Log this workout”." : "Nothing logged yet."}</p>
      ) : (
        <>
          {prs.length > 0 && (
            <div className="mb-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1"><Trophy className="w-3 h-3 text-yellow-500" /> Personal records</div>
              <ul className="space-y-1">{prs.map((p) => <li key={p.key} className="flex items-center gap-2 text-sm"><span className="flex-1 min-w-0 truncate text-slate-800">{p.name}</span><span className="font-bold tabular-nums">{p.weight} × {p.reps}</span><span className="text-[11px] text-slate-400 w-20 text-right">{p.date}</span></li>)}</ul>
            </div>
          )}
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">History</div>
          <ul className="space-y-2">
            {logs.map((l) => (
              <li key={l.id} className="rounded-2xl border border-slate-100 p-3">
                <div className="flex items-center gap-2 mb-1"><span className="flex-1 font-semibold text-sm text-slate-900 truncate">{l.workoutName || "Workout"}</span><span className="text-[11px] text-slate-500">{l.date}</span>{own && <button onClick={() => del(l)} aria-label={`Delete ${l.workoutName || "workout"} log from ${l.date || "this day"}`} className="w-11 h-11 -my-2 -mr-2 flex items-center justify-center text-slate-400"><Trash2 className="w-4 h-4" /></button>}</div>
                <ul className="space-y-0.5">{(l.entries || []).map((e, i) => <li key={i} className="text-[12px] text-slate-600"><b className="text-slate-800">{e.name}</b> — {(e.sets || []).map((s) => (s.weight ? `${s.weight}×${s.reps}` : `${s.reps}`)).join(", ")}</li>)}</ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </Shell>
  );
}
