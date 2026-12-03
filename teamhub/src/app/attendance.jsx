// "Are you coming?" for players and the coach's attendance sheet, shown inside
// an event. RSVPs: eventRsvps/<eventId>_<uid>. Attendance: eventAttendance/<eventId>.
import { useMemo, useState } from "react";
import { doc, setDoc, deleteDoc, where, serverTimestamp } from "firebase/firestore";
import { Check, X } from "lucide-react";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { teamDateKey } from "../lib/dates";
import { COLORS } from "./shared";

const fail = (what) => (e) => toast(`Couldn't ${what} — ` + (e?.message || ""));

// Player: one tap for "I'm in" / "Can't make it" (with an optional reason).
export function RsvpButtons({ ev, user }) {
  const mine = useCollection("eventRsvps", where("eventId", "==", ev.id), where("uid", "==", user.uid));
  const cur = mine[0] || null;
  const [note, setNote] = useState(null); // null = not editing
  const save = (status, text = "") => setDoc(doc(db, "eventRsvps", `${ev.id}_${user.uid}`), {
    teamId: ev.teamId, eventId: ev.id, uid: user.uid, name: user.name || "", status, note: String(text || "").slice(0, 300), date: ev.date || "", updatedAt: serverTimestamp(),
  }).then(() => toast(status === "in" ? "Got it — you're in." : "Got it — your coach will see you can't make it.", "success"), fail("save"));
  const btn = (on) => `flex-1 h-11 rounded-full text-sm font-bold flex items-center justify-center gap-1.5 ${on ? "text-white" : "bg-slate-100 text-slate-700"}`;
  return (
    <div>
      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Are you coming?</div>
      <div className="flex gap-2">
        <button onClick={() => { setNote(null); save("in"); }} className={btn(cur?.status === "in")} style={cur?.status === "in" ? { backgroundColor: COLORS.success } : undefined}><Check className="w-4 h-4" /> I'm in</button>
        <button onClick={() => setNote(cur?.status === "out" ? cur.note || "" : "")} className={btn(cur?.status === "out")} style={cur?.status === "out" ? { backgroundColor: "#475569" } : undefined}><X className="w-4 h-4" /> Can't make it</button>
      </div>
      {note != null && (
        <div className="mt-2 space-y-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Reason (only your coach sees this) — optional" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
          <button onClick={() => { save("out", note); setNote(null); }} className="w-full h-10 rounded-full text-sm font-bold text-white" style={{ backgroundColor: COLORS.primary }}>Tell my coach</button>
        </div>
      )}
      {cur?.status === "out" && note == null && cur.note && <p className="text-[11px] text-slate-500 mt-1.5">Your reason: {cur.note}</p>}
      <p className="text-[10px] text-slate-400 mt-1.5">Only your coach sees your answer.</p>
    </div>
  );
}

// Coach: who said what, and a tap-to-mark attendance sheet.
export function CoachAttendance({ ev, players = [] }) {
  const rsvps = useCollection("eventRsvps", where("teamId", "==", ev.teamId), where("eventId", "==", ev.id));
  const sheets = useCollection("eventAttendance", where("teamId", "==", ev.teamId), where("eventId", "==", ev.id));
  const sheet = sheets[0] || null;
  const [taking, setTaking] = useState(false);
  const [history, setHistory] = useState(false);
  const byUid = useMemo(() => Object.fromEntries(rsvps.map((r) => [r.uid, r])), [rsvps]);
  const list = useMemo(() => [...players].sort((a, b) => String(a.name).localeCompare(String(b.name))), [players]);
  const ins = list.filter((p) => byUid[p.id]?.status === "in");
  const outs = list.filter((p) => byUid[p.id]?.status === "out");
  const none = list.filter((p) => !byUid[p.id]);
  const started = (ev.date || "") <= teamDateKey();
  const present = new Set(sheet?.present || []);
  const absent = new Set(sheet?.absent || []);
  const mark = (uid, here) => {
    const p = new Set(present); const a = new Set(absent);
    p.delete(uid); a.delete(uid);
    if (here === true) p.add(uid); else if (here === false) a.add(uid);
    return setDoc(doc(db, "eventAttendance", ev.id), { teamId: ev.teamId, eventId: ev.id, date: ev.date || "", title: ev.title || "", present: [...p], absent: [...a], updatedAt: serverTimestamp() }).catch(fail("save attendance"));
  };
  const allHere = () => setDoc(doc(db, "eventAttendance", ev.id), { teamId: ev.teamId, eventId: ev.id, date: ev.date || "", title: ev.title || "", present: list.filter((p) => !absent.has(p.id)).map((p) => p.id), absent: [...absent], updatedAt: serverTimestamp() }).catch(fail("save attendance"));
  const names = (arr) => arr.map((p) => p.name).join(", ");
  return (
    <div>
      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Who's coming</div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-emerald-50 py-2"><div className="text-lg font-black text-emerald-700">{ins.length}</div><div className="text-[10px] font-bold text-emerald-700 uppercase">In</div></div>
        <div className="rounded-xl bg-slate-100 py-2"><div className="text-lg font-black text-slate-700">{outs.length}</div><div className="text-[10px] font-bold text-slate-600 uppercase">Can't</div></div>
        <div className="rounded-xl bg-amber-50 py-2"><div className="text-lg font-black text-amber-700">{none.length}</div><div className="text-[10px] font-bold text-amber-700 uppercase">No answer</div></div>
      </div>
      {outs.length > 0 && (
        <ul className="mt-2 space-y-1">{outs.map((p) => <li key={p.id} className="text-[12px] text-slate-700"><b>{p.name}</b> can't make it{byUid[p.id].note ? <span className="text-slate-500"> — {byUid[p.id].note}</span> : null}</li>)}</ul>
      )}
      {none.length > 0 && <p className="text-[11px] text-slate-500 mt-2"><b>No answer yet:</b> {names(none)}</p>}

      {started && (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">Attendance{sheet ? ` · ${present.size} here, ${absent.size} missing` : ""}</div>
            <button onClick={() => setTaking(!taking)} className="text-[11px] font-bold" style={{ color: COLORS.primary }}>{taking ? "Done" : sheet ? "Edit" : "Take attendance"}</button>
          </div>
          {taking && (
            <>
              <button onClick={allHere} className="w-full h-9 mb-2 rounded-full bg-slate-100 text-[12px] font-bold text-slate-700">Mark everyone here (then tap who's missing)</button>
              <ul className="space-y-1">
                {list.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-sm text-slate-800 truncate">{p.name}{byUid[p.id]?.status === "out" ? <span className="text-[10px] text-slate-400"> · said can't</span> : null}</span>
                    <button onClick={() => mark(p.id, present.has(p.id) ? null : true)} aria-pressed={present.has(p.id)} className={`h-9 px-3 rounded-full text-[12px] font-bold ${present.has(p.id) ? "text-white" : "bg-slate-100 text-slate-600"}`} style={present.has(p.id) ? { backgroundColor: COLORS.success } : undefined}>Here</button>
                    <button onClick={() => mark(p.id, absent.has(p.id) ? null : false)} aria-pressed={absent.has(p.id)} className={`h-9 px-3 rounded-full text-[12px] font-bold ${absent.has(p.id) ? "bg-red-600 text-white" : "bg-slate-100 text-slate-600"}`}>Missing</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!taking && sheet && absent.size > 0 && <p className="text-[11px] text-slate-600"><b>Missing:</b> {names(list.filter((p) => absent.has(p.id)))}</p>}
        </div>
      )}
      <button onClick={() => setHistory(!history)} className="mt-3 text-[11px] font-bold" style={{ color: COLORS.primary }}>{history ? "Hide season attendance" : "Season attendance"}</button>
      {history && <SeasonAttendance teamId={ev.teamId} players={list} />}
      {rsvps.length > 0 && <button onClick={() => { if (confirm("Clear everyone's answers for this event?")) rsvps.forEach((r) => deleteDoc(doc(db, "eventRsvps", r.id)).catch(() => {})); }} className="block mt-2 text-[10px] text-slate-400 underline">Clear answers</button>}
    </div>
  );
}

// Every attendance sheet taken this season: here / total per player.
function SeasonAttendance({ teamId, players }) {
  const sheets = useCollection("eventAttendance", where("teamId", "==", teamId));
  const rows = players.map((p) => {
    const here = sheets.filter((s) => (s.present || []).includes(p.id)).length;
    const missed = sheets.filter((s) => (s.absent || []).includes(p.id)).length;
    return { p, here, missed, total: here + missed };
  }).filter((r) => r.total > 0).sort((a, b) => (a.here / a.total) - (b.here / b.total) || b.missed - a.missed);
  if (!sheets.length) return <p className="text-[11px] text-slate-400 mt-1">No attendance taken yet.</p>;
  return (
    <ul className="mt-1.5 space-y-1">
      <li className="text-[10px] text-slate-400">{sheets.length} session{sheets.length === 1 ? "" : "s"} recorded · lowest first</li>
      {rows.map((r) => (
        <li key={r.p.id} className="flex items-center gap-2 text-[12px]">
          <span className="flex-1 min-w-0 truncate text-slate-800">{r.p.name}</span>
          <span className="tabular-nums font-bold text-slate-700">{r.here}/{r.total}</span>
          <span className={`w-10 text-right tabular-nums font-bold ${r.here / r.total < 0.75 ? "text-red-600" : "text-slate-500"}`}>{Math.round((r.here / r.total) * 100)}%</span>
        </li>
      ))}
    </ul>
  );
}
