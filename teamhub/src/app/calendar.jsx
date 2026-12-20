// Split out of TeamHubRoles.jsx (F81). Area: calendar.
// Every top-level declaration here is exported for the other app modules.
import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardList, Dumbbell, Lock, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "../lib/toast";
import { teamDateKey, zonedDate } from "../lib/dates";
import { PrescriptionLine } from "./home";
import { CoachAttendance, RsvpButtons } from "./attendance";
import { AutoGrowTextarea, BTN_PRIMARY, BTN_SECONDARY, EVENT_STYLE, INPUT, Sheet, formatHourTime, planPublished, reportError, splitCSVLine } from "./shared";


/* ─── CALENDAR ─── */
export const EVENT_CSV_TEMPLATE = `date,start,end,title,location,type
2026-08-15,19:30,21:30,vs Opponent,Field 1,Game
2026-09-01,16:30,18:30,@ Yavapai,Yavapai,Game`;

// Local-date helpers (avoids UTC drift from new Date("2026-06-08") parsing).
// "2026-12-03" + n days → "2026-12-10" (plain calendar math, no timezones).
export const addDaysKey = (key, n) => {
  const [y, m, d] = String(key).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};
// Every date from `from` to `until` (inclusive) that falls on one of the
// chosen weekdays (0 = Sunday). At most 120 events.
export const repeatDates = (from, days = [], until = "") => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(until || "") || until < from || !days.length) return [];
  const out = [];
  for (let k = from, i = 0; k <= until && i < 400 && out.length < 120; k = addDaysKey(k, 1), i++) {
    const [y, m, d] = k.split("-").map(Number);
    if (days.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) out.push(k);
  }
  return out;
};
export const parseLocalDate = (yyyyMmDd) => {
  if (!yyyyMmDd) return new Date();
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const fmtLocalDate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
export const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
export const startOfWeek = (d) => addDays(d, -((d.getDay() + 7) % 7)); // Sun = 0
export const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const endOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
export const sameDay = (a, b) => fmtLocalDate(a) === fmtLocalDate(b);

export const parseScheduleCSV = (text) => {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
  if (!lines.length) return [];
  const first = lines[0].toLowerCase();
  const hasHeader = first.includes("date") && first.includes("title");
  const rows = hasHeader ? lines.slice(1) : lines;
  const padTime = (t) => (/^\d:\d{2}$/.test(t) ? `0${t}` : t); // "9:00" → "09:00"
  const validType = (t) => ["Practice", "Game", "Strength", "Recovery", "Meeting"].includes(t) ? t : "Practice";
  const parsed = rows.map((line) => {
    const c = splitCSVLine(line);
    return {
      date: (c[0] || "").trim(),
      start: (c[1] || "").trim() || "15:00",
      end: (c[2] || "").trim() || "17:00",
      title: (c[3] || "").trim(),
      location: (c[4] || "").trim(),
      type: validType((c[5] || "").trim()),
    };
  }).map((r) => ({ ...r, start: padTime(r.start), end: padTime(r.end) }));
  const kept = parsed.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.title
    && /^\d{1,2}:\d{2}$/.test(r.start) && /^\d{1,2}:\d{2}$/.test(r.end) && r.end > r.start);
  // Rows that were dropped (bad date/time, no title, end before start) are
  // counted so the import message can say so instead of hiding them.
  kept.skipped = parsed.length - kept.length;
  return kept;
};

// Event type colors tuned for black: the same hues as EVENT_STYLE (shared),
// as a solid bar/dot that reads at a glance plus a soft tint for chips.
export const EVENT_TONE = {
  Practice: { bar: "bg-orange-400", chip: "bg-orange-400/15 text-orange-300" },
  Game: { bar: "bg-brand-bright", chip: "bg-brand/40 text-brand-text" },
  Strength: { bar: "bg-violet-400", chip: "bg-violet-400/15 text-violet-300" },
  Recovery: { bar: "bg-emerald-400", chip: "bg-emerald-400/15 text-emerald-300" },
  Meeting: { bar: "bg-sky-400", chip: "bg-sky-400/15 text-sky-300" },
};
export const toneOf = (type) => EVENT_TONE[type] || { bar: "bg-zinc-500", chip: "bg-ink-700 text-zinc-200" };
// "19:30" → { t: "7:30", p: "PM" } so the time can be set large and the
// period small.
export const timeParts = (hhmm) => { const [t, p = ""] = formatHourTime(hhmm).split(" "); return { t, p }; };

export const SECTION_LABEL = "text-[13px] font-semibold text-zinc-400";
const segBtn = (on) => `press flex-1 min-h-10 rounded-lg text-[13px] font-semibold ${on ? "bg-brand text-white" : "text-zinc-400 hover:text-white"}`;

// Full card for Day/List views.
export const EventCard = ({ ev, isAdmin, onEdit, onDelete, onOpen, nameByUid = {}, practices = [], teamWorkouts = [] }) => {
  const canEdit = isAdmin || ev.isPrivate;
  const runByName = ev.runByUid ? nameByUid[ev.runByUid] : "";
  const practice = ev.practiceId ? practices.find((p) => p.id === ev.practiceId) : null;
  const workout = ev.workoutId ? teamWorkouts.find((w) => w.id === ev.workoutId) : null;
  const openable = !!(practice || workout || (isAdmin && ev.coachNotes));  // notes are coach-only
  const tone = toneOf(ev.type);
  const st = ev.start ? timeParts(ev.start) : null;
  return (
    <li className="relative bg-ink-850 rounded-2xl border border-line overflow-hidden">
      <span className={`absolute left-0 inset-y-0 w-1 ${tone.bar}`} aria-hidden="true" />
      <div className="flex items-start gap-1 pl-4 pr-1 py-3">
        <button onClick={() => onOpen?.(ev)} className="press flex-1 min-w-0 flex items-start gap-3 text-left">
          <div className="w-[76px] flex-shrink-0 pt-0.5">
            {st && (
              <>
                <div className="flex items-baseline gap-1">
                  <span className="font-display text-[28px] text-white tabular-nums">{st.t}</span>
                  <span className="text-[11px] font-semibold text-zinc-400">{st.p}</span>
                </div>
                {ev.end && <div className="text-xs text-zinc-400 mt-1 tabular-nums">to {formatHourTime(ev.end)}</div>}
              </>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap mb-1">
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${tone.chip}`}>{ev.type}</span>
              {ev.isPrivate && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-ink-700 text-zinc-300 inline-flex items-center gap-1"><Lock className="w-3 h-3" /> Private</span>}
            </div>
            <h4 className="text-[15px] font-semibold text-white leading-snug">{ev.title}</h4>
            {ev.location && <p className="text-[13px] text-zinc-400 mt-0.5 flex items-center gap-1 min-w-0"><MapPin className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate">{ev.location}</span></p>}
            {runByName && <p className="text-[13px] text-zinc-400 mt-0.5">Run by <span className="font-medium text-zinc-200">{runByName}</span></p>}
            {(practice || workout) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {practice && <span className="text-xs font-medium px-2 py-1 rounded-full inline-flex items-center gap-1 bg-ink-800 border border-line text-zinc-200"><ClipboardList className="w-3.5 h-3.5 text-brand-text" />{practice.name || "Practice"} · {(practice.blocks || []).length} drill{(practice.blocks || []).length === 1 ? "" : "s"}</span>}
                {workout && <span className="text-xs font-medium px-2 py-1 rounded-full inline-flex items-center gap-1 bg-ink-800 border border-line text-zinc-200"><Dumbbell className="w-3.5 h-3.5 text-brand-text" />{workout.name || "Workout"} · {(workout.exercises || []).length} exercise{(workout.exercises || []).length === 1 ? "" : "s"}</span>}
              </div>
            )}
            {openable && <div className="text-xs font-semibold mt-2 flex items-center gap-0.5 text-brand-text">Tap to view details <ChevronRight className="w-3.5 h-3.5" /></div>}
          </div>
        </button>
        {canEdit && (
          <div className="flex flex-col -my-1.5">
            <button onClick={onEdit} aria-label={`Edit ${ev.title || "event"}`} className="press w-11 h-11 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-ink-800"><Pencil className="w-[18px] h-[18px]" /></button>
            <button onClick={onDelete} aria-label={`Delete ${ev.title || "event"}`} className="press w-11 h-11 rounded-xl flex items-center justify-center text-zinc-400 hover:text-red-400 hover:bg-ink-800"><Trash2 className="w-[18px] h-[18px]" /></button>
          </div>
        )}
      </div>
    </li>
  );
};

// Read-only event detail: surfaces the attached practice plan (its drills) and/or
// team workout (its exercises with prescriptions) plus the coach's notes, so a
// calendar entry opens into everything it points at.
export const EventDetailModal = ({ ev, practices = [], teamWorkouts = [], nameByUid = {}, onClose, isAdmin = false, user = null, players = [] }) => {
  if (!ev) return null;
  const teamEvent = !ev.isPrivate && Boolean(ev.teamId);
  const practice = ev.practiceId ? practices.find((p) => p.id === ev.practiceId) : null;
  const workout = ev.workoutId ? teamWorkouts.find((w) => w.id === ev.workoutId) : null;
  const runByName = ev.runByUid ? nameByUid[ev.runByUid] : "";
  const dateStr = ev.date ? parseLocalDate(ev.date).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }) : "";
  const tone = toneOf(ev.type);
  const showRsvp = teamEvent && user && !isAdmin && (ev.date || "") >= teamDateKey();
  const showAttendance = teamEvent && isAdmin;
  return (
    <Sheet title={ev.title || "Event"} onClose={onClose}>
      <div className="space-y-5">
        <div className="space-y-1.5">
          <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${tone.chip}`}>{ev.type}</span>
          {dateStr && <div className="text-[15px] font-semibold text-white">{dateStr}</div>}
          {ev.start && <div className="font-display text-[30px] text-white tabular-nums">{formatHourTime(ev.start)}{ev.end ? <span className="text-zinc-400"> – {formatHourTime(ev.end)}</span> : ""}</div>}
          {ev.location && <div className="text-sm text-zinc-300 flex items-center gap-1.5"><MapPin className="w-4 h-4 text-zinc-400 flex-shrink-0" />{ev.location}</div>}
          {runByName && <div className="text-sm text-zinc-400">Run by <span className="font-medium text-zinc-200">{runByName}</span></div>}
        </div>

        {showRsvp && <div className="border-t border-line pt-4"><RsvpButtons ev={ev} user={user} /></div>}
        {showAttendance && <div className="border-t border-line pt-4"><CoachAttendance ev={ev} players={players} /></div>}

        {ev.coachNotes && isAdmin && (
          <div className="border-t border-line pt-4">
            <div className={`${SECTION_LABEL} mb-1.5`}>Coach notes</div>
            <p className="text-[15px] text-zinc-200 bg-ink-800 border border-line rounded-xl p-3 whitespace-pre-wrap">{ev.coachNotes}</p>
          </div>
        )}

        {practice && (
          <div className="border-t border-line pt-4">
            <div className={`${SECTION_LABEL} mb-2 flex items-center gap-1.5`}><ClipboardList className="w-4 h-4" /> Practice plan · <span className="text-zinc-200">{practice.name || "Practice"}</span></div>
            <ul className="space-y-2">
              {(practice.blocks || []).map((b, i) => (
                <li key={i} className="text-[15px] text-zinc-200 flex items-start gap-2.5">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-brand text-white font-display text-sm flex items-center justify-center tabular-nums">{i + 1}</span>
                  <span className="flex-1"><span className="font-semibold text-white">{b.name}</span>{b.dur ? <span className="text-zinc-400"> · {b.dur}</span> : ""}{b.notes ? <span className="text-zinc-400"> — {b.notes}</span> : ""}</span>
                </li>
              ))}
              {!(practice.blocks || []).length && <li className="text-sm text-zinc-400">No drills in this plan yet.</li>}
            </ul>
          </div>
        )}
        {isAdmin && practice && !planPublished(practice) && <p className="text-[13px] font-medium text-amber-300 bg-amber-500/15 border border-amber-400/20 rounded-xl p-3">Players can't see this plan yet. Open the practice and turn on "Published to players".</p>}
        {isAdmin && ev.practiceId && !practice && <p className="text-sm text-zinc-400">Practice plan unavailable.</p>}

        {workout && (
          <div className="border-t border-line pt-4">
            <div className={`${SECTION_LABEL} mb-2 flex items-center gap-1.5`}><Dumbbell className="w-4 h-4" /> Workout · <span className="text-zinc-200">{workout.name || "Workout"}</span></div>
            <ul className="divide-y divide-line">
              {(workout.exercises || []).map((ex, i) => (
                <li key={i} className="py-2 first:pt-0">
                  <div className="text-[15px] font-semibold text-white leading-tight">{ex.name}</div>
                  <PrescriptionLine entry={ex} className="text-[13px] text-zinc-400 mt-0.5" />
                </li>
              ))}
              {!(workout.exercises || []).length && <li className="text-sm text-zinc-400">No exercises in this workout yet.</li>}
            </ul>
          </div>
        )}
        {ev.workoutId && !workout && <p className="text-sm text-zinc-400">Workout unavailable.</p>}
      </div>
    </Sheet>
  );
};

// In / Out toggle used in the group member lists.
const InOut = ({ on, label = on ? "In" : "Out" }) => (
  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full flex-shrink-0 ${on ? "bg-emerald-500/15 text-emerald-300" : "bg-ink-700 text-zinc-400"}`}>{label}</span>
);

// Modal that lets the coach create groups, name them, and add players by
// picking from the signed-in user roster (uid) or invited-only emails.
export const GroupsModal = ({ groups, allUsers, invites, onClose, addGroup, updateGroupMembers, deleteGroup }) => {
  const [newName, setNewName] = useState("");
  const [openId, setOpenId] = useState(null);
  const [showInvitedFallback, setShowInvitedFallback] = useState(false);
  const [err, setErr] = useState("");

  const create = async () => {
    if (!newName.trim()) return;
    try { await addGroup(newName); setNewName(""); setErr(""); }
    catch (e) { setErr("Couldn't create — " + (e.message || "")); }
  };

  // `email` (optional): a signed-in player may still be stored under the
  // email they were added with before their first sign-in. Treat that as
  // membership, and drop it so they're never counted twice.
  const toggleMember = (group, key, email = "") => {
    const set = new Set(group.memberUids || []);
    const inByEmail = Boolean(email) && (set.has(email) || set.has(email.toLowerCase()));
    if (set.has(key) || inByEmail) set.delete(key); else set.add(key);
    if (email) { set.delete(email); set.delete(email.toLowerCase()); }
    updateGroupMembers(group.id, [...set]).catch((e) => setErr("Couldn't update — " + (e.message || "")));
  };

  // Players already signed in (have uids). Plus optionally those still
  // invited-only (key by email until they sign in once).
  const signedInEmails = new Set(allUsers.map((u) => (u.email || "").toLowerCase()).filter(Boolean));
  const invitedOnly = (invites || []).filter((i) => !signedInEmails.has((i.email || "").toLowerCase()));

  return (
    <Sheet title={`Groups · ${groups.length}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="space-y-2">
          <div className="flex gap-2">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Group name (e.g. Forwards, Captains)" aria-label="New group name" className={`${INPUT} flex-1`} />
            <button onClick={create} className={BTN_PRIMARY}>Add</button>
          </div>
          <p className="text-[13px] text-zinc-400 leading-relaxed">
            Create a group, then pick members below. When you add a calendar event with custom visibility, you can address it to whole groups instead of clicking everyone individually.
          </p>
          {err && <p className="text-[13px] text-red-400 font-medium">{err}</p>}
        </div>

        {groups.length === 0 ? (
          <p className="text-sm text-zinc-400 text-center py-6 bg-ink-850 border border-line rounded-2xl">No groups yet. Name one above to start.</p>
        ) : groups.map((g) => {
          const open = openId === g.id;
          const memberSet = new Set(g.memberUids || []);
          const memberCount = memberSet.size;
          return (
            <div key={g.id} className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
              <button onClick={() => setOpenId(open ? null : g.id)} aria-expanded={open} className="press w-full min-h-14 px-4 py-3 flex items-center justify-between gap-2 hover:bg-ink-800">
                <div className="flex-1 text-left">
                  <div className="text-[15px] font-semibold text-white">{g.name}</div>
                  <div className="text-[13px] text-zinc-400">{memberCount} member{memberCount === 1 ? "" : "s"}</div>
                </div>
                {open ? <ChevronUp className="w-5 h-5 text-zinc-400" /> : <ChevronDown className="w-5 h-5 text-zinc-400" />}
              </button>
              {open && (
                <div className="px-4 pb-4 border-t border-line pt-2 space-y-3">
                  {allUsers.length === 0 ? (
                    <p className="text-[13px] text-zinc-400 py-2">No signed-in players yet. They'll appear here after first login.</p>
                  ) : (
                    <ul className="max-h-64 overflow-y-auto divide-y divide-line">
                      {allUsers.map((p) => {
                        const email = p.email || "";
                        const on = memberSet.has(p.id) || (!!email && (memberSet.has(email) || memberSet.has(email.toLowerCase())));
                        return (
                          <li key={p.id}>
                            <button onClick={() => toggleMember(g, p.id, email)} aria-pressed={on} className="w-full min-h-[52px] flex items-center gap-3 py-1.5 text-left">
                              <span className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${p.role === "admin" ? "bg-brand text-white" : "bg-ink-600 text-zinc-100"}`}>{p.initials || (p.name || "?")[0]}</span>
                              <span className="flex-1 min-w-0">
                                <span className="block text-sm font-semibold text-white truncate">{p.name || p.email}</span>
                                <span className="block text-xs text-zinc-400 truncate">{p.email}</span>
                              </span>
                              <InOut on={on} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {invitedOnly.length > 0 && (
                    <details open={showInvitedFallback} onToggle={(e) => setShowInvitedFallback(e.currentTarget.open)} className="bg-ink-800 border border-line rounded-xl px-3 py-1">
                      <summary className="min-h-11 flex items-center text-[13px] font-semibold text-zinc-300 cursor-pointer">Add invited-only players ({invitedOnly.length})</summary>
                      <p className="text-[13px] text-zinc-400 leading-relaxed">Players who haven't signed in yet are keyed by email. The app matches their uid once they sign in.</p>
                      <ul className="mt-1 max-h-40 overflow-y-auto divide-y divide-line">
                        {invitedOnly.map((inv) => {
                          const on = memberSet.has(inv.email);
                          return (
                            <li key={inv.id}>
                              <button onClick={() => toggleMember(g, inv.email)} aria-pressed={on} className="w-full min-h-11 flex items-center gap-2 text-left">
                                <span className="flex-1 min-w-0 text-[13px] text-zinc-200 truncate">{inv.email}</span>
                                <InOut on={on} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}

                  <button onClick={() => { if (confirm(`Delete group "${g.name}"?`)) deleteGroup(g.id).catch(reportError("Couldn't delete the group")); }} className="press w-full min-h-11 rounded-xl text-sm font-semibold text-red-400 border border-red-500/30 hover:bg-red-500/10">Delete group</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
};

// Lead-time presets (minutes before the event) + a readable label.
export const LEAD_PRESETS = [15, 30, 60, 120, 180, 360, 1440, 2880];
export const leadText = (min) => {
  const m = Math.round(Number(min) || 0);
  if (m % 1440 === 0) { const d = m / 1440; return `${d} day${d > 1 ? "s" : ""} before`; }
  if (m % 60 === 0) { const h = m / 60; return `${h} hour${h > 1 ? "s" : ""} before`; }
  return `${m} min before`;
};
export const rrid = () => Math.random().toString(36).slice(2, 8);

// Coach-only: attach EXTRA auto reminders to an event, each firing a custom
// amount of time before it starts. Stored on the event; a Cloud Function turns
// them into scheduled sends. Every team event ALSO gets two automatic pings
// (1 hour before kickoff + 7:00 AM on the day, America/Phoenix), added
// server-side — those are not listed here. (No RSVP: the old event-attached
// "Who's making it?" poll was dropped for Brophy.)
export const EventRemindersEditor = ({ reminders = [], setReminders }) => {
  const add = () => setReminders([...reminders, { id: rrid(), type: "reminder", offsetMin: 60 }]);
  const upd = (i, patch) => setReminders(reminders.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const del = (i) => setReminders(reminders.filter((_, j) => j !== i));
  const unitOf = (m) => (m % 1440 === 0 ? "day" : m % 60 === 0 ? "hour" : "min");
  const FACTOR = { min: 1, hour: 60, day: 1440 };
  return (
    <div className="space-y-2">
      <div>
        <div className="text-sm font-semibold text-white">Extra reminders</div>
        <p className="text-[13px] text-zinc-400 leading-snug">The team is already pinged 1 hour before and at 7 AM on the day; add more here if you want.</p>
      </div>
      {reminders.map((r, i) => {
        const isPreset = LEAD_PRESETS.includes(Number(r.offsetMin));
        const unit = unitOf(Number(r.offsetMin) || 0);
        const num = Math.max(1, Math.round((Number(r.offsetMin) || 0) / FACTOR[unit]));
        return (
          <div key={r.id} className="bg-ink-850 rounded-xl border border-line p-2 space-y-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold text-zinc-200 px-1">Reminder {i + 1}</span>
              <div className="flex-1" />
              <button onClick={() => del(i)} aria-label="Remove reminder" className="press w-11 h-11 -my-2 -mr-1 rounded-xl flex items-center justify-center text-zinc-400 hover:text-red-400"><X className="w-[18px] h-[18px]" /></button>
            </div>
            <select
              value={isPreset ? String(r.offsetMin) : "custom"}
              onChange={(e) => { const v = e.target.value; upd(i, { offsetMin: v === "custom" ? 90 : Number(v) }); }}
              aria-label={`Reminder ${i + 1} timing`}
              className={`${INPUT}`}
            >
              {LEAD_PRESETS.map((m) => <option key={m} value={String(m)}>{leadText(m)}</option>)}
              <option value="custom">Custom…</option>
            </select>
            {!isPreset && (
              <div className="flex items-center gap-2">
                <input type="number" min="1" value={num} onChange={(e) => upd(i, { offsetMin: Math.max(1, Number(e.target.value) || 1) * FACTOR[unit] })} aria-label="Amount" className={`${INPUT} !w-20 tabular-nums`} />
                <select value={unit} onChange={(e) => upd(i, { offsetMin: num * FACTOR[e.target.value] })} aria-label="Unit" className={`${INPUT} !w-auto`}>
                  <option value="min">minutes</option><option value="hour">hours</option><option value="day">days</option>
                </select>
                <span className="text-[13px] text-zinc-400">before</span>
              </div>
            )}
          </div>
        );
      })}
      <button onClick={add} className="press min-h-11 px-1 text-sm font-semibold flex items-center gap-1.5 text-brand-text"><Plus className="w-4 h-4" /> Add reminder</button>
    </div>
  );
};

export const CalendarPage = ({ user, events, personalEvents = [], addEvent, updateEvent, addPersonalEvent, updatePersonalEvent, deleteEvent, deletePersonalEvent, importEvents, groups = [], addGroup, updateGroupMembers, deleteGroup, invites = [], allUsers = [], practices = [], teamWorkouts = [] }) => {
  const [detailEvent, setDetailEvent] = useState(null);
  const [adding, setAdding] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null); // { id, isPrivate } | null
  // Repeat weekly (new team events only): one event per chosen weekday up to
  // the end date, tied together by a seriesId so they can be deleted together.
  const [repeat, setRepeat] = useState({ on: false, days: [], until: "" });
  const rosterPlayers = useMemo(() => (allUsers || []).filter((u) => u.role === "player").map((u) => ({ id: u.id || u.uid, name: u.name || u.email || "Player" })), [allUsers]);
  const [addMode, setAddMode] = useState("team"); // "team" | "personal"
  const [visibility, setVisibility] = useState({ mode: "everyone", groupIds: [], uids: [] });
  const [importing, setImporting] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const [silentImport, setSilentImport] = useState(true);
  const [view, setView] = useState("list"); // month | week | day | list
  // "Today" is the TEAM's day (Phoenix), not the phone's — a travelling
  // phone must not drop tonight's events or highlight tomorrow.
  const [cursor, setCursor] = useState(() => parseLocalDate(teamDateKey()));
  const todayStr = teamDateKey();
  const blank = { title: "", date: todayStr, start: "15:00", end: "17:00", location: "", type: "Practice", runByUid: "", practiceId: "", workoutId: "", coachNotes: "", reminders: [] };
  const [form, setForm] = useState(blank);
  const isAdmin = user.role === "admin";
  // Coaches a session can be delegated to, and a uid→name lookup for badges.
  const coaches = useMemo(() => (allUsers || []).filter((u) => u.role === "admin"), [allUsers]);
  const nameByUid = useMemo(() => Object.fromEntries((allUsers || []).map((u) => [u.id, u.name || u.email || ""])), [allUsers]);

  // Merge team events + personal events (with isPrivate flag) for rendering.
  const allEvents = useMemo(() => [
    ...events,
    ...personalEvents.map((p) => ({ ...p, isPrivate: true })),
  ], [events, personalEvents]);

  const eventsByDate = useMemo(() => {
    const map = {};
    allEvents.forEach((e) => {
      if (!e.date) return;
      (map[e.date] = map[e.date] || []).push(e);
    });
    Object.values(map).forEach((arr) => arr.sort((a, b) => (a.start || "").localeCompare(b.start || "")));
    return map;
  }, [allEvents]);

  const doImport = async () => {
    setImportMsg("");
    const rows = parseScheduleCSV(csvText);
    if (!rows.length) { setImportMsg("No valid rows — needs date,start,end,title,location,type."); return; }
    try {
      await importEvents(rows, { notify: !silentImport });
      setImportMsg(`Imported ${rows.length} event${rows.length === 1 ? "" : "s"}.${rows.skipped ? ` Skipped ${rows.skipped} row${rows.skipped === 1 ? "" : "s"} with a bad date, time or title.` : ""}`);
      setCsvText("");
    } catch (e) {
      setImportMsg("Couldn't import — " + (e.message || "check rules?"));
    }
  };
  const add = async () => {
    if (!form.title.trim()) { toast("Give the event a title."); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date || "")) { toast("Pick a date for the event."); return; }
    if (form.start && form.end && form.end <= form.start) {
      toast("End time must be after the start time."); return;
    }
    try {
      const data = { ...form, title: form.title.trim(), location: form.location.trim() };
      if (addMode === "personal") {
        // Personal events never carry delegation or auto-reminder fields.
        delete data.runByUid; delete data.practiceId; delete data.workoutId; delete data.coachNotes;
        delete data.reminders; delete data.startAt;
        if (editingEvent && editingEvent.isPrivate) await updatePersonalEvent(editingEvent.id, data);
        else {
          await addPersonalEvent(data);
          // Switched a team event to personal while editing: move it.
          if (editingEvent && !editingEvent.isPrivate) await deleteEvent(editingEvent.id);
        }
      } else {
        // Delegation: which coach runs this session + the plan/workout/notes.
        data.runByUid = form.runByUid || null;
        data.runByName = form.runByUid ? (coaches.find((c) => c.id === form.runByUid)?.name || "") : (user.name || "Coach");
        data.practiceId = form.practiceId || null;
        data.workoutId = form.workoutId || null;
        data.workoutName = form.workoutId ? (teamWorkouts.find((w) => w.id === form.workoutId)?.name || "") : "";
        data.coachNotes = (form.coachNotes || "").trim() || null;
        // Auto reminders: store a cleaned list + the absolute start instant
        // (local → Timestamp) so a Cloud Function can fire them before kickoff.
        // The two automatic pings (1 hour before + 7 AM on the day) are added
        // server-side — the list below is only the coach's extra reminders.
        data.reminders = (form.reminders || []).map((r) => ({
          id: r.id || rrid(),
          type: "reminder",
          offsetMin: Math.max(1, Math.round(Number(r.offsetMin) || 0)),
        }));
        // Team time (America/Phoenix), not the coach's device timezone.
        data.startAt = zonedDate(form.date, form.start);
        if (isAdmin && visibility.mode === "custom" && !visibility.groupIds.length && !visibility.uids.length) {
          toast("Pick at least one group or player, or choose Everyone."); return;
        }
        if (isAdmin && visibility.mode === "custom" && (visibility.groupIds.length || visibility.uids.length)) {
          data.visibleTo = { groupIds: visibility.groupIds, uids: visibility.uids };
        } else if (editingEvent) {
          // Clear visibility when editing back to "Everyone"
          data.visibleTo = null;
        }
        if (editingEvent && !editingEvent.isPrivate) {
          await updateEvent(editingEvent.id, data);
          // Part of a repeating series: offer the same change for the later
          // ones. Each keeps its own date; everything else follows this edit.
          const later = editingEvent.seriesId ? events.filter((e) => e.seriesId === editingEvent.seriesId && e.id !== editingEvent.id && (e.date || "") > (editingEvent.date || "")) : [];
          if (later.length && confirm(`This event repeats. Make the same change to the ${later.length} later one${later.length === 1 ? "" : "s"} in the series?\n\nOK = change those too (each keeps its own date) · Cancel = only this one`)) {
            for (const e of later) await updateEvent(e.id, { ...data, date: e.date, startAt: zonedDate(e.date, form.start) });
            toast(`Changed ${later.length + 1} events.`, "success");
          }
        }
        else if (!editingEvent && repeat.on) {
          const dates = repeatDates(form.date, repeat.days, repeat.until);
          if (!dates.length) { toast("Pick the days to repeat on and an end date after the first date."); return; }
          const seriesId = `s${Date.now().toString(36)}`;
          // One push for the whole series (the first event), not one per event.
          for (const [i, d] of dates.entries()) await addEvent({ ...data, date: d, startAt: zonedDate(d, form.start), seriesId, ...(i > 0 ? { notify: false } : {}) });
          toast(`Added ${dates.length} events.`, "success");
        } else {
          await addEvent(data);
          // Switched a personal event to team while editing: move it.
          if (editingEvent && editingEvent.isPrivate) await deletePersonalEvent(editingEvent.id);
        }
      }
      setForm(blank);
      setVisibility({ mode: "everyone", groupIds: [], uids: [] });
      setEditingEvent(null);
      setRepeat({ on: false, days: [], until: "" });
      setAdding(false);
    } catch (e) {
      toast("Couldn't save event — " + (e.message || "check Firestore rules."));
    }
  };
  const startEditEvent = (ev) => {
    setEditingEvent({ id: ev.id, isPrivate: !!ev.isPrivate, seriesId: ev.seriesId || "", date: ev.date || "" });
    setForm({
      title: ev.title || "",
      date: ev.date || todayStr,
      start: ev.start || "15:00",
      end: ev.end || "17:00",
      location: ev.location || "",
      type: ev.type || "Practice",
      runByUid: ev.runByUid || "",
      practiceId: ev.practiceId || "",
      workoutId: ev.workoutId || "",
      coachNotes: ev.coachNotes || "",
      reminders: ev.reminders || [],
    });
    setAddMode(ev.isPrivate ? "personal" : "team");
    if (ev.visibleTo && (ev.visibleTo.groupIds?.length || ev.visibleTo.uids?.length || ev.visibleTo.emails?.length)) {
      setVisibility({
        mode: "custom",
        groupIds: ev.visibleTo.groupIds || [],
        uids: ev.visibleTo.uids || ev.visibleTo.emails || [],
      });
    } else {
      setVisibility({ mode: "everyone", groupIds: [], uids: [] });
    }
    setAdding(true);
  };
  const cancelEditEvent = () => {
    setEditingEvent(null);
    setForm(blank);
    setVisibility({ mode: "everyone", groupIds: [], uids: [] });
    setRepeat({ on: false, days: [], until: "" });
    setAdding(false);
  };
  const del = (ev) => {
    if (!confirm(`Delete "${ev.title || "this event"}"?${ev.isPrivate ? "" : " Players will no longer see it."}`)) return;
    if (ev.isPrivate) deletePersonalEvent(ev.id).catch(reportError("Couldn't delete the event"));
    else {
      // Part of a repeating series: offer to remove the later ones too.
      const later = ev.seriesId ? events.filter((e) => e.seriesId === ev.seriesId && e.id !== ev.id && (e.date || "") > (ev.date || "")) : [];
      const all = later.length && confirm(`This event repeats. Also delete the ${later.length} later one${later.length === 1 ? "" : "s"} in the series?\n\nOK = delete those too · Cancel = only this one`);
      [ev, ...(all ? later : [])].forEach((e) => deleteEvent(e.id).catch(reportError("Couldn't delete the event")));
    }
  };

  // ── View navigation ───────────────────────────────────────────────────
  const navLabel = useMemo(() => {
    if (view === "month") return cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (view === "week") {
      const s = startOfWeek(cursor);
      const e = addDays(s, 6);
      const sameMonth = s.getMonth() === e.getMonth();
      return sameMonth
        ? `${s.toLocaleDateString("en-US", { month: "short" })} ${s.getDate()}–${e.getDate()}, ${e.getFullYear()}`
        : `${s.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${e.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${e.getFullYear()}`;
    }
    if (view === "day") return cursor.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
    return "All upcoming";
  }, [view, cursor]);

  const nav = (dir) => {
    if (view === "month") setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
    else if (view === "week") setCursor(addDays(cursor, 7 * dir));
    else if (view === "day") setCursor(addDays(cursor, dir));
  };

  // ── View renderers ────────────────────────────────────────────────────
  const today0 = parseLocalDate(todayStr);
  const renderMonth = () => {
    const first = startOfMonth(cursor);
    const last = endOfMonth(cursor);
    const start = startOfWeek(first);
    const cells = [];
    let d = new Date(start);
    while (d <= last || d.getDay() !== 0) {
      cells.push(new Date(d));
      d = addDays(d, 1);
      if (cells.length >= 42) break;
    }
    const dayNames = ["S", "M", "T", "W", "T", "F", "S"];
    return (
      <div className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line">
          {dayNames.map((d, i) => <div key={i} className="text-center text-xs font-semibold text-zinc-400 py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((d, i) => {
            const inMonth = d.getMonth() === cursor.getMonth();
            const isToday = sameDay(d, today0);
            const dayEvents = eventsByDate[fmtLocalDate(d)] || [];
            return (
              <button key={i} onClick={() => { setCursor(d); setView("day"); }} aria-current={isToday ? "date" : undefined} className={`min-h-[76px] p-1 border-b border-r border-line text-left flex flex-col gap-0.5 hover:bg-ink-800 ${inMonth ? "" : "bg-ink-900"} ${i % 7 === 6 ? "border-r-0" : ""}`}>
                <span className={`font-display text-[17px] tabular-nums w-7 h-7 rounded-full flex items-center justify-center ${isToday ? "bg-brand-bright text-white" : inMonth ? "text-white" : "text-zinc-500"}`}>{d.getDate()}</span>
                {dayEvents.slice(0, 2).map((ev) => (
                  <div key={ev.id} className={`rounded px-1 py-px text-[10px] font-semibold leading-tight truncate ${toneOf(ev.type).chip}`}>
                    {ev.isPrivate && <Lock className="w-2.5 h-2.5 inline -mt-px mr-0.5" aria-label="Private" />}{ev.title}
                  </div>
                ))}
                {dayEvents.length > 2 && <div className="text-[10px] text-zinc-400 font-semibold px-1">+{dayEvents.length - 2}</div>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderWeek = () => {
    const start = startOfWeek(cursor);
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    return (
      <div className="space-y-2">
        {days.map((d) => {
          const evs = eventsByDate[fmtLocalDate(d)] || [];
          const isToday = sameDay(d, today0);
          return (
            <div key={fmtLocalDate(d)} aria-current={isToday ? "date" : undefined} className={`bg-ink-850 rounded-2xl border px-3 py-2 flex items-start gap-3 ${isToday ? "border-brand-bright/70" : "border-line"}`}>
              <div className="w-11 flex-shrink-0 text-center pt-1">
                <div className={`text-xs font-semibold ${isToday ? "text-brand-text" : "text-zinc-400"}`}>{isToday ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" })}</div>
                <div className={`font-display text-[30px] tabular-nums mt-0.5 ${isToday ? "text-brand-text" : "text-white"}`}>{d.getDate()}</div>
              </div>
              <div className="flex-1 min-w-0 py-1">
                {evs.length === 0 ? (
                  <p className="text-[13px] text-zinc-500 min-h-11 flex items-center">Nothing scheduled.</p>
                ) : (
                  <div>
                    {evs.map((ev) => (
                      <button key={ev.id} onClick={() => setDetailEvent(ev)} className="press w-full min-h-11 flex items-center gap-2.5 text-left hover:bg-ink-800 rounded-lg px-2 -mx-1">
                        <span className={`w-1 h-7 rounded-full flex-shrink-0 ${toneOf(ev.type).bar}`} aria-hidden="true" />
                        <span className="text-[13px] font-semibold text-zinc-300 w-[60px] flex-shrink-0 tabular-nums">{formatHourTime(ev.start)}</span>
                        <span className="sr-only">{ev.type}</span>
                        <span className="text-sm font-semibold text-white truncate flex-1 flex items-center gap-1">{ev.isPrivate && <Lock className="w-3.5 h-3.5 text-zinc-400 flex-shrink-0" aria-label="Private" />}<span className="truncate">{ev.title}</span></span>
                        {(ev.practiceId || ev.workoutId) && <ChevronRight className="w-4 h-4 text-zinc-500 flex-shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderDay = () => {
    const evs = eventsByDate[fmtLocalDate(cursor)] || [];
    return evs.length === 0 ? (
      <p className="text-sm text-zinc-400 text-center py-12 bg-ink-850 rounded-2xl border border-line">Nothing scheduled for this day.</p>
    ) : (
      <ul className="space-y-2">
        {evs.map((ev) => <EventCard key={ev.id} ev={ev} isAdmin={isAdmin} nameByUid={nameByUid} practices={practices} teamWorkouts={teamWorkouts} onOpen={setDetailEvent} onEdit={() => startEditEvent(ev)} onDelete={() => del(ev)} />)}
      </ul>
    );
  };

  const renderList = () => {
    // An event with no (or a broken) date has no place in the list: it used
    // to land under an "Invalid Date" heading.
    const upcoming = allEvents
      .filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date || "") && parseLocalDate(e.date) >= today0)
      .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
    const grouped = upcoming.reduce((acc, e) => ((acc[e.date] = acc[e.date] || []).push(e), acc), {});
    if (!upcoming.length) return (
      <div className="text-center py-10 px-6 bg-ink-850 rounded-2xl border border-line">
        <p className="text-[15px] font-semibold text-white">Nothing coming up</p>
        <p className="text-[13px] text-zinc-400 mt-1">{isAdmin ? "Add a practice or game and the team sees it here." : "Your coach hasn't added anything yet. You can add your own events."}</p>
        <button onClick={() => { setAdding(true); setAddMode(isAdmin ? "team" : "personal"); }} className={`${BTN_SECONDARY} mx-auto mt-4`}><Plus className="w-4 h-4" /> {isAdmin ? "Add your first event" : "Add an event"}</button>
      </div>
    );
    return Object.entries(grouped).map(([date, evs]) => {
      const d = parseLocalDate(date);
      const isToday = date === todayStr;
      return (
        <section key={date} aria-current={isToday ? "date" : undefined}>
          <h4 className="flex items-end gap-2.5 mb-2">
            <span className={`font-display text-[34px] tabular-nums ${isToday ? "text-brand-text" : "text-white"}`}>{d.getDate()}</span>
            <span className="pb-0.5 leading-tight">
              <span className={`block text-[13px] font-semibold ${isToday ? "text-brand-text" : "text-zinc-200"}`}>{isToday ? "Today" : d.toLocaleDateString("en-US", { weekday: "long" })}</span>
              <span className="block text-xs text-zinc-400">{isToday ? `${d.toLocaleDateString("en-US", { weekday: "long" })}, ` : ""}{d.toLocaleDateString("en-US", { month: "short" })}</span>
            </span>
            <span className={`flex-1 h-px mb-2 ${isToday ? "bg-brand-bright" : "bg-line"}`} aria-hidden="true" />
          </h4>
          <ul className="space-y-2">
            {evs.map((ev) => <EventCard key={ev.id} ev={ev} isAdmin={isAdmin} nameByUid={nameByUid} practices={practices} teamWorkouts={teamWorkouts} onOpen={setDetailEvent} onEdit={() => startEditEvent(ev)} onDelete={() => del(ev)} />)}
          </ul>
        </section>
      );
    });
  };

  return (
    <div className="px-4 pt-4 pb-6 space-y-4">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="relative">
          {isAdmin && (
            <button onClick={() => setMoreOpen((o) => !o)} aria-label="More schedule options" aria-expanded={moreOpen} className={BTN_SECONDARY}>More <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform ${moreOpen ? "rotate-180" : ""}`} /></button>
          )}
          {moreOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-20 bg-ink-800 rounded-2xl border border-line-strong p-1 w-64 animate-rise-in">
              <button onClick={() => { setMoreOpen(false); setGroupsOpen(true); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-ink-700"><span className="block text-sm font-semibold text-white">Groups</span><span className="block text-[13px] text-zinc-400">Who sees which events</span></button>
              <button onClick={() => { setMoreOpen(false); setImporting(!importing); setImportMsg(""); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-ink-700"><span className="block text-sm font-semibold text-white">Import a schedule</span><span className="block text-[13px] text-zinc-400">Paste or upload many events at once</span></button>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          {/* A fresh form every time: visibility and repeat left over from
              editing another event must not carry into a new one (a
              group-only event's audience used to stick). */}
          <button onClick={() => { setAdding(!adding); setEditingEvent(null); setForm(blank); setAddMode(isAdmin ? "team" : "personal"); setVisibility({ mode: "everyone", groupIds: [], uids: [] }); setRepeat({ on: false, days: [], until: "" }); }} aria-expanded={adding} className={BTN_PRIMARY}>
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>

      {groupsOpen && <GroupsModal groups={groups} allUsers={allUsers} invites={invites} onClose={() => setGroupsOpen(false)} addGroup={addGroup} updateGroupMembers={updateGroupMembers} deleteGroup={deleteGroup} />}

      {/* View switcher */}
      <div className="bg-ink-850 rounded-xl p-1 flex gap-1 border border-line" role="group" aria-label="Calendar view">
        {[["month", "Month"], ["week", "Week"], ["day", "Day"], ["list", "Upcoming"]].map(([k, lbl]) => (
          <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={`${segBtn(view === k)} min-h-11`}>{lbl}</button>
        ))}
      </div>

      {/* Nav row (Day/Week/Month) */}
      {view !== "list" && (
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => nav(-1)} aria-label="Previous" className="press w-11 h-11 rounded-full bg-ink-850 border border-line flex items-center justify-center text-zinc-300 hover:text-white"><ChevronLeft className="w-5 h-5" /></button>
          <div className="flex-1 text-center font-display text-[24px] text-white truncate" aria-live="polite">{navLabel}</div>
          <button onClick={() => setCursor(parseLocalDate(teamDateKey()))} className="press min-h-11 text-[13px] font-semibold px-3 rounded-full text-brand-text bg-ink-850 border border-line hover:bg-ink-800">Today</button>
          <button onClick={() => nav(1)} aria-label="Next" className="press w-11 h-11 rounded-full bg-ink-850 border border-line flex items-center justify-center text-zinc-300 hover:text-white"><ChevronRight className="w-5 h-5" /></button>
        </div>
      )}

      {/* Import panel (admin) */}
      {isAdmin && importing && (
        <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-3 animate-rise-in">
          <div>
            <h3 className="font-display text-[22px] text-white">Import a schedule</h3>
            <p className="text-[13px] text-zinc-400 mt-1">Paste a schedule CSV — one event per line.</p>
          </div>
          <textarea value={csvText} onChange={(e) => { setCsvText(e.target.value); setImportMsg(""); }} rows={8} placeholder={EVENT_CSV_TEMPLATE} aria-label="Schedule CSV" className={`${INPUT} py-2 font-mono`} />
          <div className="flex gap-2">
            <label className={`${BTN_SECONDARY} flex-1 cursor-pointer`}>
              Upload CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setCsvText(String(r.result)); r.readAsText(f); }} />
            </label>
            <button onClick={() => setCsvText(EVENT_CSV_TEMPLATE)} className={`${BTN_SECONDARY} flex-1`}>Fill example</button>
            <button onClick={doImport} className={`${BTN_PRIMARY} flex-1`}>Import</button>
          </div>
          {importMsg && <p role="status" className={`text-[13px] font-medium ${importMsg.startsWith("Imported") ? "text-emerald-400" : "text-red-400"}`}>{importMsg}</p>}
          <label className="flex items-center gap-2.5 min-h-11 cursor-pointer">
            <input type="checkbox" checked={silentImport} onChange={(e) => setSilentImport(e.target.checked)} className="w-5 h-5 accent-brand-bright" />
            <span className="text-sm text-zinc-200">Don't ping players (silent import)</span>
          </label>
        </div>
      )}

      {/* Add panel */}
      {adding && (
        <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-3 animate-rise-in">
          <h3 className="font-display text-[22px] text-white">{editingEvent ? "Edit event" : "New event"}</h3>
          {isAdmin && (
            <div className="flex gap-1 bg-ink-800 border border-line rounded-xl p-1" role="group" aria-label="Who sees it">
              <button onClick={() => setAddMode("team")} aria-pressed={addMode === "team"} className={segBtn(addMode === "team")}>Team-wide</button>
              <button onClick={() => setAddMode("personal")} aria-pressed={addMode === "personal"} className={segBtn(addMode === "personal")}>Personal (only me)</button>
            </div>
          )}
          {!isAdmin && (
            <p className="text-[13px] text-zinc-400 leading-relaxed flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Personal event — only you can see this.</p>
          )}
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Event title" aria-label="Event title" className={INPUT} />
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className={SECTION_LABEL}>Date</span><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={`${INPUT} mt-1`} /></label>
            <label className="block"><span className={SECTION_LABEL}>Type</span><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={`${INPUT} mt-1`}>{Object.keys(EVENT_STYLE).map((t) => <option key={t}>{t}</option>)}</select></label>
            <label className="block"><span className={SECTION_LABEL}>Start</span><input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className={`${INPUT} mt-1 tabular-nums`} /></label>
            <label className="block"><span className={SECTION_LABEL}>End</span><input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className={`${INPUT} mt-1 tabular-nums`} /></label>
          </div>
          <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Location" aria-label="Location" className={INPUT} />
          {isAdmin && addMode === "team" && !editingEvent && (
            <div className="border-t border-line pt-3 space-y-2">
              <label className="flex items-center gap-2.5 min-h-11 text-sm font-semibold text-white cursor-pointer">
                <input type="checkbox" checked={repeat.on} onChange={(e) => setRepeat(e.target.checked ? { on: true, days: [parseLocalDate(form.date).getDay()], until: repeat.until || addDaysKey(form.date, 56) } : { ...repeat, on: false })} className="w-5 h-5 accent-brand-bright" />
                Repeat every week
              </label>
              {repeat.on && (
                <>
                  <div className="flex gap-1">
                    {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                      <button key={i} type="button" aria-label={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]} aria-pressed={repeat.days.includes(i)} onClick={() => setRepeat({ ...repeat, days: repeat.days.includes(i) ? repeat.days.filter((x) => x !== i) : [...repeat.days, i] })}
                        className={`press flex-1 h-11 rounded-full text-[13px] font-semibold ${repeat.days.includes(i) ? "bg-brand text-white" : "bg-ink-800 border border-line text-zinc-300"}`}>{d}</button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-zinc-400">Until
                    <input type="date" value={repeat.until} min={form.date} onChange={(e) => setRepeat({ ...repeat, until: e.target.value })} className={`${INPUT} flex-1`} />
                  </label>
                  <p className="text-[13px] text-zinc-400">{(() => { const n = repeatDates(form.date, repeat.days, repeat.until).length; return n ? `Adds ${n} event${n === 1 ? "" : "s"}, each with its own reminders.` : "Pick at least one day and an end date."; })()}</p>
                </>
              )}
            </div>
          )}

          {isAdmin && addMode === "team" && (
            <div className="border-t border-line pt-3 space-y-2">
              <div className="text-sm font-semibold text-white">Visible to</div>
              <div className="flex gap-1 bg-ink-800 rounded-xl p-1 border border-line" role="group" aria-label="Visible to">
                <button onClick={() => setVisibility({ ...visibility, mode: "everyone" })} aria-pressed={visibility.mode === "everyone"} className={segBtn(visibility.mode === "everyone")}>Everyone</button>
                <button onClick={() => setVisibility({ ...visibility, mode: "custom" })} aria-pressed={visibility.mode === "custom"} className={segBtn(visibility.mode === "custom")}>Custom</button>
              </div>
              {visibility.mode === "custom" && (
                <div className="space-y-2">
                  {groups.length > 0 && (
                    <div>
                      <div className={`${SECTION_LABEL} mb-1.5`}>Groups</div>
                      <div className="flex flex-wrap gap-1.5">
                        {groups.map((g) => {
                          const on = visibility.groupIds.includes(g.id);
                          return (
                            <button key={g.id} onClick={() => setVisibility({ ...visibility, groupIds: on ? visibility.groupIds.filter((x) => x !== g.id) : [...visibility.groupIds, g.id] })} aria-pressed={on} className={`press text-[13px] font-semibold min-h-11 px-4 rounded-full border ${on ? "bg-brand border-brand text-white" : "bg-ink-800 text-zinc-300 border-line"}`}>
                              {g.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {allUsers.length > 0 && (
                    <details className="bg-ink-800 rounded-xl border border-line px-3 py-1">
                      <summary className="min-h-11 flex items-center text-[13px] font-semibold text-zinc-300 cursor-pointer">Specific players ({visibility.uids.length})</summary>
                      <ul className="mt-1 max-h-48 overflow-y-auto divide-y divide-line">
                        {allUsers.map((p) => {
                          const on = visibility.uids.includes(p.id);
                          return (
                            <li key={p.id}>
                              <button onClick={() => setVisibility({ ...visibility, uids: on ? visibility.uids.filter((x) => x !== p.id) : [...visibility.uids, p.id] })} aria-pressed={on} className="w-full min-h-11 flex items-center justify-between gap-2">
                                <span className="text-sm text-zinc-200 truncate">{p.name || p.email}</span>
                                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full flex-shrink-0 ${on ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-500"}`}>{on ? "Selected" : "—"}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}
                  {groups.length === 0 && allUsers.length === 0 && (
                    <p className="text-[13px] text-zinc-400">No groups or signed-in players yet. Create a group via the Groups button above, or wait for players to sign in.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {isAdmin && addMode === "team" && (
            <div className="border-t border-line pt-3 space-y-2">
              <div className="text-sm font-semibold text-white">Run by / plan <span className="font-normal text-zinc-400">· optional</span></div>
              <select value={form.runByUid} onChange={(e) => setForm({ ...form, runByUid: e.target.value })} aria-label="Run by" className={INPUT}>
                <option value="">Run by — head coach (default)</option>
                {coaches.map((c) => <option key={c.id} value={c.id}>{c.name || c.email}</option>)}
              </select>
              <select value={form.practiceId} onChange={(e) => setForm({ ...form, practiceId: e.target.value })} aria-label="Practice plan" className={INPUT}>
                <option value="">No practice plan attached</option>
                {practices.map((pl) => <option key={pl.id} value={pl.id}>{pl.name || "Untitled practice"}{planPublished(pl) ? "" : " (not published — players can't see it)"}</option>)}
              </select>
              <select value={form.workoutId} onChange={(e) => setForm({ ...form, workoutId: e.target.value })} aria-label="Workout" className={INPUT}>
                <option value="">No workout attached</option>
                {teamWorkouts.map((w) => <option key={w.id} value={w.id}>{w.name || "Untitled workout"}</option>)}
              </select>
              <AutoGrowTextarea value={form.coachNotes} onChange={(e) => setForm({ ...form, coachNotes: e.target.value })} minRows={2} placeholder="Notes for the coach running this — focus, intensity, reminders…" aria-label="Coach notes" className={`${INPUT} py-2`} />
            </div>
          )}

          {isAdmin && addMode === "team" && (
            <div className="border-t border-line pt-3">
              <EventRemindersEditor reminders={form.reminders} setReminders={(r) => setForm({ ...form, reminders: r })} />
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button onClick={cancelEditEvent} className={`${BTN_SECONDARY} flex-1`}>Cancel</button>
            <button onClick={add} className={`${BTN_PRIMARY} flex-1`}>{editingEvent ? "Save changes" : (addMode === "personal" ? "Add to My Calendar" : "Add to Calendar")}</button>
          </div>
        </div>
      )}

      {/* The actual view */}
      {view === "month" && renderMonth()}
      {view === "week" && renderWeek()}
      {view === "day" && renderDay()}
      {view === "list" && <div className="space-y-6">{renderList()}</div>}

      {detailEvent && <EventDetailModal ev={detailEvent} practices={practices} teamWorkouts={teamWorkouts} nameByUid={nameByUid} isAdmin={isAdmin} user={user} players={rosterPlayers} onClose={() => setDetailEvent(null)} />}
    </div>
  );
};
