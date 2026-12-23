// Split out of TeamHubRoles.jsx (F81). Area: shared.
// Every top-level declaration here is exported for the other app modules.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Activity, MessageCircle, AlertCircle, ArrowRight, Check, CornerDownRight, Crosshair, Dumbbell, ExternalLink, Flag, Flame, Footprints, Goal, Info, LayoutGrid, Lock, Mail, RefreshCw, Repeat, ScanLine, Shield, Shuffle, Snowflake, Star, StretchHorizontal, Swords, Target, Video, Wind, X, Zap } from "lucide-react";
import { GoogleAuthProvider, sendSignInLinkToEmail, signInWithPopup, signOut } from "firebase/auth";
import { writeBatch } from "firebase/firestore";
import { auth, db, storage } from "../firebase";
import { deleteObject, ref as storageRef, uploadBytes } from "firebase/storage";
import { disablePushOnThisDevice } from "../lib/notifications";
import { toast } from "../lib/toast";
import { TEAM_TZ, teamDateKeyOf } from "../lib/dates";







// F33: delete a replaced file from Storage (a path or a download URL). Best
// effort: if it's someone else's file or already gone, nothing happens.
export const deleteStorageFile = (pathOrUrl) => {
  if (!pathOrUrl) return;
  try { deleteObject(storageRef(storage, pathOrUrl)).catch(() => {}); } catch { /* bad path */ }
};



// Turn a `visibleTo` audience ({ groupIds, uids|emails }) into the flat
// `audienceKeys` array we store on each doc so security rules can enforce
// visibility server-side. Empty audience = everyone (['*']). Groups are
// expanded to their members' keys at write time; re-run when a group's
// membership changes. A custom audience that resolves to nobody yields a
// key that matches no real user (admin-only), never '*'.
export const audienceKeyFor = (x) => (String(x).includes("@") ? "email:" + x : "uid:" + x);
// Everyone on the team, one per email: roster invites plus signed-in accounts
// (coaches, invite-link joiners, team managers), with the account's role when
// they've signed in. The single list for person pickers and counts.
export const teamPeopleOf = (invites = [], allUsers = []) => {
  const m = new Map();
  for (const inv of invites || []) {
    const e = (inv.email || inv.id || "").toLowerCase();
    if (e.includes("@")) m.set(e, { email: e, role: inv.role || "player" });
  }
  for (const u of allUsers || []) {
    const e = (u.email || "").toLowerCase();
    if (e) m.set(e, { email: e, role: u.role || "player" });
  }
  return [...m.values()];
};
// Is this account inside an audience (["*"] = everyone)?
export const inAudienceKeys = (keys, u) => {
  if (!Array.isArray(keys) || !keys.length || keys.includes("*")) return true;
  return keys.includes("uid:" + u.id) || (!!u.email && keys.includes("email:" + u.email.toLowerCase()));
};
// "Published to players" on a practice plan. Plans made before the switch
// did anything (no publishSet) stay visible, as they always were; once a
// coach sets the switch, or creates a new plan, the switch decides.
export const planPublished = (p) => !!p && (!!p.published || !p.publishSet);

export const audienceKeysFor = (visibleTo, groupsList = []) => {
  const v = visibleTo || {};
  const direct = [...(v.uids || []), ...(v.emails || [])];
  const groupIds = v.groupIds || [];
  if (direct.length === 0 && groupIds.length === 0) return ["*"];
  const keys = new Set(direct.map(audienceKeyFor));
  groupIds.forEach((gid) => {
    const g = (groupsList || []).find((x) => x.id === gid);
    (g?.memberUids || []).forEach((m) => keys.add(audienceKeyFor(m)));
  });
  return keys.size ? Array.from(keys) : ["uid:__none__"];
};








// Sign out, first removing THIS device's push token so a shared phone stops
// receiving the previous user's notifications.
export const signOutUser = async (uid) => {
  try { await disablePushOnThisDevice(uid); } catch { /* offline — still sign out */ }
  await signOut(auth);
};

// Error reporter for fire-and-forget actions (delete, pin, rate…): a failed
// write must never look like it worked. Replaces the old `.catch(() => {})`.
export const reportError = (what = "That didn't save") => (e) => {
  console.error(what, e);
  toast(`${what} — ${e?.code === "permission-denied" ? "you don't have permission." : (e?.message || "try again.")}`);
};

// Unique-ish file stamp for upload paths.
export const uploadStamp = () => Date.now();

// Batched writes in chunks (Firestore allows at most 500 ops per batch).
export const commitInChunks = async (items, apply, size = 450) => {
  for (let i = 0; i < items.length; i += size) {
    const batch = writeBatch(db);
    items.slice(i, i + size).forEach((it) => apply(batch, it));
    await batch.commit();
  }
};





















/* ══════════════════════════════════════════════════════════════════════════
   TeamHubRoles — the whole Brophy app in one component tree. It's large, so
   use this map (search for the ALL-CAPS section markers below) to jump around.
   Reusable logic and data now live in sibling folders, imported above:
     lib/     — pure helpers + integrations (lifting engine, usda, exercises,
                exerciseSearch, openfoodfacts, notifications, toast)
     hooks/   — React data hooks (useAuth, useCollection)
     data/    — seed content (recipeSeed = 120 recipes, liftSeed = prehab starter set: bands-only hips / groin / ankles)

   SECTION MAP (grep the marker to jump):
     AUTH + TIME HELPERS ....... login/error + date utilities
     THEME / COLORS ............ COLORS, DEFAULT_NUTRITION_CATEGORIES, seeds
     HOME ...................... coach dashboard + player "Today" + wellness,
                                 push notifications, documents/e-sign
     CALENDAR .................. events
     VIDEOS .................... categorized video library
     NUTRITION ................. recipes (meal category → food-type sub), food
                                 log, targets, USDA/barcode/photo logging
     PRACTICE .................. drill library, practices, programs
     CHAT ...................... pins, threads, polls, reactions, read receipts
     GYM ....................... exercise library (+ starter lifts), My/Team
                                 workouts, WorkoutDetail (lifting engine)
     SETTINGS MODAL ............ profile + notification prefs
     MAIN ...................... App root: Firestore wiring + tab router
   ══════════════════════════════════════════════════════════════════════════ */

/* ──────────────────────────────────────────────
   AUTH + TIME HELPERS
   ────────────────────────────────────────────── */
export const prettyAuthError = (e) => {
  switch (e?.code) {
    case "auth/invalid-email": return "That email doesn't look right.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found": return "Email or password is incorrect.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request": return "Sign-in cancelled.";
    case "auth/network-request-failed": return "Network issue — try again.";
    case "auth/too-many-requests": return "Too many tries. Wait a minute.";
    default: return e?.message || "Sign in failed.";
  }
};

// YouTube start offsets: "90", "90s", "1m30s", "1h2m3s" → seconds.
export const parseYouTubeStart = (t) => {
  if (!t) return null;
  if (/^\d+s?$/.test(t)) return parseInt(t, 10) || null;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) || null;
};
// Embedded players get a sandbox (scripts + same-origin are needed by
// YouTube/Vimeo/Instagram players; no top navigation, no forms).
export const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox";

export const toEmbedUrl = (url) => {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtube.com" || host === "m.youtube.com") {
      const v = u.searchParams.get("v");
      if (v) {
        const start = parseYouTubeStart(u.searchParams.get("t") || u.searchParams.get("start"));
        return `https://www.youtube.com/embed/${v}${start ? `?start=${start}` : ""}`;
      }
      if (u.pathname.startsWith("/embed/")) return url;
      // /shorts/<id> and /live/<id>
      const shortMatch = u.pathname.match(/^\/(?:shorts|live)\/([^/?]+)/);
      if (shortMatch) return `https://www.youtube.com/embed/${shortMatch[1]}`;
    }
    if (host === "youtu.be") {
      const v = u.pathname.replace(/^\//, "");
      if (v) {
        const start = parseYouTubeStart(u.searchParams.get("t"));
        return `https://www.youtube.com/embed/${v}${start ? `?start=${start}` : ""}`;
      }
    }
    if (host === "vimeo.com") {
      const id = u.pathname.split("/").filter(Boolean)[0];
      if (/^\d+$/.test(id)) return `https://player.vimeo.com/video/${id}`;
    }
    // Instagram posts / reels / IGTV — embed the public post via /embed. Reels
    // usually show a thumbnail that plays on tap; private posts won't embed.
    if (host === "instagram.com" || host === "instagr.am") {
      const m = u.pathname.match(/^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([^/?]+)/);
      if (m) {
        const type = m[1] === "reels" ? "reel" : m[1];
        return `https://www.instagram.com/${type}/${m[2]}/embed`;
      }
    }
  } catch { /* not a parseable URL */ }
  return null;
};

export const formatAgo = (ts) => {
  if (!ts) return "just now";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export const formatTime = (ts) => {
  if (!ts) return "now";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

// HTML time inputs store as "HH:MM" (24-hour). Convert to "h:MM AM/PM".
export const formatHourTime = (hhmm) => {
  if (!hhmm) return "";
  const [hStr, mStr] = String(hhmm).split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${hour12}:${(mStr || "00").padStart(2, "0")} ${period}`;
};

// Daily water guide (8-oz cups) for the nutrition hero and the Today
// checklist. Active teens training in Arizona heat need ~10-12+ cups on
// training days, plus more during/after hot sessions, so the default is 12.
// There is no team-wide calorie/protein target — each player sets their own
// daily goal if they want one (see MyNutritionGoalSection).
export const WATER_CUPS_GOAL = 12;
export const HYDRATION_TIP = "Aim for pale-yellow pee. Add 2–3 cups per hour of practice in the heat, and drink before you're thirsty.";

export const mealBucket = (ts) => {
  if (!ts) return "Today";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "Today";
  // Hour on the team clock, like every other "today" in the app.
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TZ, hour: "numeric", hourCycle: "h23" }).format(d)) % 24;
  if (h < 12) return "Morning";
  if (h < 17) return "Afternoon";
  return "Evening";
};

// Consecutive days (counting back from today) with at least one log entry.
export const computeStreak = (entries) => {
  if (!entries?.length) return 0;
  const days = new Set();
  entries.forEach((e) => { if (e.createdAt) days.add(formatDayKey(e.createdAt)); });
  let streak = 0;
  const cursor = new Date();
  // Nothing logged yet today: the streak still stands until the day is over.
  if (!days.has(formatDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  for (let i = 0; i < 365; i++) {
    if (days.has(formatDayKey(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else break;
  }
  return streak;
};

// Local YYYY-MM-DD used as a grouping key for date dividers.
// Team-clock (America/Phoenix) YYYY-MM-DD — see lib/dates.js.
export const formatDayKey = (ts) => teamDateKeyOf(ts);

// Day divider label, on the team clock so it matches formatDayKey (a phone
// set to another zone used to label tonight's messages "TOMORROW"-ish days).
export const formatDateHeader = (ts) => {
  const keyToUTC = (k) => { const [y, m, dd] = k.split("-").map(Number); return Date.UTC(y, m - 1, dd); };
  const key = teamDateKeyOf(ts);
  const diffDays = Math.round((keyToUTC(teamDateKeyOf(null)) - keyToUTC(key)) / 86400000);
  const noon = new Date(keyToUTC(key) + 12 * 3600000);
  if (diffDays === 0) return "TODAY";
  if (diffDays === 1) return "YESTERDAY";
  if (diffDays > 1 && diffDays < 7) return noon.toLocaleDateString([], { weekday: "long", timeZone: "UTC" }).toUpperCase();
  return noon.toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" }).toUpperCase();
};

/* ──────────────────────────────────────────────
   THEME
   ────────────────────────────────────────────── */
// Brophy College Preparatory (Broncos) — Classic Brophy (Option A, §11).
// Primary red #980000 sampled from brophyprep.org's header (Nov 2026);
// accent red #A6192E is the site's own --brophy-red CSS variable.
// accentSoft / bg are pale red tints DERIVED from #980000 (not from the site).
// CTAs use `primary` (red + white text). `accent` is for badges + decorative.
// Stable empty object (a fresh {} each render would re-run memos).
export const EMPTY_OBJ = Object.freeze({});

// Staff = anyone who is not a player: team coaches ("admin"), the program
// admin ("orgAdmin") and drill builders. People lists use this so staff are
// never shown or counted as players.
export const STAFF_ROLES = new Set(["admin", "orgAdmin", "drillBuilder"]);
export const isStaffRole = (role) => STAFF_ROLES.has(role);
export const staffLabel = (role) => (role === "orgAdmin" ? "Admin" : role === "drillBuilder" ? "Builder" : role === "admin" ? "Coach" : role === "statistician" ? "Statistician" : "Player");
// Roles a roster entry can be set to (program admin only).
export const ROSTER_ROLES = [["player", "Player"], ["admin", "Coach"], ["statistician", "Statistician"]];

export const COLORS = {
  primary: "#980000",     // Brophy Red (site header)
  accent: "#A6192E",      // Brophy red (site --brophy-red variable)
  accentSoft: "rgba(152,0,0,0.18)", // red-tinted backgrounds on dark (DESIGN.md)
  success: "#00B27A",
  bg: "#070708",          // page background (ink-950); dark everywhere since 2.0.1
  border: "rgba(255,255,255,0.08)",
  textSecondary: "#a1a1aa",
};
// Production domain (decided 2026-11-08, §11).
export const APP_DOMAIN = "BrophySoccer.forgedreams.ai";
export const TOUR_SEEN_KEY = "teamhub_tour_seen_v1";
// Sub-pages of the Train hub (also valid ?tab= deep links).
export const TRAIN_VIEWS = ["gym", "touches", "nutrition", "videos", "library"];

// Toast host — renders transient messages dispatched via toast(). Rendered once
// at the app root; aria-live so screen readers announce them.
export const Toaster = () => {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const onToast = (e) => {
      const t = e.detail;
      setItems((cur) => [...cur, t]);
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), 4000);
    };
    window.addEventListener("teamhub-toast", onToast);
    return () => window.removeEventListener("teamhub-toast", onToast);
  }, []);
  if (!items.length) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 z-[100] w-full max-w-sm px-3 space-y-2" style={{ top: "calc(12px + env(safe-area-inset-top))" }} aria-live="polite" aria-atomic="false">
      {items.map((t) => {
        const Icon = t.type === "success" ? Check : t.type === "info" ? Info : AlertCircle;
        const tone = t.type === "success" ? "text-emerald-400" : t.type === "info" ? "text-brand-text" : "text-red-400";
        return (
          <div key={t.id} role="status" className="animate-rise-in rounded-xl px-4 py-3 text-[14px] leading-snug font-medium text-white bg-ink-800 border border-line-strong flex items-start gap-2.5">
            <Icon className={`w-[18px] h-[18px] mt-px flex-shrink-0 ${tone}`} aria-hidden="true" />
            <span className="flex-1">{t.message}</span>
          </div>
        );
      })}
    </div>
  );
};

/* ──────────────────────────────────────────────
   SEED DATA  (real app → Firestore)
   ────────────────────────────────────────────── */
// Starts clean for Brophy — no sample announcements; coaches post real ones.
export const VIDEO_CATS = ["Film", "Breathing", "Stretching", "Mobility", "Strength", "Cooldown"];
export const CAT_ICON = { Film: Video, Breathing: Wind, Stretching: StretchHorizontal, Mobility: Activity, Strength: Dumbbell, Cooldown: Snowflake };

// Drill library categories — Brophy's 18 tactical topics, in session-flow
// order: warm up, technique, passing, staples, possessions, attacking,
// then the rest. Coaches can also add their own from the drill form; those
// show in the filter once a drill uses them, but they are not part of this
// built-in list.
export const DRILL_CATS = ["Warm up games", "Technique Drills", "Passing patterns", "Passing patterns to finish", "Staple Drills", "Possession in the middle third", "Possession in the final third", "Transitions to the final third", "Switching the point of attack", "Crossing", "Finishing", "Playing from back", "Transitions to the middle third", "Pressing when losing the ball", "Getting into shapes", "Line of confrontation", "Set pieces", "Full Practices"];
export const DRILL_CAT_ICON = {
  "Playing from back": Shield, "Transitions to the middle third": ArrowRight, "Possession in the middle third": Repeat,
  "Transitions to the final third": Zap, "Possession in the final third": Target, "Switching the point of attack": Shuffle,
  "Crossing": CornerDownRight, "Finishing": Crosshair, "Passing patterns": Footprints, "Passing patterns to finish": Goal,
  "Warm up games": Flame, "Pressing when losing the ball": Swords, "Getting into shapes": LayoutGrid,
  "Line of confrontation": ScanLine, "Set pieces": Flag,
  "Technique Drills": Activity, "Staple Drills": Star,
};
// Session phases — suggested tags on the drill form (how Anthony runs practices).
export const DRILL_PHASES = ["Warmup", "Team game", "Small rondo", "Bigger rondo / passing pattern", "Possession game", "Play / structured play", "Finishing pattern", "Passing pattern"];
export const CSV_TEMPLATE = "name,category,calories,protein,carbs,fat,prep\nGreek Yogurt Power Bowl,Breakfast,390,28,45,10,5 min\nGame-Day Pasta,Pre-Game,620,24,98,12,25 min";

export const splitCSVLine = (line) => {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') q = !q;
    else if (ch === "," && !q) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim().replace(/^"|"$/g, ""));
};
export const parseRecipeCSV = (text) => {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const first = lines[0].toLowerCase();
  const hasHeader = first.includes("name") || first.includes("category") || first.includes("calorie");
  const rows = hasHeader ? lines.slice(1) : lines;
  return rows.map((line) => {
    const c = splitCSVLine(line);
    return { name: c[0] || "", cat: c[1] || "Other", cal: Number(c[2]) || 0, p: Number(c[3]) || 0, c: Number(c[4]) || 0, f: Number(c[5]) || 0, prep: c[6] || "—" };
  }).filter((r) => r.name);
};
export const EVENT_STYLE = {
  Practice: "bg-orange-500/20 text-orange-300", Game: "bg-brand/25 text-brand-text",
  Strength: "bg-purple-500/20 text-purple-300", Recovery: "bg-emerald-500/20 text-emerald-300",
  Meeting: "bg-blue-500/20 text-blue-300",
};
export const FEELINGS = ["Sluggish", "OK", "Good", "Energized"];

/* ──────────────────────────────────────────────
   LOGIN  (Email link / passwordless + Google)
   ────────────────────────────────────────────── */
export const EMAIL_FOR_SIGNIN_KEY = "emailForSignIn";

// ── Shared building blocks (DESIGN.md) ───────────────────────────────────
// Class strings for the three button kinds and text inputs, so every screen
// draws them the same way. One primary (red) button per view.
export const BTN_PRIMARY = "press min-h-[48px] px-5 rounded-xl bg-brand text-white text-[15px] font-semibold flex items-center justify-center gap-2 hover:bg-[#a30000] active:bg-brand-deep disabled:opacity-50 disabled:pointer-events-none";
export const BTN_SECONDARY = "press min-h-[48px] px-5 rounded-xl bg-ink-800 border border-line-strong text-white text-[15px] font-semibold flex items-center justify-center gap-2 hover:bg-ink-700 disabled:opacity-50 disabled:pointer-events-none";
export const BTN_GHOST = "min-h-[44px] px-4 rounded-xl text-[14px] font-semibold text-zinc-300 hover:text-white disabled:opacity-40";
export const INPUT = "w-full min-h-[48px] bg-ink-800 border border-line-strong rounded-xl px-4 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright focus:border-transparent disabled:opacity-60";

// Section title on a page: tall slanted capitals, optional count and a
// right-side action (a button or link).
export const SectionHeader = ({ title, count = null, action = null, className = "" }) => (
  <div className={`flex items-end justify-between gap-3 mb-3 ${className}`}>
    <h3 className="font-display text-[22px] text-white">
      {title}{count != null && <span className="ml-2 text-zinc-500 tabular-nums">{count}</span>}
    </h3>
    {action}
  </div>
);

// Empty list: one plain sentence, plus the action that fills it if any.
export const EmptyState = ({ children, action = null, className = "" }) => (
  <div className={`rounded-2xl border border-dashed border-line-strong px-4 py-5 text-center ${className}`}>
    <p className="text-[14px] text-zinc-400 leading-snug">{children}</p>
    {action && <div className="mt-3 flex justify-center">{action}</div>}
  </div>
);

// Bottom sheet: slides up, grab handle (drag it down to close on phones),
// title in display type, scrolls inside, clears the home indicator.
// Escape closes the top-most sheet only (sheets can stack). On wider
// screens it sits centered as a dialog.
export const Sheet = ({ title, onClose, children, footer = null, closeLabel = "Close", z = "z-[70]" }) => {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll("[data-sheet]");
      if (all[all.length - 1] === ref.current) close.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // Drag-to-close on the handle.
  const [startY, setStartY] = useState(null);
  const [dy, setDy] = useState(0);
  const onDown = (e) => { setStartY(e.clientY); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* old browser */ } };
  const onMove = (e) => { if (startY != null) setDy(Math.max(0, e.clientY - startY)); };
  const onUp = () => { const d = dy; setStartY(null); setDy(0); if (d > 90) onClose?.(); };
  const dragging = startY != null;
  return (
    <div ref={ref} data-sheet className={`fixed inset-0 ${z} flex items-end sm:items-center justify-center`} onClick={onClose}>
      <div className="absolute inset-0 bg-black/65 animate-fade-in" aria-hidden="true" />
      <div className="relative w-full max-w-md sm:p-4 animate-sheet-up">
        <div
          role="dialog" aria-modal="true" aria-label={title}
          onClick={(e) => e.stopPropagation()}
          className="bg-ink-900 border-t border-x sm:border border-line-strong rounded-t-2xl sm:rounded-2xl max-h-[88vh] flex flex-col"
          style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dragging ? "none" : "transform 220ms cubic-bezier(0.32, 0.72, 0, 1)" }}
        >
          <div className="sm:hidden h-6 flex items-center justify-center touch-none cursor-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-hidden="true">
            <span className="w-10 h-1 rounded-full bg-ink-600" />
          </div>
          <div className="flex items-center justify-between gap-3 px-4 pb-3 sm:pt-4">
            <h3 className="font-display text-[26px] text-white min-w-0 pt-1">{title}</h3>
            <button onClick={onClose} aria-label={closeLabel} className="press w-11 h-11 -mr-1.5 shrink-0 rounded-full bg-ink-800 border border-line text-zinc-300 hover:text-white flex items-center justify-center"><X className="w-[18px] h-[18px]" /></button>
          </div>
          <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 ${footer ? "pb-4" : "pb-[calc(16px+env(safe-area-inset-bottom))]"}`}>{children}</div>
          {footer && <div className="border-t border-line px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">{footer}</div>}
        </div>
      </div>
    </div>
  );
};

// Pre-sign-in backdrop: night black with a deep red wash and red diagonal
// slashes, the way the team intro ends. No photos.
export const BrandBackdrop = ({ children }) => (
  <div className="min-h-screen min-h-dvh relative overflow-hidden bg-ink-950 text-white">
    <div className="absolute inset-0" aria-hidden="true" style={{ background: "radial-gradient(90% 60% at 12% 30%, rgba(92,0,0,0.55) 0%, rgba(92,0,0,0) 70%), linear-gradient(180deg, #1a0205 0%, #0b0b0c 55%, #070708 100%)" }} />
    <div className="absolute top-0 bottom-0 -right-24 w-48 bg-brand/20 -skew-x-[18deg]" aria-hidden="true" />
    <div className="absolute top-0 bottom-0 right-28 w-[3px] bg-brand-bright/70 -skew-x-[18deg]" aria-hidden="true" />
    <div className="absolute top-0 bottom-0 right-32 w-px bg-brand-bright/30 -skew-x-[18deg]" aria-hidden="true" />
    <div className="absolute left-6 right-6 h-px bg-white/10" style={{ top: "calc(env(safe-area-inset-top) + 28px)" }} aria-hidden="true" />
    <div className="relative z-10 min-h-screen min-h-dvh flex items-center justify-center px-6" style={{ paddingTop: "calc(env(safe-area-inset-top) + 48px)", paddingBottom: "calc(env(safe-area-inset-bottom) + 32px)" }}>
      {children}
    </div>
  </div>
);

// "BROPHY vs EVERYONE" lockup (sign-in only, per DESIGN.md copy rules).
export const BrandLockup = ({ compact = false }) => (
  <div className="text-center" role="img" aria-label="Brophy vs Everyone">
    <img src="/brand/logo-white.png" alt="" className={`${compact ? "w-14 h-14" : "w-16 h-16"} mx-auto mb-4 object-contain`} />
    <div className={`font-display ${compact ? "text-[clamp(44px,14vw,64px)]" : "text-[clamp(56px,19vw,88px)]"} text-white`}>Brophy</div>
    <div className="flex items-center justify-center gap-3 my-2 text-brand-bright text-[13px] font-extrabold tracking-[0.3em]" aria-hidden="true">
      <span className="w-8 h-0.5 bg-brand-bright" />VS<span className="w-8 h-0.5 bg-brand-bright" />
    </div>
    <div className={`font-display ${compact ? "text-[clamp(44px,14vw,64px)]" : "text-[clamp(56px,19vw,88px)]"} text-white`}>Everyone</div>
  </div>
);

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" className="w-[18px] h-[18px]" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

const AuthError = ({ children }) => (
  <p role="alert" className="text-red-400 text-[13px] font-medium px-1 leading-snug flex items-start gap-1.5"><AlertCircle className="w-4 h-4 mt-px flex-shrink-0" aria-hidden="true" />{children}</p>
);

export const LoginScreen = ({ externalError, clearExternalError, emailLinkPending = false, onCompleteEmailLink }) => {
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [linkSent, setLinkSent] = useState(false);

  // Auth-gate errors (e.g. "email not on roster") from useAuth win over
  // local ones; typing clears both.
  const shownErr = externalError || err;

  // Magic link opened on another device/browser: ask for the email inline
  // (the old code used a blocking window.prompt).
  const confirmEmailLink = async () => {
    const e = email.trim().toLowerCase();
    if (!e.includes("@")) { setErr("Enter the email the link was sent to."); return; }
    setErr(""); setBusy(true);
    try { await onCompleteEmailLink(e); }
    catch (ex) { setErr(prettyAuthError(ex)); }
    finally { setBusy(false); }
  };

  const sendLink = async () => {
    const e = email.trim().toLowerCase();
    if (!e.includes("@")) { setErr("Enter a valid email."); return; }
    setErr("");
    clearExternalError?.();
    setBusy(true);
    try {
      await sendSignInLinkToEmail(auth, e, {
        url: window.location.origin + "/",
        handleCodeInApp: true,
      });
      try { localStorage.setItem(EMAIL_FOR_SIGNIN_KEY, e); } catch { /* private mode: the link page asks for the email */ }
      setLinkSent(true);
    } catch (ex) {
      setErr(prettyAuthError(ex));
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setErr("");
    clearExternalError?.();
    setBusy(true);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (ex) {
      setErr(prettyAuthError(ex));
    } finally {
      setBusy(false);
    }
  };

  if (linkSent) {
    return (
      <BrandBackdrop>
        <div className="w-full max-w-sm text-center animate-rise-in">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-ink-800 border border-line-strong flex items-center justify-center mb-5">
            <Mail className="w-6 h-6 text-brand-text" aria-hidden="true" />
          </div>
          <h1 className="font-display text-[44px] text-white">Check your email</h1>
          <p className="text-zinc-300 text-[15px] mt-4 leading-relaxed">
            We sent a sign-in link to <span className="font-semibold text-white break-all">{email}</span>.<br />
            Tap the link on this device to finish signing in.
          </p>
          <button onClick={() => { setLinkSent(false); setErr(""); }} className={`${BTN_GHOST} mt-6`}>
            Use a different email
          </button>
        </div>
      </BrandBackdrop>
    );
  }

  if (emailLinkPending) {
    return (
      <BrandBackdrop>
        <div className="w-full max-w-sm space-y-3 animate-rise-in">
          <h1 className="font-display text-[44px] text-white text-center">Finish signing in</h1>
          <p className="text-zinc-300 text-[15px] text-center pb-2">Confirm the email address the sign-in link was sent to.</p>
          <input value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); clearExternalError?.(); }} onKeyDown={(e) => e.key === "Enter" && confirmEmailLink()}
            type="email" placeholder="Email" aria-label="Email" autoComplete="email" disabled={busy}
            className={INPUT} />
          {shownErr && <AuthError>{shownErr}</AuthError>}
          <button onClick={confirmEmailLink} disabled={busy} className={`${BTN_PRIMARY} w-full`}>
            {busy ? "Signing in…" : "Continue"}
          </button>
        </div>
      </BrandBackdrop>
    );
  }

  return (
    <BrandBackdrop>
      <div className="w-full max-w-sm">
        <h1 className="sr-only">Welcome to Brophy Soccer</h1>
        <BrandLockup />
        <p className="text-zinc-500 text-[12px] mt-4 text-center">{APP_DOMAIN}</p>

        <div className="space-y-3 mt-8">
          <div className="relative">
            <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-zinc-500 pointer-events-none" aria-hidden="true" />
            <input value={email} onChange={(e) => { setEmail(e.target.value); setErr(""); clearExternalError?.(); }} onKeyDown={(e) => e.key === "Enter" && sendLink()}
              type="email" placeholder="Email" aria-label="Email" autoComplete="email" disabled={busy}
              className={`${INPUT} pl-11`} />
          </div>
          {shownErr && <AuthError>{shownErr}</AuthError>}
          <button onClick={sendLink} disabled={busy} className={`${BTN_PRIMARY} w-full`}>
            {busy ? "Sending…" : <>Email me a sign-in link <ArrowRight className="w-[18px] h-[18px]" /></>}
          </button>
          <div className="flex items-center gap-3 py-1" aria-hidden="true">
            <div className="flex-1 h-px bg-white/10" />
            <span className="text-[12px] text-zinc-500">or</span>
            <div className="flex-1 h-px bg-white/10" />
          </div>
          <button onClick={google} disabled={busy} className={`${BTN_SECONDARY} w-full`}>
            <GoogleMark /> Continue with Google
          </button>
          {/iPad|iPhone|iPod/.test(navigator.userAgent) && (
            <p className="text-[12px] text-zinc-400 text-center leading-snug">On iPhone, if Google shows an error, use <span className="font-semibold text-zinc-200">Email me a sign-in link</span> above.</p>
          )}
        </div>

        <div className="mt-6 border-t border-line pt-4">
          <p className="text-zinc-400 text-[12px] leading-relaxed">
            <span className="font-semibold text-zinc-200">Players:</span> ask your coach to add your email to the team roster first, then sign in.<br />
            <span className="font-semibold text-zinc-200">Coaches:</span> add roster emails from the Coach tab after signing in.
          </p>
        </div>
      </div>
    </BrandBackdrop>
  );
};

// ── locked door for accounts with no team-app role ───────────────────────
// A signed-in account whose role is NOT one of the three team roles has no
// team-app access. Today that is the drillBuilder role: those accounts build
// drills in the standalone Drill Library site (brophy-drill-library.web.app)
// and never see team content here. NoAccessScreen renders INSTEAD of the app
// shell (see the lockedOut early return in TeamHubRolesApp); the account
// stays signed in — signing out is their choice via the button below.
// Firestore rules fail closed for these accounts anyway; this is the UX lock.
// (Role list lives in ./lib/teamRoles.js — this file only exports components.)
export const NoAccessScreen = ({ user }) => (
  <BrandBackdrop>
    <div className="w-full max-w-sm text-center animate-rise-in">
      <img src="/brand/logo-white.png" alt="Brophy College Preparatory" className="w-16 h-16 mx-auto mb-6 object-contain" />
      <div className="w-12 h-12 mx-auto mb-4 rounded-2xl bg-ink-800 border border-line-strong flex items-center justify-center">
        <Lock className="w-5 h-5 text-brand-text" aria-hidden="true" />
      </div>
      <h1 className="font-display text-[40px] text-white">Drill Library account</h1>
      <p className="text-zinc-300 text-[15px] mt-4 leading-relaxed">
        This account is set up for the Brophy Drill Library only, so it
        doesn&rsquo;t have access to the team app.
      </p>
      {user?.email ? (
        <p className="text-zinc-400 text-[13px] mt-2 break-all">Signed in as {user.email}</p>
      ) : null}
      <a href="https://brophy-drill-library.web.app" className={`${BTN_PRIMARY} w-full mt-8`}>
        Open the Drill Library <ExternalLink className="w-[18px] h-[18px]" />
      </a>
      <button onClick={() => signOut(auth)} className={`${BTN_SECONDARY} w-full mt-3`}>
        Sign out
      </button>
    </div>
  </BrandBackdrop>
);

/* ── shared bits ── */
// Text box that grows with what you type, up to `maxRows` lines (default 5),
// then scrolls inside itself so you can review everything before sending.
// `onSubmit` (chat): Enter sends on a keyboard device, Shift+Enter adds a
// line; on phones (coarse pointer) Enter adds a line and the Send button
// sends. Never sends mid-IME composition.
export const isCoarsePointer = () => {
  try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
};
export const AutoGrowTextarea = ({ value, onChange, onSubmit, minRows = 1, maxRows = 5, className = "", ...rest }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cs = window.getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 20;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    el.style.height = "auto";
    const max = line * maxRows + pad + border;
    const min = line * minRows + pad + border;
    const next = Math.max(min, Math.min(el.scrollHeight + border, max));
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight + border > max ? "auto" : "hidden";
  }, [value, minRows, maxRows]);
  const onKeyDown = (e) => {
    if (onSubmit && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !isCoarsePointer()) {
      e.preventDefault();
      onSubmit();
    }
    rest.onKeyDown?.(e);
  };
  return (
    <textarea ref={ref} rows={minRows} value={value} onChange={onChange} {...rest} onKeyDown={onKeyDown}
      className={`resize-none leading-5 ${className}`} />
  );
};
// Circular profile photo, falling back to initials on a colored tile. Used
// everywhere a person is shown (header, settings, line-up tokens).
export const Avatar = ({ photoURL, initials = "", size = 36, bg = COLORS.primary, color = "white", className = "" }) =>
  photoURL ? (
    <img src={photoURL} alt="" className={`rounded-full object-cover bg-ink-800 ${className}`} style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <div className={`rounded-full flex items-center justify-center font-bold leading-none ${className}`} style={{ width: size, height: size, backgroundColor: bg, color, fontSize: Math.round(size * 0.36) }}>{initials}</div>
  );

// Top bar on phones and tablets: crest, a red slash, the screen name in
// display type. Status (reconnecting / refreshing) and the profile photo on
// the right; the photo opens Settings.
// jersey: Player Hub players get their number (or initials) in a red jersey
// button that opens their profile instead of the photo.
// onChat: Coach Hub header shortcut to team chat, with the unread count.
export const Header = ({ title, user, onAvatarClick, refreshing = false, stale = false, jersey = null, onChat = null, chatUnread = 0 }) => (
  <header className="sticky top-0 z-30 bg-ink-900 border-b border-line px-4 h-14 flex items-center justify-between gap-3">
    <div className="flex items-center gap-2.5 min-w-0">
      <img src="/brand/logo-white.png" alt="" className="w-8 h-8 object-contain flex-shrink-0 lg:hidden" />
      <span className="w-[3px] h-6 bg-brand-bright -skew-x-[16deg] flex-shrink-0 lg:hidden" aria-hidden="true" />
      <h1 className="font-display text-[26px] text-white truncate pt-1">{title}</h1>
    </div>
    <div className="flex items-center gap-2 flex-shrink-0">
      {stale && (
        <span className="text-[12px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-full px-2.5 py-1 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" /> Reconnecting…
        </span>
      )}
      {/* Refresh and "View as player" live in the profile menu (tap the photo). */}
      {refreshing && <RefreshCw className="w-[18px] h-[18px] animate-spin text-zinc-400" aria-label="Refreshing" />}
      {onChat && (
        <button onClick={onChat} aria-label={chatUnread ? `Team chat, ${chatUnread} unread` : "Team chat"} className="press relative w-11 h-11 rounded-full flex items-center justify-center text-zinc-300 hover:text-white">
          <MessageCircle className="w-[22px] h-[22px]" aria-hidden="true" />
          {chatUnread > 0 && <span className="absolute top-1 right-0.5 text-[11px] font-bold text-white rounded-full px-1 min-w-[18px] h-[18px] flex items-center justify-center leading-none bg-brand-bright border-2 border-ink-900 tabular-nums" aria-hidden="true">{chatUnread > 99 ? "99+" : chatUnread}</span>}
        </button>
      )}
      {jersey != null ? (
        <button onClick={onAvatarClick} aria-label="Open player profile" className="press w-11 h-11 -mr-1.5 rounded-full flex items-center justify-center bg-brand border border-white/15 font-display text-[19px] text-white pt-0.5 tabular-nums">
          {jersey || user.initials || "?"}
        </button>
      ) : (
        <button onClick={onAvatarClick} aria-label="Open settings" className="press w-11 h-11 -mr-1.5 rounded-full flex items-center justify-center">
          <Avatar photoURL={user.photoURL} initials={user.initials} size={34} className="ring-1 ring-line-strong" />
        </button>
      )}
    </div>
  </header>
);

// Team switcher — shown in the app shell when the user can see more than
// one team (a coach of several teams, or the org admin). Players see only
// their own team, so they never get a switcher.
export const TeamSwitcher = ({ teams, activeTeamId, onSelect }) => (
  <div className="flex gap-1 px-3 bg-ink-900 border-b border-line overflow-x-auto no-scrollbar lg:hidden" aria-label="Team">
    {teams.map((t) => {
      const active = t.id === activeTeamId;
      return (
        <button key={t.id} onClick={() => onSelect(t.id)} aria-pressed={active} className="press flex-shrink-0 min-h-[44px] px-1 flex items-center">
          <span className={`h-8 px-4 rounded-full flex items-center font-display text-[18px] pt-0.5 ${active ? "bg-brand text-white" : "bg-ink-800 border border-line text-zinc-400"}`}>
            {t.shortName}
          </span>
        </button>
      );
    })}
  </div>
);

export const ReadOnlyHint = ({ label }) => (
  <span className="text-[12px] text-zinc-400 font-medium flex items-center gap-1"><Lock className="w-3 h-3" aria-hidden="true" /> {label}</span>
);

/* ─── Wellness readiness verdict ───
   The three wellness numbers share ONE direction: 1 = worst, 5 = ready to go
   (Energy 1 = wiped out, Soreness 1 = very sore, Tiredness 1 = exhausted).
   The verdict is decisive on purpose: average the three; avg >= 4 = Ready,
   avg >= 2.5 = Modified (take it easy), below that = Rest. Any single 1
   forces Rest no matter the average — a 1 anywhere means something is wrong.
   The verdict is stored on the wellness doc at submit time (so the coach
   list and the server can read it without recomputing) and recomputed here
   for display, so older docs without a stored verdict still render. */
export const VERDICTS = {
  // Colors read on dark: `color` for text/dots/fills (with dark text on top),
  // `bg` is the tinted card fill.
  Ready: { label: "Ready", color: "#34d399", bg: "rgba(16,185,129,0.12)", hint: "Good to go — full training." },
  Modified: { label: "Modified", color: "#fbbf24", bg: "rgba(245,158,11,0.12)", hint: "Take it easy — lighten the load." },
  Rest: { label: "Rest", color: "#f87171", bg: "rgba(239,68,68,0.12)", hint: "Rest today — something is off." },
};
export const readinessFor = (w = {}) => {
  const vals = [w.energy, w.soreness, w.tiredness].map((n) => Number(n) || 0);
  if (vals.some((n) => n === 1)) return "Rest";
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  if (avg >= 4) return "Ready";
  if (avg >= 2.5) return "Modified";
  return "Rest";
};
// Verdict rank for sorting: Rest and Modified float to the top of the coach list.
export const VERDICT_RANK = { Rest: 0, Modified: 1, Ready: 2 };
// Normalize a wellness doc to the new schema (older docs stored `feeling`
// for energy and no verdict). Cheap backward-compat for reads.
export const normalizeWellness = (w = {}) => {
  const energy = w.energy ?? w.feeling ?? 0;
  const soreness = w.soreness ?? 0;
  const tiredness = w.tiredness ?? 0;
  const norm = { ...w, energy, soreness, tiredness };
  norm.verdict = w.verdict || readinessFor(norm);
  norm.avg = (energy + soreness + tiredness) / 3;
  return norm;
};

export const Scale = ({ value, onChange, lowLabel, highLabel }) => (
  <div>
    <div className="flex gap-1.5">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value && n <= value;
        return (
          <button key={n} type="button" onClick={() => onChange(n)} className={`press flex-1 h-12 rounded-xl border transition-colors ${on ? "bg-brand border-brand-bright/40 text-white" : "bg-ink-800 border-line text-zinc-400 hover:bg-ink-700"}`} aria-label={`${n} of 5${n === 1 && lowLabel ? `, ${lowLabel}` : n === 5 && highLabel ? `, ${highLabel}` : ""}`} aria-pressed={value === n}>
            <span className="font-display text-[22px] tabular-nums">{n}</span>
          </button>
        );
      })}
    </div>
    <div className="flex justify-between mt-1.5"><span className="text-[12px] text-zinc-400">{lowLabel}</span><span className="text-[12px] text-zinc-400">{highLabel}</span></div>
  </div>
);
export const LIBRARY_MIME_BY_EXT = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", rtf: "application/rtf",
  pages: "application/vnd.apple.pages", key: "application/vnd.apple.keynote", numbers: "application/vnd.apple.numbers",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic",
};

/* ─── PRACTICE: Drill Library (Phase 1) ───────────────────────────────────
   Same structure as the Videos library: category pills + cards + detail modal
   + admin add/edit. Drills are the building blocks coaches assemble into
   practices (Phase 2) and programs (Phase 3). Categories and tags are both
   coach-extensible — type a new one and it shows up as a pill for everyone. */

// Downscale an image client-side before upload (mirrors the chat uploader).
// iPhone photos are HEIC by default, and the Image/canvas path can reject
// on them, so try the bitmap decoder first (it handles HEIC on iOS and
// respects the photo's orientation), then fall back to the Image path.
export const downscaleToBlob = (file, maxDim = 1600, quality = 0.86, type = "image/jpeg") =>
  new Promise((resolve, reject) => {
    let triedImage = false;
    const drawToBlob = (source, w, h, onFail) => {
      try {
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const dw = Math.round(w * scale);
        const dh = Math.round(h * scale);
        const canvas = document.createElement("canvas");
        canvas.width = dw; canvas.height = dh;
        canvas.getContext("2d").drawImage(source, 0, 0, dw, dh);
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else if (onFail) onFail();
          else reject(new Error("Could not shrink image"));
        }, type, quality);
      } catch (e) {
        if (onFail) onFail();
        else reject(e);
      }
    };
    const loadViaImage = () => {
      if (triedImage) { reject(new Error("Could not read image")); return; }
      triedImage = true;
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(img.src); drawToBlob(img, img.width, img.height, null); };
      img.onerror = () => reject(new Error("Could not read image"));
      img.src = URL.createObjectURL(file);
    };
    if (typeof createImageBitmap === "function") {
      createImageBitmap(file, { imageOrientation: "from-image" })
        .then((bmp) => {
          drawToBlob(bmp, bmp.width, bmp.height, () => loadViaImage());
          if (bmp.close) bmp.close();
        })
        .catch(() => loadViaImage());
    } else {
      loadViaImage();
    }
  });

// Upload a face photo: shrink it first when the browser can read it. If the
// shrink step fails (an iPhone HEIC photo can trip the canvas path), upload
// the original file instead so the photo still saves. Returns the upload
// snapshot and the Storage path.
export const uploadFacePhoto = async (pathBase, file, maxDim = 640, quality = 0.85) => {
  let blob = null;
  try { blob = await downscaleToBlob(file, maxDim, quality); } catch { /* fall back to the original file */ }
  if (blob) {
    const path = `${pathBase}.jpg`;
    const snap = await uploadBytes(storageRef(storage, path), blob, { contentType: "image/jpeg" });
    return { snap, path };
  }
  const name = file.name || "";
  const dot = name.lastIndexOf(".");
  const rawExt = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? `.${rawExt}` : ".jpg";
  const path = `${pathBase}${safeExt}`;
  const snap = await uploadBytes(storageRef(storage, path), file, { contentType: file.type || "image/jpeg" });
  return { snap, path };
};

// Swipeable, native-scroll photo carousel with dot indicators.
export const PhotoCarousel = ({ photos = [], className = "" }) => {
  const [idx, setIdx] = useState(0);
  const ref = useRef(null);
  if (!photos.length) return null;
  const onScroll = () => {
    const el = ref.current;
    if (el && el.clientWidth) setIdx(Math.round(el.scrollLeft / el.clientWidth));
  };
  return (
    <div className={`relative ${className}`}>
      <div ref={ref} onScroll={onScroll} className="flex overflow-x-auto snap-x snap-mandatory rounded-2xl bg-ink-900 [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none", aspectRatio: "4 / 3" }}>
        {photos.map((src, i) => (
          <img key={i} src={src} alt={`Photo ${i + 1}`} className="w-full h-full flex-shrink-0 snap-center object-cover" loading="lazy" />
        ))}
      </div>
      {photos.length > 1 && (
        <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
          {photos.map((_, i) => (
            <span key={i} className={`w-1.5 h-1.5 rounded-full transition-colors ${i === idx ? "bg-white" : "bg-white/40"}`} />
          ))}
        </div>
      )}
    </div>
  );
};
