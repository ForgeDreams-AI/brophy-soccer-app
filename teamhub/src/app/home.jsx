// Split out of TeamHubRoles.jsx (F81). Area: home.
// Every top-level declaration here is exported for the other app modules.
import { RsvpButtons } from "./attendance";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Apple, Bell, BellOff, Camera, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, Clock, Droplet, Dumbbell, FileText, Footprints, MapPin, Pin, Video, X } from "lucide-react";
import { deleteDoc, deleteField, doc, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { isLoading } from "../hooks/useCollection";
import { NOTIF_CATEGORIES, currentPermission, enablePushNotifications, isChatMuted, isIOS, isStandalone, mutedLabel, notificationsSupported, pushEnabledOnThisDevice, pushTurnedOffByUser } from "../lib/notifications";
import { toast } from "../lib/toast";
import { TEAM_TZ, teamDateKey, zonedDate } from "../lib/dates";
import { formatPrescription, resolveLoad } from "../lib/lifting";
import { getTeam, getTeamShortName } from "../data/teams";
import QuoteOfDay from "../components/QuoteOfDay";
import { PushNotificationModal } from "./chat";
import { DocumentsSection } from "./documents";
import { teamPeopleOf, BTN_PRIMARY, BTN_SECONDARY, COLORS, EmptyState, INPUT, Scale, SectionHeader, Sheet, VERDICTS, VERDICT_RANK, WATER_CUPS_GOAL, formatAgo, formatHourTime, readinessFor, reportError } from "./shared";
import { SkelRow } from "../components/Skeleton";
import { buildWellnessCompliance } from "../lib/wellnessCompliance";

/* Assignments were removed in the Home redo (Option A) — coaches no longer assign tasks; the assignments collection is unused. */


/* ─── PLAYER "TODAY" HOME + TRAIN HUB ─── */
// onMinus (optional) adds a "−" button, e.g. to take back a water cup tapped
// by mistake (F15: the row used to be +1 only).
// Shown instead of an "empty" message while a list is still loading (F11):
// the first second after opening a screen used to say "No … yet".
export const LoadingNote = () => (
  <div className="rounded-2xl bg-ink-850 border border-line px-4 divide-y divide-line" role="status" aria-label="Loading">
    <SkelRow /><SkelRow /><SkelRow />
  </div>
);

export const ChecklistRow = ({ done, icon: Icon, label, sub, onClick, accent, onMinus }) => (
  <div className="w-full bg-ink-850 rounded-2xl border border-line flex items-center">
    <button onClick={onClick} className="press flex-1 min-w-0 min-h-[60px] px-4 py-3 flex items-center gap-3 text-left rounded-2xl">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${done ? "bg-emerald-500/15 text-emerald-400" : "bg-ink-800 border border-line"}`} style={done ? undefined : { color: accent || "#a1a1aa" }}>
        {done ? <Check className="w-[18px] h-[18px]" /> : <Icon className="w-[18px] h-[18px]" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className={`text-[15px] font-semibold ${done ? "text-zinc-400" : "text-white"}`}>{label}</div>
        {sub && <div className={`text-[13px] ${done ? "text-emerald-400" : "text-zinc-400"}`}>{sub}</div>}
      </div>
      {!onMinus && <ChevronRight className="w-[18px] h-[18px] text-zinc-500 flex-shrink-0" />}
    </button>
    {onMinus && (
      <button onClick={onMinus} aria-label="Take one back" className="press w-11 h-11 mr-2 rounded-full bg-ink-800 border border-line text-zinc-300 text-lg font-semibold flex items-center justify-center flex-shrink-0">−</button>
    )}
  </div>
);

// The player's home — one hero (today's session) + a short daily checklist with
// completion ticks, a one-line coach note, and documents to sign. Designed to
// answer "what do I do today?" in one screen. The wellness check-in is the
// main daily action here (attendance / practice check-in were removed):
// three quick 1–5 taps (Energy / Soreness / Tiredness, high = ready) and the
// player gets a decisive readiness verdict back.
export const PrefToggle = ({ on, onChange, label, sub }) => (
  <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full min-h-[44px] flex items-center gap-3 py-2.5 text-left">
    <span className="flex-1 min-w-0"><span className="block text-[15px] font-medium text-white">{label}</span>{sub ? <span className="block text-[13px] text-zinc-400 leading-snug">{sub}</span> : null}</span>
    <span className={`w-12 h-7 rounded-full p-0.5 transition-colors flex-shrink-0 ${on ? "bg-brand" : "bg-ink-600"}`}>
      <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
    </span>
  </button>
);

// WhatsApp-style notification settings (Settings → Notifications): which
// kinds of pushes this person wants, message previews, and muted chats.
// Saved on users/{uid}.notifPrefs; the server reads the same fields.
export const NotificationPrefs = ({ user }) => {
  const prefs = user.notifPrefs || {};
  const set = async (field, value) => {
    try { await updateDoc(doc(db, "users", user.uid), { [`notifPrefs.${field}`]: value }); } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
  };
  const mutedChats = Object.entries(prefs.muted || {}).filter(([k]) => isChatMuted(prefs, k));
  const chatName = (k) => (k.startsWith("team_") ? `${getTeamShortName(k.slice(5))} chat` : k.startsWith("dm_") ? "Direct messages" : "Group chat");
  return (
    <div className="bg-ink-850 border border-line rounded-2xl px-4 py-2 mt-2">
      <div className="text-[13px] font-semibold text-zinc-400 pt-2">Notify me about</div>
      <div className="divide-y divide-line">
        {NOTIF_CATEGORIES.map(([key, label, sub]) => (
          <PrefToggle key={key} on={prefs[key] !== false} onChange={(v) => set(key, v)} label={label} sub={sub} />
        ))}
        <PrefToggle on={prefs.preview !== false} onChange={(v) => set("preview", v)} label="Show message preview" sub="Off: chat notifications just say “New message”." />
      </div>
      {mutedChats.length > 0 && (
        <>
          <div className="text-[13px] font-semibold text-zinc-400 pt-3 border-t border-line">Muted chats</div>
          {mutedChats.map(([k, until]) => (
            <div key={k} className="flex items-center gap-3 py-2">
              <BellOff className="w-[18px] h-[18px] text-zinc-400" aria-hidden="true" />
              <span className="flex-1 text-[15px] text-zinc-100">{chatName(k)} <span className="text-[13px] text-zinc-400">· {mutedLabel(until)}</span></span>
              <button onClick={() => set(`muted.${k}`, deleteField())} className="press min-h-[44px] text-[13px] font-semibold px-4 rounded-xl bg-ink-800 border border-line-strong text-white">Unmute</button>
            </div>
          ))}
        </>
      )}
      <p className="text-[12px] text-zinc-400 py-3 border-t border-line leading-snug">Coach notifications sent to you directly always come through. Mute a chat with the bell at the top of it.</p>
    </div>
  );
};

// ─── Training maxes (F47) ─────────────────────────────────────────────────
// The signed-in player's maxes { [exerciseId]: { value, unit, name } }, so any
// workout screen shows "@ 75% → 185 lb" instead of just "@ 75%".
export const MaxesContext = createContext({ maxes: {}, openMaxes: () => {} });
export const useMaxes = () => useContext(MaxesContext);

// One prescription line, personalized; a %-row with no max offers to set it.
export const PrescriptionLine = ({ entry, className = "text-[11px] text-zinc-300" }) => {
  const { maxes, openMaxes } = useMaxes();
  const needs = resolveLoad(entry, maxes).needsMax;
  return (
    <div className={className}>
      {formatPrescription(entry, maxes)}
      {needs && entry.exerciseId && <button type="button" onClick={() => openMaxes(entry)} className="ml-1.5 font-semibold underline text-brand-text">set your max</button>}
    </div>
  );
};

// "My maxes": every lift used as % of max in the team's or your workouts.
export const MaxesSheet = ({ uid, maxes, workouts = [], focus, onClose }) => {
  const lifts = useMemo(() => {
    const m = new Map();
    for (const w of workouts) for (const e of w.exercises || []) if (e.exerciseId && e.loadMode === "percent" && !m.has(e.exerciseId)) m.set(e.exerciseId, e.name || "Lift");
    for (const [id, v] of Object.entries(maxes)) if (!m.has(id)) m.set(id, v.name || "Lift");
    if (focus?.exerciseId && !m.has(focus.exerciseId)) m.set(focus.exerciseId, focus.name || "Lift");
    return [...m.entries()].sort((a, b) => (a[0] === focus?.exerciseId ? -1 : b[0] === focus?.exerciseId ? 1 : a[1].localeCompare(b[1])));
  }, [workouts, maxes, focus]);
  const [draft, setDraft] = useState(() => Object.fromEntries(Object.entries(maxes).map(([id, v]) => [id, { value: String(v.value), unit: v.unit || "lb" }])));
  const [busy, setBusy] = useState("");
  const save = async (id, name) => {
    const d = draft[id] || {};
    const value = Number(String(d.value || "").replace(",", "."));
    setBusy(id);
    try {
      if (!d.value) await deleteDoc(doc(db, "users", uid, "maxes", id));
      else if (!(value > 0 && value < 2000)) { toast("Enter a weight, e.g. 185"); setBusy(""); return; }
      else await setDoc(doc(db, "users", uid, "maxes", id), { value, unit: d.unit || "lb", name, updatedAt: new Date().toISOString() });
      toast(d.value ? `${name}: ${value} ${d.unit || "lb"}` : `${name} max removed`, "success");
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy("");
  };
  return (
    <Sheet title="My maxes" onClose={onClose}>
        <p className="text-[13px] text-zinc-400 mb-4 leading-snug">Your training max (best weight for 1 rep) for each lift. Workouts written as "% of max" then show your exact weight.</p>
        {lifts.length === 0 && <EmptyState>No workouts use % of max yet.</EmptyState>}
        <ul className="space-y-2">
          {lifts.map(([id, name]) => {
            const d = draft[id] || { value: "", unit: "lb" };
            const focused = id === focus?.exerciseId;
            return (
              <li key={id} className={`flex items-center gap-2 rounded-xl border bg-ink-850 pl-3 pr-2 py-2 ${focused ? "border-brand-bright" : "border-line"}`}>
                <span className="flex-1 min-w-0 text-[15px] font-semibold text-white truncate">{name}</span>
                <input inputMode="decimal" value={d.value} onChange={(e) => setDraft((x) => ({ ...x, [id]: { ...d, value: e.target.value } }))} placeholder="—" aria-label={`${name} max`} className="w-20 h-11 bg-ink-800 border border-line-strong rounded-xl px-2 text-right text-base text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-bright" />
                <button type="button" onClick={() => setDraft((x) => ({ ...x, [id]: { ...d, unit: d.unit === "kg" ? "lb" : "kg" } }))} className="press w-11 h-11 rounded-xl bg-ink-800 border border-line text-[13px] font-semibold text-zinc-200">{d.unit}</button>
                <button type="button" disabled={busy === id} onClick={() => save(id, name)} className="press h-11 px-4 rounded-xl bg-brand text-white text-[13px] font-semibold disabled:opacity-50">{busy === id ? "…" : "Save"}</button>
              </li>
            );
          })}
        </ul>
    </Sheet>
  );
};

// "Turn on notifications" card (Home, players and coaches). Hidden once push
// is on for this device. On an iPhone that isn't running the Home Screen
// app, explains that step first — iOS only allows web push from there.
// Pop-up on every app open (until they say yes): asks the person to approve
// notifications. iPhone only shows Apple's "Allow" dialog after a tap, so the
// big button IS that tap. Not shown to anyone who turned push Off in
// Settings; "Not now" hides it until the next time the app is opened.
export const PushApprovalSheet = ({ user }) => {
  const [perm, setPerm] = useState(() => (pushEnabledOnThisDevice() ? "granted" : currentPermission()));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem("pushApprovalHidden") === "1"; } catch { return false; } });
  const iosNeedsInstall = isIOS() && !isStandalone();
  if (!user?.uid || hidden || pushTurnedOffByUser()) return null;
  if (perm === "granted") return null;
  if (!iosNeedsInstall && !notificationsSupported()) return null;
  const hide = () => { setHidden(true); try { sessionStorage.setItem("pushApprovalHidden", "1"); } catch { /* private mode */ } };
  const allow = async () => {
    setErr(""); setBusy(true);
    try {
      await enablePushNotifications(user.uid);
      setPerm("granted");
      toast("Notifications are on for this phone.", "success");
    } catch (e) {
      setPerm(currentPermission());
      setErr(e.message || "Couldn't turn on notifications.");
    } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-4 pb-[calc(16px+env(safe-area-inset-bottom))]" role="dialog" aria-label="Allow notifications">
      <div className="absolute inset-0 bg-black/65 animate-fade-in" aria-hidden="true" />
      <div className="relative bg-ink-900 border border-line-strong rounded-2xl w-full max-w-sm p-5 text-center space-y-3 animate-sheet-up">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-brand/20 border border-brand/40 flex items-center justify-center">
          <Bell className="w-6 h-6 text-brand-text" />
        </div>
        <h3 className="font-display text-[30px] text-white">
          {iosNeedsInstall ? "Add Brophy to your Home Screen" : perm === "denied" ? "Notifications are blocked" : "Allow notifications"}
        </h3>
        {iosNeedsInstall ? (
          <>
            <p className="text-[15px] text-zinc-300 leading-snug">On iPhone, notifications only work from the app icon on your Home Screen.</p>
            <ol className="text-left text-[14px] text-zinc-200 leading-relaxed list-decimal pl-5 space-y-1 marker:text-brand-text">
              <li>Tap <b>Share</b> in Safari (square with an arrow).</li>
              <li>Tap <b>Add to Home Screen</b>.</li>
              <li>Open Brophy from the new icon and tap <b>Allow</b>.</li>
            </ol>
          </>
        ) : perm === "denied" ? (
          <>
            <p className="text-[15px] text-zinc-300 leading-snug">This phone said no earlier, so the app can't ask again. Turn them on here:</p>
            <ol className="text-left text-[14px] text-zinc-200 leading-relaxed list-decimal pl-5 space-y-1 marker:text-brand-text">
              {isIOS() ? (
                <>
                  <li>Open iPhone <b>Settings</b> → <b>Notifications</b>.</li>
                  <li>Tap <b>Brophy</b> and turn on <b>Allow Notifications</b>.</li>
                  <li>Come back and reopen the app.</li>
                </>
              ) : (
                <>
                  <li>Tap the lock / settings icon next to the web address (or the app's Site settings).</li>
                  <li>Set <b>Notifications</b> to <b>Allow</b>.</li>
                  <li>Reopen the app.</li>
                </>
              )}
            </ol>
          </>
        ) : (
          <p className="text-[15px] text-zinc-300 leading-snug">Get team chat, game reports, schedule changes and reminders the moment they happen. Tap below, then tap <b>Allow</b>.</p>
        )}
        {err && <p className="text-[13px] text-red-400 font-medium">{err}</p>}
        {!iosNeedsInstall && perm !== "denied" && (
          <button onClick={allow} disabled={busy} className={`${BTN_PRIMARY} w-full`}>
            {busy ? "Turning on…" : "Turn on notifications"}
          </button>
        )}
        <button onClick={hide} className="w-full min-h-[44px] rounded-xl text-[15px] font-semibold text-zinc-300 hover:text-white">Not now</button>
      </div>
    </div>
  );
};

export const PushPrompt = ({ user }) => {
  const [perm, setPerm] = useState(() => (pushEnabledOnThisDevice() ? "granted" : currentPermission() === "denied" ? "denied" : "default"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem("pushPromptHidden") === "1"; } catch { return false; } });
  if (perm === "granted" || hidden) return null;
  const iosNeedsInstall = isIOS() && !isStandalone();
  if (!iosNeedsInstall && !notificationsSupported()) return null;
  const enable = async () => {
    setErr(""); setBusy(true);
    try { await enablePushNotifications(user.uid); setPerm("granted"); toast("Notifications on for this phone.", "success"); } catch (e) { setErr(e.message || "Couldn't enable notifications."); } finally { setBusy(false); }
  };
  const hide = () => { setHidden(true); try { sessionStorage.setItem("pushPromptHidden", "1"); } catch { /* private mode */ } };
  return (
    <section className="bg-ink-850 rounded-2xl pl-4 pr-3 py-3 border border-line">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-brand/20 flex items-center justify-center flex-shrink-0">
          <Bell className="w-[18px] h-[18px] text-brand-text" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold text-white">Turn on notifications</div>
          <div className="text-[13px] text-zinc-400 leading-snug">
            {iosNeedsInstall
              ? "On iPhone, add the app to your Home Screen first, then open it from that icon."
              : perm === "denied"
                ? "Blocked on this phone. Allow notifications for this site in your settings, then reopen the app."
                : "Chat, game reports, schedule changes and reminders — right away."}
          </div>
          {err && <div className="text-[13px] text-red-400 font-medium mt-0.5">{err}</div>}
        </div>
        {!iosNeedsInstall && perm !== "denied" && (
          <button onClick={enable} disabled={busy} className="press min-h-[44px] text-[13px] font-semibold px-4 rounded-xl bg-brand text-white flex-shrink-0 disabled:opacity-50">
            {busy ? "…" : "Turn on"}
          </button>
        )}
        <button onClick={hide} aria-label="Not now" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-zinc-400 flex-shrink-0"><X className="w-4 h-4" /></button>
      </div>
      {iosNeedsInstall && (
        <ol className="mt-2 ml-[52px] text-[13px] text-zinc-300 leading-relaxed list-decimal pl-4 marker:text-zinc-500">
          <li>Tap the <b>Share</b> button in Safari (square with an arrow).</li>
          <li>Choose <b>Add to Home Screen</b>.</li>
          <li>Open Brophy Soccer from the new icon, come back here and tap <b>Turn on</b>.</li>
        </ol>
      )}
    </section>
  );
};

export const PlayerTodayPage = ({ user, events = [], announcements = [], checkin, setCheckin, submitWellness, wellnessLoggedToday, myWellness = null, loggedToday, waterCups = 0, setWaterCups, documents = [], signDocument, onOpenTrain, onOpenSchedule, practices = [], activeTeamId, todayQuote, addQuote, nutritionTarget, nutritionTotals = { cal: 0, protein: 0 }, profilePrompt, onOpenProfile, onUploadPhoto , hub = null}) => {
  const promptTs = profilePrompt?.requestedAt;
  // Compared on every render: the prompt's timestamp arrives after the first
  // paint, so a value read once at mount would never match.
  const [profileDismissed, setProfileDismissed] = useState("");
  let seenTs = profileDismissed;
  if (!seenTs) { try { seenTs = localStorage.getItem("profilePromptSeen") || ""; } catch { seenTs = ""; } }
  const showProfilePrompt = promptTs && seenTs !== String(promptTs);
  const dismissProfile = () => { try { localStorage.setItem("profilePromptSeen", promptTs); } catch { /* ignore */ } setProfileDismissed(String(promptTs)); };
  // Face-photo nudge: players only, until a photo exists. Dismiss hides it
  // for this visit only (plain state, no localStorage), so it comes back on
  // the next visit until the player adds a photo.
  const [photoDismissed, setPhotoDismissed] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoAdded, setPhotoAdded] = useState("");
  const [photoErr, setPhotoErr] = useState("");
  const photoInputRef = useRef(null);
  const showPhotoNudge = user.role === "player" && !user.photoURL && !photoAdded && !photoDismissed;
  const handlePhotoFile = async (file) => {
    if (!file || !onUploadPhoto) return;
    setPhotoBusy(true);
    setPhotoErr("");
    try { const url = await onUploadPhoto(file); if (url) setPhotoAdded(url); }
    catch (e) { setPhotoErr(e.message || "Couldn't add photo. Try again."); }
    finally { setPhotoBusy(false); }
  };
  const [wellnessOpen, setWellnessOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const todayStr = teamDateKey();
  const todays = events.filter((e) => e.date === todayStr).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  // The next thing today that hasn't ended yet (else the last one).
  const nowHM = new Date().toLocaleTimeString("en-GB", { timeZone: "America/Phoenix", hour: "2-digit", minute: "2-digit" });
  const hero = todays.find((e) => (e.end || e.start || "24:00") > nowHM) || todays[todays.length - 1];
  const laterToday = todays.filter((e) => e !== hero);
  const upcoming = !hero ? [...events].filter((e) => (e.date || "") > todayStr).sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))[0] : null;
  const sortedAnnouncements = [...announcements].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  const WATER_GOAL = WATER_CUPS_GOAL;
  const setMetric = (k, v) => { setCheckin({ ...checkin, [k]: v }); setSaved(false); };
  const submit = async () => {
    if (!checkin.energy || !checkin.soreness || !checkin.tiredness) return;
    try { await submitWellness(checkin); setSaved(true); setTimeout(() => setWellnessOpen(false), 800); }
    catch (e) { toast("Couldn't submit — " + (e.message || "")); }
  };
  // The player's own verdict for today (from their submitted doc, if any).
  const myVerdict = myWellness ? (myWellness.verdict || readinessFor(myWellness)) : null;
  const myVerdictStyle = myVerdict ? VERDICTS[myVerdict] : null;
  const firstName = (user.name || "").split(" ")[0];
  const teamName = getTeam(activeTeamId).name;
  const heroPlan = hero?.practiceId ? practices.find((p) => p.id === hero.practiceId) : null;

  return (
    <div className="px-4 pt-5 pb-6 space-y-6">
      {hub ? (
        <div>
          <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-brand-text">{new Date().toLocaleDateString("en-US", { weekday: "long", timeZone: TEAM_TZ })} / {teamName}{hub.jersey ? ` • #${hub.jersey}` : ""}</p>
          <h2 className="font-display text-[40px] leading-none text-white mt-1.5">{firstName ? `Hey, ${firstName}.` : "Hey."}</h2>
        </div>
      ) : <PageGreeting lead="Hey," name={firstName} teamName={teamName} />}

      {showPhotoNudge && (
        <div className="relative rounded-2xl bg-ink-850 border border-brand/40 p-3.5 pl-4 pr-12">
          {/* Wraps the button under the text on narrow phones (320 px). */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand/20 flex items-center justify-center flex-shrink-0">
              <Camera className="w-[18px] h-[18px] text-brand-text" />
            </div>
            <div className="flex-1 min-w-[150px]">
              <div className="text-[15px] font-semibold text-white">Add your face photo</div>
              <div className="text-[13px] text-zinc-400 leading-snug">So your coach can put you on the game day roster.</div>
            </div>
            <button onClick={() => photoInputRef.current?.click()} disabled={photoBusy} className="press min-h-[44px] px-4 rounded-xl bg-brand text-[13px] font-semibold text-white flex-shrink-0 disabled:opacity-50">{photoBusy ? "Adding…" : "Add photo"}</button>
            <button onClick={() => setPhotoDismissed(true)} className="absolute top-1.5 right-1.5 w-11 h-11 flex items-center justify-center text-zinc-400 hover:text-white" aria-label="Not now"><X className="w-[18px] h-[18px]" /></button>
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePhotoFile(f); }} />
          </div>
          {photoErr && <p className="text-[13px] text-red-400 leading-snug mt-2">{photoErr}</p>}
        </div>
      )}

      {showProfilePrompt && (
        <div className="rounded-2xl bg-ink-850 border border-brand/40 p-3.5 pl-4 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-semibold text-white">Update your info</div>
            <div className="text-[13px] text-zinc-400 leading-snug">Your coach asked everyone to confirm their name.</div>
          </div>
          <button onClick={() => { onOpenProfile?.(); dismissProfile(); }} className="press min-h-[44px] px-4 rounded-xl bg-brand text-[13px] font-semibold text-white flex-shrink-0">Update now</button>
          <button onClick={dismissProfile} aria-label="Dismiss" className="w-11 h-11 -mr-2 flex items-center justify-center text-zinc-400 hover:text-white flex-shrink-0"><X className="w-[18px] h-[18px]" /></button>
        </div>
      )}

      {/* HERO — today's session (Player Hub: the next event, any day) */}
      {hub ? hub.upNext : <section>
        <SectionHeader title="Today" />
        {hero ? (
          <EventHero ev={hero} plan={heroPlan} onClick={onOpenSchedule} />
        ) : (
          <div className="rounded-2xl border border-line bg-ink-850 p-5">
            <p className="font-display text-[28px] text-white">No session today</p>
            <p className="text-[15px] text-zinc-400 mt-1">Rest up.</p>
            {upcoming && <p className="text-[13px] text-zinc-300 mt-3 pt-3 border-t border-line">Next: <span className="font-semibold text-white">{upcoming.title}</span> · {new Date(upcoming.date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</p>}
          </div>
        )}
        {hero && hero.teamId && !hero.isPrivate && (
          <div className="mt-3 bg-ink-850 rounded-2xl p-3 border border-line"><RsvpButtons ev={hero} user={user} /></div>
        )}
        {laterToday.length > 0 && (
          <p className="text-[13px] text-zinc-400 mt-3 px-1">Also today: <span className="text-zinc-200">{laterToday.map((e) => `${e.title}${e.start ? ` ${formatHourTime(e.start)}` : ""}`).join(" · ")}</span></p>
        )}
      </section>}
      {hub?.event && hub.event.teamId && !hub.event.isPrivate && (
        <div className="-mt-3 bg-ink-850 rounded-2xl p-3 border border-line"><RsvpButtons ev={hub.event} user={user} /></div>
      )}

      {/* WELLNESS CHECK-IN — the main daily action. Three quick 1–5 taps
          (high = ready to go) and a decisive verdict back: Ready / Modified /
          Rest. The coach sees it live on their wellness list. */}
      <section className="rounded-2xl p-4 border" style={wellnessLoggedToday && myVerdictStyle ? { backgroundColor: myVerdictStyle.bg, borderColor: `${myVerdictStyle.color}55` } : { backgroundColor: "#141417", borderColor: "rgba(255,255,255,0.14)" }}>
        <button
          onClick={() => {
            // Opening a logged check-in starts from today's answers.
            if (wellnessLoggedToday && !wellnessOpen) { setCheckin({ energy: myWellness?.energy || 0, soreness: myWellness?.soreness || 0, tiredness: myWellness?.tiredness || 0 }); setSaved(false); }
            setWellnessOpen((o) => !o);
          }}
          aria-expanded={!wellnessLoggedToday || wellnessOpen}
          className="w-full min-h-[44px] flex items-center gap-3 text-left">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${wellnessLoggedToday && myVerdictStyle ? "" : "bg-brand/20"}`} style={wellnessLoggedToday && myVerdictStyle ? { backgroundColor: myVerdictStyle.color } : undefined}>
            {wellnessLoggedToday ? <Check className="w-5 h-5 text-ink-950" strokeWidth={2.5} /> : <Activity className="w-5 h-5 text-brand-text" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display text-[22px] text-white">Wellness check-in</div>
            {wellnessLoggedToday && myVerdict ? (
              <div className="text-[13px] text-zinc-300 leading-snug mt-0.5">
                <span className="font-semibold" style={{ color: myVerdictStyle.color }}>{myVerdict}</span> — {myVerdictStyle.hint} · <span className="tabular-nums">E{myWellness.energy} S{myWellness.soreness} T{myWellness.tiredness}</span>
              </div>
            ) : (
              <div className="text-[13px] text-zinc-400 mt-0.5">How are you feeling today? Takes 30 seconds.</div>
            )}
          </div>
          {wellnessLoggedToday ? (
            <span className="px-3 py-2 rounded-xl text-[13px] font-semibold bg-ink-800 border border-line-strong text-zinc-200 flex-shrink-0">{wellnessOpen ? "Close" : "Update"}</span>
          ) : (
            wellnessOpen ? <ChevronUp className="w-[18px] h-[18px] text-zinc-400 flex-shrink-0" /> : <ChevronDown className="w-[18px] h-[18px] text-zinc-400 flex-shrink-0" />
          )}
        </button>
        {(!wellnessLoggedToday || wellnessOpen) && (
          <div className="mt-4 space-y-4">
            {saved && <span className="text-[13px] font-semibold flex items-center gap-1 text-emerald-400"><Check className="w-4 h-4" /> Sent</span>}
            <div><div className="text-[14px] font-semibold text-zinc-200 mb-2">Energy</div><Scale value={checkin.energy} onChange={(v) => setMetric("energy", v)} lowLabel="Wiped out" highLabel="Full tank" /></div>
            <div><div className="text-[14px] font-semibold text-zinc-200 mb-2">Soreness</div><Scale value={checkin.soreness} onChange={(v) => setMetric("soreness", v)} lowLabel="Very sore" highLabel="Feeling great" /></div>
            <div><div className="text-[14px] font-semibold text-zinc-200 mb-2">Tiredness</div><Scale value={checkin.tiredness} onChange={(v) => setMetric("tiredness", v)} lowLabel="Exhausted" highLabel="Fresh" /></div>
            <button onClick={submit} disabled={!checkin.energy || !checkin.soreness || !checkin.tiredness} className={`${BTN_PRIMARY} w-full`}>Log wellness</button>
          </div>
        )}
      </section>

      {hub?.afterCheckin}

      {/* NEWS — coach announcements, pinned first */}
      <section>
        <SectionHeader title={hub ? "Team updates" : "News"} />
        {isLoading(announcements) ? <LoadingNote /> : sortedAnnouncements.length === 0 ? (
          <EmptyState>No news from your coach yet.</EmptyState>
        ) : (
          <ul className="rounded-2xl bg-ink-850 border border-line divide-y divide-line">
            {sortedAnnouncements.map((a) => (
              <li key={a.id} className="p-4 flex items-start gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${a.pinned ? "bg-brand/20" : "bg-ink-800 border border-line"}`}>{a.pinned ? <Pin className="w-4 h-4 text-brand-text" /> : <Bell className="w-4 h-4 text-zinc-400" />}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-white leading-snug">{a.title}</div>
                  {a.body && <div className="text-[14px] text-zinc-300 leading-snug mt-1">{a.body}</div>}
                  <div className="text-[12px] text-zinc-500 mt-1.5">{a.pinned ? "Pinned · " : ""}{formatAgo(a.createdAt)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Quote of the day — kept small and unobtrusive below News */}
      <QuoteOfDay quote={todayQuote} isAdmin={false} addQuote={addQuote} colors={COLORS} />

      {/* Documents to sign */}
      <DocumentsSection user={user} documents={documents} isAdmin={false} onSign={signDocument} />

      {/* CHECKLIST — daily habits with completion ticks (secondary, kept low) */}
      <section>
        <SectionHeader title="Your day" />
        <div className="space-y-2">
          {nutritionTarget && (nutritionTarget.protein > 0 || nutritionTarget.cal > 0) ? (
            <ChecklistRow
              done={nutritionTarget.protein > 0 ? nutritionTotals.protein >= nutritionTarget.protein : nutritionTotals.cal >= nutritionTarget.cal}
              icon={Apple}
              label="Nutrition target"
              sub={[nutritionTarget.protein > 0 ? `Protein ${Math.round(nutritionTotals.protein)}/${nutritionTarget.protein}g` : null, nutritionTarget.cal > 0 ? `${Math.round(nutritionTotals.cal)}/${nutritionTarget.cal} kcal` : null].filter(Boolean).join(" · ")}
              onClick={() => onOpenTrain("nutrition")}
            />
          ) : (
            <ChecklistRow done={loggedToday} icon={Apple} label={loggedToday ? "Meals logged" : "Log your meals"} sub={loggedToday ? "Nice work" : "Open nutrition"} onClick={() => onOpenTrain("nutrition")} />
          )}
          <ChecklistRow done={waterCups >= WATER_GOAL} icon={Droplet} accent="#38bdf8" label={`Water · ${waterCups}/${WATER_GOAL} cups`} sub={waterCups >= WATER_GOAL ? "Goal reached" : "Tap to add a cup"} onClick={() => setWaterCups(waterCups + 1)} onMinus={waterCups > 0 ? () => setWaterCups(waterCups - 1) : undefined} />
        </div>
      </section>
    </div>
  );
};

// Date · team line plus the display greeting at the top of Home.
export const PageGreeting = ({ lead, name, teamName }) => (
  <div>
    <p className="text-[13px] font-medium text-zinc-400">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: TEAM_TZ })} · <span className="text-brand-text">{teamName}</span></p>
    <h2 className="font-display text-[40px] text-white mt-1.5">{lead} <span className="text-brand-text">{name}.</span></h2>
  </div>
);

// "4:30 PM" → ["4:30", "PM"] so the hour can be set big and the period small.
const splitHourTime = (hhmm) => {
  const t = formatHourTime(hhmm);
  const m = /^(.*) (AM|PM)$/.exec(t);
  return m ? [m[1], m[2]] : [t, ""];
};

// Game-day hero: the session that matters right now. Night-red wash with a
// diagonal slash (DESIGN.md allows the gradient on Home's top card only),
// start time in big display type, then the title (opponent for games).
export const EventHero = ({ ev, chip = null, date = "", plan = null, onClick = null }) => {
  const Tag = onClick ? "button" : "div";
  const [hm, ap] = ev.start ? splitHourTime(ev.start) : ["", ""];
  return (
    <Tag onClick={onClick || undefined} className={`relative block w-full overflow-hidden text-left rounded-2xl border border-brand/50 animate-rise-in ${onClick ? "press" : ""}`} style={{ background: "linear-gradient(140deg, #5c0000 0%, #2a0306 50%, #141417 100%)" }}>
      <span aria-hidden="true" className="absolute -right-10 top-0 bottom-0 w-24 bg-brand-bright/10 -skew-x-[18deg]" />
      <span aria-hidden="true" className="absolute right-20 top-0 bottom-0 w-[2px] bg-brand-bright/50 -skew-x-[18deg]" />
      <div className="relative p-5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-white text-[12px] font-semibold">{chip || ev.type || "Session"}</span>
          {date && <span className="text-[13px] font-medium text-white/75">{date}</span>}
        </div>
        {hm && (
          <div className="mt-4 flex items-baseline gap-1.5 text-white flex-wrap">
            <span className="font-display text-[64px] tabular-nums">{hm}</span>
            <span className="font-display text-[24px] text-white/80">{ap}</span>
            {ev.end && <span className="ml-1.5 text-[14px] font-medium text-white/70">to {formatHourTime(ev.end)}</span>}
          </div>
        )}
        <h4 className={`font-display text-white ${hm ? "text-[30px] mt-2" : "text-[40px] mt-4"} ${onClick ? "pr-8" : ""}`}>{ev.title}</h4>
        {ev.location && <div className="mt-2.5 flex items-center gap-1.5 text-[14px] text-white/80"><MapPin className="w-4 h-4 flex-shrink-0" aria-hidden="true" /><span className="min-w-0">{ev.location}</span></div>}
        {plan && <div className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium px-3 py-1.5 rounded-full bg-black/30 border border-white/10 text-white"><ClipboardList className="w-4 h-4" aria-hidden="true" />{plan.name || "Practice plan"}{(plan.blocks || []).length ? ` · ${(plan.blocks || []).length} drills` : ""}</div>}
        {onClick && <ChevronRight className="absolute right-4 bottom-5 w-5 h-5 text-white/60" aria-hidden="true" />}
      </div>
    </Tag>
  );
};

// hide: card ids to leave out (players find Videos and Documents in Team).
export const TrainHub = ({ onPick, info = {}, children, hide = [] }) => {
  const cards = [
    ["gym", "Workouts", Dumbbell, "Your lifts & exercises"],
    ["touches", "Ball work", Footprints, "Touch drills to do on your own"],
    ["nutrition", "Nutrition", Apple, "Meals, recipes & water"],
    ["videos", "Videos", Video, "Film, drills & guides"],
    ["library", "Documents", FileText, "Playbooks, forms & plans"],
  ];
  return (
    <div className="px-4 pt-5 pb-6 space-y-3">
      {children}
      {cards.filter(([id]) => !hide.includes(id)).map(([id, label, Icon, sub]) => (
        <button key={id} onClick={() => onPick(id)} className="press w-full bg-ink-850 rounded-2xl p-4 border border-line hover:bg-ink-800 flex items-center gap-4 text-left">
          <div className="w-12 h-12 rounded-xl bg-brand/20 flex items-center justify-center flex-shrink-0"><Icon className="w-[22px] h-[22px] text-brand-text" /></div>
          <div className="flex-1 min-w-0">
            <div className="font-display text-[26px] text-white">{label}</div>
            <div className="text-[13px] text-zinc-400 mt-1">{sub}</div>
            {info[id] && <div className="text-[13px] font-semibold text-brand-text mt-0.5">{info[id]}</div>}
          </div>
          <ChevronRight className="w-5 h-5 text-zinc-500" />
        </button>
      ))}
    </div>
  );
};

/* ─── HOME ─── */
// Coach Home. (Players get PlayerTodayPage — this component is only mounted
// for coaches; see the tab router in TeamHubRolesApp.)
// hideGreeting: the Coach Hub Today screen already shows the day and squad.
export const HomePage = ({ hideGreeting = false, user, practices = [], announcements = [], events = [], wellness: wellnessAll = [], wellnessHistory = [], wellnessLoading = false, invites = [], groups = [], addGroup, updateGroupMembers, deleteGroup, allUsers = [], pushNotifications = [], addPushNotification, deletePushNotification, sendPushNotificationNow, activeTeamId, todayQuote, addQuote }) => {
  const nameByEmail = useMemo(() => Object.fromEntries((allUsers || []).filter((u) => u.email).map((u) => [u.email, u.name])), [allUsers]);
  const uidByEmail = useMemo(() => Object.fromEntries((allUsers || []).filter((u) => u.email).map((u) => [u.email.toLowerCase(), u.id])), [allUsers]);
  const emailByUid = useMemo(() => Object.fromEntries((allUsers || []).filter((u) => u.email).map((u) => [u.id, u.email])), [allUsers]);
  const nameByUid = useMemo(() => Object.fromEntries((allUsers || []).map((u) => [u.id, u.name || ""])), [allUsers]);
  // Unique players on the team: signed-up players plus invited emails that
  // haven't signed up yet (coaches excluded) — one denominator everywhere.
  const playersTotal = useMemo(() => {
    const keys = new Set();
    (allUsers || []).filter((u) => u.role === "player").forEach((u) => keys.add((u.email || u.id).toLowerCase()));
    (invites || []).filter((i) => !i.role || i.role === "player").forEach((i) => keys.add((i.email || i.id).toLowerCase()));
    return keys.size;
  }, [allUsers, invites]);
  // Team managers can check in too, but the dashboard counts players only
  // (so "Logged 24/23" can't happen).
  const nonPlayerUids = useMemo(() => new Set((allUsers || []).filter((u) => u.role && u.role !== "player").map((u) => u.id)), [allUsers]);
  const wellness = useMemo(() => wellnessAll.filter((w) => !nonPlayerUids.has(w.uid || w.id)), [wellnessAll, nonPlayerUids]);
  const teamPeople = useMemo(() => teamPeopleOf(invites, allUsers), [invites, allUsers]);
  const [openPlayer, setOpenPlayer] = useState(null);
  const [showPlayers, setShowPlayers] = useState(false);
  const [annOpen, setAnnOpen] = useState(false);
  const [pushModalOpen, setPushModalOpen] = useState(false);
  const [showGroups, setShowGroups] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [openGroupId, setOpenGroupId] = useState(null);
  const isAdmin = user.role === "admin";


  // "Now" refreshes every minute so the next-event card doesn't go stale.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const nextEvent = useMemo(() => {
    return [...events]
      .filter((e) => (zonedDate(e.date, e.start || "00:00")?.getTime() ?? 0) >= nowMs)
      .sort((a, b) => ((a.date || "") + (a.start || "")).localeCompare((b.date || "") + (b.start || "")))[0];
  }, [events, nowMs]);

  const sorted = [...announcements].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));


  const avg = (k) => (wellness.length ? wellness.reduce((s, w) => s + w[k], 0) / wellness.length : 0);
  const bars = (value, color) => (
    <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="flex-1 h-1.5 rounded-full" style={{ backgroundColor: n <= value ? color : "#26262b" }} />)}</div>
  );
  const METRICS = [["energy", "Energy", "#34d399"], ["soreness", "Soreness", "#e0202f"], ["tiredness", "Tiredness", "#e4e4e7"]];

  const greeting = hideGreeting ? null : <PageGreeting lead="Welcome," name={(user.name || "Coach").split(" ")[0]} teamName={getTeam(activeTeamId).name} />;

  // Today first: today's session (with its practice plan + drill count) —
  // otherwise the next upcoming event. This is the big card at the top.
  const todayStr = teamDateKey();
  const todays = [...events].filter((e) => e.date === todayStr).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  // The next session today that hasn't ended yet (else the last one), the
  // same pick as the player's Today card.
  const nowHM = new Date(nowMs).toLocaleTimeString("en-GB", { timeZone: TEAM_TZ, hour: "2-digit", minute: "2-digit" });
  const hero = todays.find((e) => (e.end || e.start || "24:00") > nowHM) || todays[todays.length - 1] || null;
  const heroPlan = hero?.practiceId ? practices.find((pl) => pl.id === hero.practiceId) : null;
  const heroDate = (ev) => new Date(ev.date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const todaySection = (
    <section>
      <SectionHeader title="Today" />
      {hero ? (
        <EventHero ev={hero} date={heroDate(hero)} plan={heroPlan} />
      ) : nextEvent ? (
        <EventHero ev={nextEvent} chip="Next up" date={heroDate(nextEvent)} />
      ) : <EmptyState>No upcoming events.</EmptyState>}
    </section>
  );

  const announcementsSection = (
    <section>
      <button onClick={() => setAnnOpen(!annOpen)} aria-expanded={annOpen} className="w-full min-h-[44px] flex items-center justify-between gap-3 mb-1">
        <h3 className="font-display text-[22px] text-white">Announcements <span className="ml-1 text-zinc-500 tabular-nums">{announcements.length}</span></h3>
        {annOpen ? <ChevronUp className="w-5 h-5 text-zinc-400" /> : <ChevronDown className="w-5 h-5 text-zinc-400" />}
      </button>
      {annOpen && (<>
      <ul className="rounded-2xl bg-ink-850 border border-line divide-y divide-line">
        {sorted.map((a) => (
          <li key={a.id} className="p-4">
            <div className="flex items-center gap-2 mb-1">{a.pinned && <Pin className="w-3.5 h-3.5 flex-shrink-0 text-brand-text" />}<h4 className="font-semibold text-white text-[15px]">{a.title}</h4></div>
            <p className="text-[14px] text-zinc-300 leading-snug">{a.body}</p><span className="text-[12px] text-zinc-500">{formatAgo(a.createdAt)}</span>
          </li>
        ))}
      </ul>
      {isAdmin && <p className="text-[13px] text-zinc-400 px-1 pt-2">Post or edit announcements from the Coach tab → Announcements.</p>}
      </>)}
    </section>
  );

  const wellnessSorted = useMemo(
    () => [...wellness].sort((a, b) => (VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict]) || ((a.avg || 0) - (b.avg || 0))),
    [wellness],
  );
  const restCount = wellness.filter((w) => w.verdict === "Rest").length;
  const modifiedCount = wellness.filter((w) => w.verdict === "Modified").length;

  const playersSection = (
    <section>
      <SectionHeader title="Players" />
      <button
        onClick={() => setShowPlayers(!showPlayers)}
        className="press w-full text-left rounded-2xl p-4 mb-3 border border-line bg-ink-850 hover:bg-ink-800 transition-colors"
        aria-expanded={showPlayers}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <h4 className="font-semibold text-[15px] text-white">Team readiness</h4>
          <span className="text-[13px] text-zinc-400 text-right">{wellness.length} checked in today{restCount > 0 ? <span className="text-red-400"> · {restCount} rest</span> : ""}{modifiedCount > 0 ? <span className="text-amber-300"> · {modifiedCount} modified</span> : ""}</span>
        </div>
        <div className="grid grid-cols-3 gap-4">
          {METRICS.map(([k, lbl, color]) => (
            <div key={k}>
              <div className="font-display text-[34px] text-white tabular-nums">{wellness.length ? avg(k).toFixed(1) : "—"}<span className="font-sans not-italic font-medium normal-case text-[13px] text-zinc-500 ml-0.5">/5</span></div>
              <div className="text-[13px] text-zinc-400 mt-1 mb-2">{lbl}</div>
              {bars(Math.round(avg(k)), color)}
            </div>
          ))}
        </div>
        <div className="mt-4 pt-3 border-t border-line flex items-center justify-between">
          <span className="text-[14px] font-semibold text-brand-text">
            {showPlayers ? "Hide players" : `View ${wellness.length} player${wellness.length === 1 ? "" : "s"}`}
          </span>
          {showPlayers ? <ChevronUp className="w-[18px] h-[18px] text-zinc-400" /> : <ChevronDown className="w-[18px] h-[18px] text-zinc-400" />}
        </div>
      </button>
      {showPlayers && (
      <ul className="space-y-2">
        {wellness.length === 0 && (wellnessLoading ? <LoadingNote /> : <EmptyState>No check-ins yet today.</EmptyState>)}
        {wellnessSorted.map((w) => {
          const vStyle = VERDICTS[w.verdict] || VERDICTS.Modified;
          const rowKey = w.uid || w.id || w.name;
          const open = openPlayer === rowKey;
          return (
            <li key={rowKey} className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
              <button onClick={() => setOpenPlayer(open ? null : rowKey)} aria-expanded={open} className="w-full min-h-[56px] px-3 py-2.5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full flex items-center justify-center text-[12px] font-bold flex-shrink-0 border" style={{ backgroundColor: vStyle.bg, color: vStyle.color, borderColor: `${vStyle.color}55` }}>{w.initials}</div>
                <div className="flex-1 text-left min-w-0">
                  <div className="text-[15px] font-semibold text-white flex items-center gap-2">{w.name}<span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: vStyle.bg, color: vStyle.color }}>{w.verdict}</span></div>
                  <div className="text-[13px] text-zinc-400 tabular-nums">Energy {w.energy} · Soreness {w.soreness} · Tired {w.tiredness} · {w.time}</div>
                </div>
                {open ? <ChevronUp className="w-[18px] h-[18px] text-zinc-400" /> : <ChevronDown className="w-[18px] h-[18px] text-zinc-400" />}
              </button>
              {open && (
                <div className="px-3 pb-3 space-y-2.5 border-t border-line pt-3">
                  {METRICS.map(([k, lbl, color]) => (
                    <div key={k}><div className="flex justify-between text-[13px] text-zinc-300 mb-1"><span>{lbl}</span><span className="tabular-nums">{w[k]}/5</span></div>{bars(w[k], color)}</div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      )}
    </section>
  );

  // Wellness compliance — who does the daily check-in and who doesn't.
  // Doesn't-log group first so non-loggers are obvious at a glance;
  // invited players who haven't signed up yet sit apart (they can't log).
  const compliance = useMemo(
    () => buildWellnessCompliance({
      players: (allUsers || []).filter((u) => u.role === "player"),
      invites,
      checkins: wellnessHistory,
      today: teamDateKey(),
    }),
    [allUsers, invites, wellnessHistory],
  );
  const [showNonLoggers, setShowNonLoggers] = useState(false);
  const lastLoggedLabel = (r) => {
    if (!r.signedUp) return "Not signed up yet";
    if (r.neverLogged) return "Never logged";
    if (r.loggedToday) return "Logged today";
    const d = new Date(r.lastLogged + "T00:00:00");
    return `Last: ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  };
  const complianceRow = (r) => (
    <li key={r.uid || r.email} className="flex items-center gap-3 py-3">
      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-[12px] font-bold flex-shrink-0 ${r.loggedToday ? "bg-emerald-500/15 text-emerald-400" : r.signedUp ? "bg-brand/20 text-brand-text" : "bg-ink-800 text-zinc-400 border border-line"}`}>
        {r.initials}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-semibold text-white truncate">{r.name}</div>
        <div className={`text-[13px] ${r.loggedToday ? "text-emerald-400" : r.signedUp ? "text-brand-text" : "text-zinc-400"}`}>
          {lastLoggedLabel(r)}
        </div>
      </div>
      {r.signedUp && (
        <div className="text-right flex-shrink-0">
          <div className="text-[14px] font-semibold text-white tabular-nums">{r.days7}/7 · {r.days14}/14</div>
          <div className="text-[12px] text-zinc-400">days logged</div>
        </div>
      )}
      {r.loggedToday
        ? <Check className="w-[18px] h-[18px] flex-shrink-0 text-emerald-400" />
        : <X className={`w-[18px] h-[18px] flex-shrink-0 ${r.signedUp ? "text-brand-text" : "text-zinc-500"}`} />}
    </li>
  );
  const complianceGroup = (title, rows, color) => rows.length > 0 && (
    <div>
      <div className="pt-4 pb-1 text-[13px] font-semibold" style={{ color }}>
        {title} · {rows.length}
      </div>
      <ul className="divide-y divide-line">{rows.map(complianceRow)}</ul>
    </div>
  );
  // Tap the LOGGED card → who the missing ones are today.
  const nonLoggersSheet = showNonLoggers && (
    <Sheet title={`Didn't log today · ${compliance.notToday.length + compliance.notSignedUp.length}`} onClose={() => setShowNonLoggers(false)}>
        <p className="text-[13px] text-zinc-400 mb-1">{getTeam(activeTeamId).name} wellness check-in · <span className="tabular-nums">{compliance.loggedTodayCount}/{compliance.total + compliance.notSignedUp.length}</span> logged</p>
        {compliance.notToday.length === 0 && compliance.notSignedUp.length === 0
          ? (wellnessLoading ? <div className="pt-2"><LoadingNote /></div> : <EmptyState className="mt-3">Everyone logged today.</EmptyState>)
          : (
            <div>
              {compliance.notToday.length > 0 && <ul className="divide-y divide-line">{compliance.notToday.map(complianceRow)}</ul>}
              {complianceGroup("Not signed up yet", compliance.notSignedUp, "#a1a1aa")}
            </div>
          )}
    </Sheet>
  );

  const notificationsSection = <PushPrompt user={user} />;

  const groupsSection = (() => {
    if (!isAdmin) return null;
    const createGroup = async () => {
      if (!newGroupName.trim()) return;
      try { await addGroup(newGroupName); setNewGroupName(""); } catch (e) { toast("Couldn't create — " + e.message); }
    };
    const toggleMember = (group, uid) => {
      const set = new Set(group.memberUids || []);
      if (set.has(uid)) set.delete(uid); else set.add(uid);
      // Store the uid once the player has signed in; drop any legacy email
      // key for the same player so membership isn't double-counted.
      const email = emailByUid[uid];
      if (email) { set.delete(email); set.delete(email.toLowerCase()); }
      updateGroupMembers(group.id, [...set]).catch(reportError("Couldn't update the group"));
    };
    return (
      <section>
        <button onClick={() => setShowGroups(!showGroups)} aria-expanded={showGroups} className="w-full min-h-[44px] flex items-center justify-between gap-3 mb-1">
          <h3 className="font-display text-[22px] text-white">Groups <span className="ml-1 text-zinc-500 tabular-nums">{groups?.length || 0}</span></h3>
          {showGroups ? <ChevronUp className="w-5 h-5 text-zinc-400" /> : <ChevronDown className="w-5 h-5 text-zinc-400" />}
        </button>
        {showGroups && (
          <div className="space-y-2">
            <div className="bg-ink-850 rounded-2xl p-3 border border-line space-y-2">
              <div className="flex gap-2">
                <input value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && createGroup()} placeholder="Group name (e.g. Forwards, Captains)" aria-label="Group name" className={`${INPUT} flex-1 min-w-0`} />
                <button onClick={createGroup} className={`${BTN_SECONDARY} flex-shrink-0`}>Add</button>
              </div>
              <p className="text-[13px] text-zinc-400 leading-snug px-1">
                Create groups to send events to subsets of the roster — e.g. only Forwards see a position-specific film session. Players see only events addressed to them or to a group they belong to.
              </p>
            </div>

            {(!groups || groups.length === 0) ? (
              <EmptyState>No groups yet. Name one above to start.</EmptyState>
            ) : groups.map((g) => {
              const open = openGroupId === g.id;
              const members = new Set(g.memberUids || []);
              return (
                <div key={g.id} className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
                  <button onClick={() => setOpenGroupId(open ? null : g.id)} aria-expanded={open} className="w-full min-h-[56px] px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex-1 text-left">
                      <div className="text-[15px] font-semibold text-white">{g.name}</div>
                      <div className="text-[13px] text-zinc-400">{members.size} member{members.size === 1 ? "" : "s"}</div>
                    </div>
                    {open ? <ChevronUp className="w-[18px] h-[18px] text-zinc-400" /> : <ChevronDown className="w-[18px] h-[18px] text-zinc-400" />}
                  </button>
                  {open && (
                    <div className="px-3 pb-3 border-t border-line pt-2 space-y-2">
                      {teamPeople.length === 0 ? (
                        <p className="text-[13px] text-zinc-400">Add roster players first, then come back to assign them.</p>
                      ) : (
                        <ul className="max-h-56 overflow-y-auto divide-y divide-line">
                          {/* Everyone on the team: roster invites AND people
                              who joined by invite link (no invite doc). Keyed
                              by uid once they've signed in, else by email. */}
                          {teamPeople.map((p) => {
                            const uid = uidByEmail[p.email];
                            const memberKey = uid || p.email;
                            const isMember = members.has(memberKey) || members.has(p.email);
                            const label = (uid && nameByUid[uid]) || p.email;
                            return (
                              <li key={p.email}>
                                <button onClick={() => toggleMember(g, memberKey)} aria-pressed={isMember} className="w-full min-h-[44px] flex items-center gap-2 py-1.5 text-left">
                                  <span className="flex-1 min-w-0">
                                    <span className="block text-[14px] font-semibold text-zinc-100 truncate">{label}</span>
                                    {label !== p.email && <span className="block text-[12px] text-zinc-400 truncate">{p.email}</span>}
                                  </span>
                                  <span className={`text-[12px] font-semibold w-12 text-center py-1 rounded-full flex-shrink-0 ${isMember ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" : "text-zinc-400 bg-ink-800 border border-line"}`}>{isMember ? "In" : "Out"}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <button onClick={() => { if (confirm(`Delete group "${g.name}"?`)) deleteGroup(g.id).catch(reportError("Couldn't delete the group")); }} className="w-full min-h-[44px] text-[13px] font-semibold text-red-400 border border-red-500/30 rounded-xl hover:bg-red-500/10">Delete group</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  })();

  // Coaches don't see who logged meals (players' choice), so this card is
  // off: it could only ever read 0.
  const nutritionComplianceSection = null;


  // Custom push notifications — the coach's way to reach the team directly
  // (send now, schedule, or set a recurring reminder). The full composer
  // lives in PushNotificationModal; this is just the entry point.
  const queuedPushCount = (pushNotifications || []).filter((n) => n.status === "scheduled").length;
  const pushSection = (
    <section>
      <button
        onClick={() => setPushModalOpen(true)}
        className="press w-full bg-ink-850 rounded-2xl p-4 border border-line hover:bg-ink-800 flex items-center gap-3 text-left"
      >
        <div className="w-10 h-10 rounded-xl bg-brand/20 flex items-center justify-center flex-shrink-0">
          <Bell className="w-[18px] h-[18px] text-brand-text" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold text-white">Send notification</div>
          <div className="text-[13px] text-zinc-400 leading-snug">{queuedPushCount > 0 ? `${queuedPushCount} scheduled · tap to compose or manage` : "Push a message to the team, a group, or specific players"}</div>
        </div>
        <ChevronRight className="w-5 h-5 text-zinc-500 flex-shrink-0" />
      </button>
    </section>
  );

  // Compact at-a-glance dashboard so the coach gets the key numbers without
  // scrolling; the full management sections sit collapsed below.
  const readyCount = wellness.length - restCount - modifiedCount;
  const dashStats = [
    ["Ready", wellness.length ? readyCount : "—", wellness.length ? `/${wellness.length}` : ""],
    ["Logged", wellness.length, `/${playersTotal}`],
    ["Players", playersTotal, ""],
  ];
  const coachDashboard = (
    <div className="grid grid-cols-3 gap-2">
      {dashStats.map(([label, value, sub]) => {
        const card = (
          <>
            <div className="font-display text-[38px] text-white tabular-nums">{value}<span className="font-sans not-italic normal-case font-medium text-[13px] text-zinc-500 ml-0.5">{sub}</span></div>
            <div className="text-[13px] text-zinc-400 mt-1.5">{label}</div>
          </>
        );
        // LOGGED taps through to today's non-loggers — who the missing
        // ones in e.g. 22/28 are.
        return label === "Logged" ? (
          <button key={label} onClick={() => setShowNonLoggers(true)} className="press bg-ink-850 rounded-2xl p-3 pt-4 border border-brand/40 hover:bg-ink-800 text-left" aria-label="See who didn't log wellness today">
            {card}
            <div className="text-[12px] font-semibold mt-1 text-brand-text flex items-center gap-0.5">Who's missing <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /></div>
          </button>
        ) : (
          <div key={label} className="bg-ink-850 rounded-2xl p-3 pt-4 border border-line">{card}</div>
        );
      })}
    </div>
  );

  // Sessions this coach has been delegated to run (assigned on the calendar),
  // surfaced with the head coach's plan + notes so they know what to deliver.
  const todayKey = teamDateKey();
  const myRuns = (events || [])
    .filter((e) => e.runByUid === user.uid && (e.date || "") >= todayKey)
    .sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")))
    .slice(0, 3);
  const youRunningSection = myRuns.length ? (
    <section className="space-y-2">
      <SectionHeader title="You're running" className="!mb-1" />
      {myRuns.map((e) => {
        const plan = e.practiceId ? practices.find((pl) => pl.id === e.practiceId) : null;
        return (
          <div key={e.id} className="relative bg-ink-850 rounded-2xl p-4 pl-5 border border-line overflow-hidden">
            <span className="absolute left-0 top-0 bottom-0 w-1 bg-brand-bright" aria-hidden="true" />
            <div className="flex items-center gap-2 flex-wrap mb-1.5">
              <span className="text-[12px] font-semibold px-2.5 py-0.5 rounded-full bg-ink-800 border border-line text-zinc-200">{e.type || "Session"}</span>
              <span className="text-[13px] font-semibold text-zinc-200 flex items-center gap-1 tabular-nums"><Clock className="w-3.5 h-3.5 text-zinc-400" />{formatHourTime(e.start)}–{formatHourTime(e.end)}</span>
              <span className="text-[13px] text-zinc-400">{new Date(e.date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
            </div>
            <h4 className="font-display text-[22px] text-white">{e.title}</h4>
            {e.location && <p className="text-[13px] text-zinc-400 mt-1 flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{e.location}</p>}
            {e.coachNotes && <p className="text-[14px] text-zinc-300 mt-3 bg-ink-800 border border-line rounded-xl p-3 whitespace-pre-wrap">{e.coachNotes}</p>}
            {plan && (
              <div className="mt-3">
                <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Plan · {plan.name || "Practice"}</div>
                <ul className="space-y-1.5">
                  {(plan.blocks || []).map((b, i) => (
                    <li key={i} className="text-[14px] text-zinc-200 flex items-start gap-2">
                      <span className="text-zinc-500 font-semibold tabular-nums w-4 text-right">{i + 1}.</span>
                      <span className="flex-1"><span className="font-semibold">{b.name}</span>{b.dur ? ` · ${b.dur}` : ""}{b.notes ? <span className="text-zinc-400"> — {b.notes}</span> : ""}</span>
                    </li>
                  ))}
                  {!(plan.blocks || []).length && <li className="text-[13px] text-zinc-400">No drills in this plan yet.</li>}
                </ul>
              </div>
            )}
            {!plan && e.practiceId && <p className="text-[13px] text-zinc-400 mt-2">Plan unavailable.</p>}
          </div>
        );
      })}
    </section>
  ) : null;

  // Coaches only read the team's readiness (playersSection above). They
  // never log wellness themselves, so the check-in card is players only.
  // It stays in the non-admin branch below and in PlayerTodayPage.
  return (
    <div className="px-4 pt-5 pb-6 space-y-6">
      {greeting}
      {notificationsSection}
      {todaySection}
      {youRunningSection}{coachDashboard}{playersSection}{announcementsSection}<QuoteOfDay quote={todayQuote} isAdmin={isAdmin} addQuote={addQuote} colors={COLORS} />{pushSection}{groupsSection}{nutritionComplianceSection}
      {nonLoggersSheet}
      {pushModalOpen && (
        <PushNotificationModal
          pushNotifications={pushNotifications}
          onAdd={addPushNotification}
          onDelete={deletePushNotification}
          onSendNow={sendPushNotificationNow}
          groups={groups}
          roster={teamPeople}
          nameByEmail={nameByEmail}
          onClose={() => setPushModalOpen(false)}
        />
      )}
    </div>
  );
};
