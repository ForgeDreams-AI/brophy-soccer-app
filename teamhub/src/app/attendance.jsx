// "Are you coming?" for players and the coach's attendance sheet, shown inside
// an event. RSVPs: eventRsvps/<eventId>_<uid>. Attendance: eventAttendance/<eventId>.
import { useMemo, useState } from "react";
import { doc, setDoc, deleteDoc, where, serverTimestamp } from "firebase/firestore";
import { Check, X } from "lucide-react";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { teamDateKey } from "../lib/dates";

const fail = (what) => (e) => toast(`Couldn't ${what} — ` + (e?.message || ""));

// Player: one tap for "I'm in" / "Can't make it" (with an optional reason).
export function RsvpButtons({ ev, user }) {
  const mine = useCollection("eventRsvps", where("eventId", "==", ev.id), where("uid", "==", user.uid));
  const cur = mine[0] || null;
  const [note, setNote] = useState(null); // null = not editing
  const save = (status, text = "") => setDoc(doc(db, "eventRsvps", `${ev.id}_${user.uid}`), {
    teamId: ev.teamId, eventId: ev.id, uid: user.uid, name: user.name || "", status, note: String(text || "").slice(0, 300), date: ev.date || "", updatedAt: serverTimestamp(),
  }).then(() => toast(status === "in" ? "Got it — you're in." : "Got it — your coach will see you can't make it.", "success"), fail("save"));
  const btn = (on, tone) => `press flex-1 min-h-12 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-1.5 border ${on ? tone : "bg-ink-800 border-line text-zinc-200 hover:bg-ink-700"}`;
  return (
    <div>
      <div className="font-display text-[20px] text-white mb-2">Are you coming?</div>
      <div className="flex gap-2">
        <button onClick={() => { setNote(null); save("in"); }} aria-pressed={cur?.status === "in"} className={btn(cur?.status === "in", "bg-emerald-500/15 border-emerald-400/50 text-emerald-300")}><Check className="w-4 h-4" /> I'm in</button>
        <button onClick={() => setNote(cur?.status === "out" ? cur.note || "" : "")} aria-pressed={cur?.status === "out"} className={btn(cur?.status === "out", "bg-ink-600 border-line-strong text-white")}><X className="w-4 h-4" /> Can't make it</button>
      </div>
      {note != null && (
        <div className="mt-2 space-y-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Reason (only your coach sees this) — optional" aria-label="Reason" className="w-full min-h-11 bg-ink-800 border border-line rounded-xl px-3 text-base sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright" />
          <button onClick={() => { save("out", note); setNote(null); }} className="press w-full min-h-11 rounded-xl bg-brand text-sm font-semibold text-white">Tell my coach</button>
        </div>
      )}
      {cur?.status === "out" && note == null && cur.note && <p className="text-[13px] text-zinc-400 mt-2">Your reason: {cur.note}</p>}
      <p className="text-xs text-zinc-500 mt-2">Only your coach sees your answer.</p>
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
      <div className="font-display text-[20px] text-white mb-2">Who's coming</div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/20 py-2"><div className="font-display text-[32px] tabular-nums text-emerald-300">{ins.length}</div><div className="text-xs font-semibold text-emerald-300 mt-1">In</div></div>
        <div className="rounded-xl bg-ink-800 border border-line py-2"><div className="font-display text-[32px] tabular-nums text-white">{outs.length}</div><div className="text-xs font-semibold text-zinc-400 mt-1">Can't</div></div>
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/20 py-2"><div className="font-display text-[32px] tabular-nums text-amber-300">{none.length}</div><div className="text-xs font-semibold text-amber-300 mt-1">No answer</div></div>
      </div>
      {outs.length > 0 && (
        <ul className="mt-3 space-y-1">{outs.map((p) => <li key={p.id} className="text-[13px] text-zinc-200"><b>{p.name}</b> can't make it{byUid[p.id].note ? <span className="text-zinc-400"> — {byUid[p.id].note}</span> : null}</li>)}</ul>
      )}
      {none.length > 0 && <p className="text-[13px] text-zinc-400 mt-2"><b className="text-zinc-200 font-semibold">No answer yet:</b> {names(none)}</p>}

      {started && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="text-sm font-semibold text-white">Attendance{sheet ? <span className="font-normal text-zinc-400 tabular-nums"> · {present.size} here, {absent.size} missing</span> : ""}</div>
            <button onClick={() => setTaking(!taking)} className="press min-h-11 px-2 -mr-2 text-[13px] font-semibold text-brand-text">{taking ? "Done" : sheet ? "Edit" : "Take attendance"}</button>
          </div>
          {taking && (
            <>
              <button onClick={allHere} className="press w-full min-h-11 mb-2 rounded-xl bg-ink-800 border border-line text-[13px] font-semibold text-zinc-200 hover:bg-ink-700">Mark everyone here (then tap who's missing)</button>
              <ul className="divide-y divide-line">
                {list.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 py-1.5">
                    <span className="flex-1 min-w-0 text-[15px] text-zinc-100 truncate">{p.name}{byUid[p.id]?.status === "out" ? <span className="text-xs text-zinc-500"> · said can't</span> : null}</span>
                    <button onClick={() => mark(p.id, present.has(p.id) ? null : true)} aria-pressed={present.has(p.id)} className={`press min-h-11 px-3.5 rounded-xl text-[13px] font-semibold border ${present.has(p.id) ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-300" : "bg-ink-800 border-line text-zinc-300"}`}>Here</button>
                    <button onClick={() => mark(p.id, absent.has(p.id) ? null : false)} aria-pressed={absent.has(p.id)} className={`press min-h-11 px-3.5 rounded-xl text-[13px] font-semibold border ${absent.has(p.id) ? "bg-red-500/15 border-red-400/50 text-red-300" : "bg-ink-800 border-line text-zinc-300"}`}>Missing</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!taking && sheet && absent.size > 0 && <p className="text-[13px] text-zinc-300"><b className="font-semibold text-red-300">Missing:</b> {names(list.filter((p) => absent.has(p.id)))}</p>}
        </div>
      )}
      <button onClick={() => setHistory(!history)} className="press mt-2 min-h-11 text-[13px] font-semibold text-brand-text">{history ? "Hide season attendance" : "Season attendance"}</button>
      {history && <SeasonAttendance teamId={ev.teamId} players={list} />}
      {rsvps.length > 0 && <button onClick={() => { if (confirm("Clear everyone's answers for this event?")) rsvps.forEach((r) => deleteDoc(doc(db, "eventRsvps", r.id)).catch(() => {})); }} className="block min-h-11 text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">Clear answers</button>}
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
  if (!sheets.length) return <p className="text-[13px] text-zinc-400 mt-1">No attendance taken yet.</p>;
  return (
    <ul className="mt-1 divide-y divide-line bg-ink-800 border border-line rounded-xl px-3">
      <li className="text-xs text-zinc-400 py-2">{sheets.length} session{sheets.length === 1 ? "" : "s"} recorded · lowest first</li>
      {rows.map((r) => (
        <li key={r.p.id} className="flex items-center gap-2 text-[13px] py-2">
          <span className="flex-1 min-w-0 truncate text-zinc-100">{r.p.name}</span>
          <span className="tabular-nums font-bold text-zinc-200">{r.here}/{r.total}</span>
          <span className={`w-10 text-right tabular-nums font-bold ${r.here / r.total < 0.75 ? "text-red-400" : "text-zinc-400"}`}>{Math.round((r.here / r.total) * 100)}%</span>
        </li>
      ))}
    </ul>
  );
}
