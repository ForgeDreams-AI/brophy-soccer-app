import AthleteOS from "./app/AthleteOS";
import AthleteArea from "./app/AthleteArea";
import { useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { Apple, Footprints, BarChart3, Brain, Calendar as CalendarIcon, ChevronLeft, ChevronRight, ClipboardList, Dumbbell, Eye, FileText, Flag, FolderOpen, Goal, Home, Megaphone, MessageCircle, PlayCircle, Radio, Users } from "lucide-react";
import { isSignInWithEmailLink, signInWithEmailLink } from "firebase/auth";
import { addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { auth, db, storage } from "./firebase";
import { getDownloadURL, ref as storageRef, uploadBytes, uploadBytesResumable } from "firebase/storage";
import { useAuth } from "./hooks/useAuth";
import { isLoading, useAudienceCollection, useCollection, useDoc } from "./hooks/useCollection";
import { onForegroundMessage, refreshPushToken, syncAppBadge } from "./lib/notifications";
import { toast } from "./lib/toast";
import { teamDateKey, zonedDate } from "./lib/dates";
import WelcomeTour from "./WelcomeTour";
import { DEFAULT_TEAM_ID, TEAMS, TEAM_IDS, getTeam, getTeamShortName, isValidTeamId, teamDocFields } from "./data/teams";
import { useCoachPlans, useOlderPlans } from "./data/useCoachPlans";
import { useRecipes } from "./data/useRecipes";
import { useAppUpdate } from "./hooks/useAppUpdate";
import { useFirestoreResync, useFirestoreStale } from "./hooks/useFirestoreResync";
import { UpdateBanner } from "./components/UpdateUI";
import { SkelPage } from "./components/Skeleton";
import { LatestGameCard } from "./components/GameStats";
import { MyFocusCard, MyWeek, PlayerPerformancePage, PlayerProfileSheet, TeamResources, UpNextCard } from "./app/PlayerHub";
import { jerseyFor } from "./data/rosterPositions";
import { nextEvent } from "./lib/playerHub";
import { CoachToday, CoachSection, CountBadge, LiveDot } from "./app/CoachHub";
import { InsightsTab, MatchTabTop, PracticeTabTop } from "./app/CoachHubViews";
import { useCoachDev } from "./data/useCoachDev";
import { useSkillDrills } from "./data/useSkillDrills";
import BallWorkPage from "./app/BallWork";
import { coachHubEnabled } from "./lib/flags";
import { useSeasonCast } from "./components/game/Gamecast";
import { isLockedOutRole } from "./lib/teamRoles";
import { MessagesPage } from "./app/chat";
import { SIGN_CONSENT_VERSION, sha256Hex } from "./app/documents";
import { HomePage, MaxesContext, MaxesSheet, PlayerTodayPage, PushApprovalSheet, PushPrompt, TrainHub } from "./app/home";
import { NameGate, SettingsModal } from "./app/settings";
import Intro from "./components/Intro";
import { shouldPlayIntro } from "./lib/intro";
import { Avatar, COLORS, EMAIL_FOR_SIGNIN_KEY, EMPTY_OBJ, Header, LIBRARY_MIME_BY_EXT, LoginScreen, NoAccessScreen, TOUR_SEEN_KEY, TRAIN_VIEWS, TeamSwitcher, Toaster, audienceKeysFor, planPublished, teamPeopleOf, commitInChunks, deleteStorageFile, formatAgo, formatDayKey, isStaffRole, normalizeWellness, readinessFor, signOutUser, uploadFacePhoto, uploadStamp } from "./app/shared";

// Big screens load on demand (F81 code-splitting): the first screen opens
// faster, and each of these arrives the first time it's opened.
const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const CalendarPage = named(() => import("./app/calendar"), "CalendarPage");
const CoachCenterPage = named(() => import("./app/coach"), "CoachCenterPage");
const GymPage = named(() => import("./app/gym"), "GymPage");
const LibraryPage = named(() => import("./app/library"), "LibraryPage");
const VideosPage = named(() => import("./app/library"), "VideosPage");
const NutritionPage = named(() => import("./app/nutrition"), "NutritionPage");
// While a screen's code arrives: a placeholder shaped like a page.
const ScreenLoading = () => <SkelPage />;


/* ─── MAIN ─── */
export default function TeamHubRolesApp() {
  const { user, loading, error: authError, clearError } = useAuth();

  // ── Teams (Brophy: JVB + JVA + Varsity under one account) ──────────────
  // A user belongs to one or more teams (user.teamIds, user.primaryTeamId).
  // Players see only their own team; a coach sees their team(s); an orgAdmin
  // sees all three and switches between them. `activeTeamId` is the team
  // every team-scoped query and write below is filtered/stamped by.
  const myTeamIds = useMemo(() => {
    if (!user) return [];
    if (user.role === "orgAdmin") return [...TEAM_IDS];
    const ids = (user.teamIds || []).filter(isValidTeamId);
    if (ids.length) return ids;
    return [user.primaryTeamId || DEFAULT_TEAM_ID].filter(isValidTeamId);
  }, [user]);
  const isCoach = user?.role === "admin" || user?.role === "orgAdmin";
  // Locked-out accounts (today: drillBuilder — drill-library-only accounts)
  // never see the app shell: the early return below renders NoAccessScreen
  // instead, and every subscription in this component is skipped with a
  // null collection (lockedOut ? null : ...), so no team data is fetched
  // behind the lock screen. Firestore rules fail closed anyway; this is
  // the UX lock. Defined here, before the first subscription.
  const lockedOut = Boolean(user) && isLockedOutRole(user.role);
  // No subscriptions until someone is signed in (and never for a locked-out
  // role). Listening while signed out was denied by the rules, popped a
  // "Some data couldn't load" toast on the login screen, and those dead
  // listeners did not restart after sign-in.
  const noData = !user || lockedOut;
  // A per-team coach (role 'admin' only — NOT the org admin). DMs are
  // between a player and their own team's coach, so the org admin never
  // subscribes to DM threads (decision 2026-11-08).
  const isTeamCoach = user?.role === "admin";
  const visibleTeams = useMemo(() => TEAMS.filter((t) => myTeamIds.includes(t.id)), [myTeamIds]);
  const canSeeMultipleTeams = visibleTeams.length > 1;
  // The user's preferred team, persisted per device so a returning user lands
  // on the team they were viewing. `activeTeamId` is derived during render
  // (never corrected in an effect): if the saved preference isn't one of the
  // user's teams (e.g. saved before a role change), fall back to their first
  // team. Deriving during render keeps this lint-clean
  // (react-hooks/set-state-in-effect).
  const [preferredTeamId, setPreferredTeamId] = useState(() => {
    try {
      const saved = localStorage.getItem("activeTeamId");
      return isValidTeamId(saved) ? saved : null;
    } catch { return null; }
  });
  const activeTeamId = myTeamIds.includes(preferredTeamId)
    ? preferredTeamId
    : (myTeamIds[0] || DEFAULT_TEAM_ID);
  useEffect(() => {
    try { localStorage.setItem("activeTeamId", activeTeamId); } catch { /* private mode */ }
  }, [activeTeamId]);

  // One-time, idempotent seed of the `teams/{teamId}` docs (name, short name,
  // level, coachUids) for the teams this user can see. A coach may create
  // their own team's doc if it's missing; only an org admin may change one —
  // see firestore.rules. Runs once per session for coaches/admins.
  const teamsSeededRef = useRef(false);
  useEffect(() => {
    if (!user || !isCoach || teamsSeededRef.current) return;
    teamsSeededRef.current = true;
    (async () => {
      try {
        for (const t of visibleTeams) {
          const ref = doc(db, "teams", t.id);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, { ...teamDocFields(t), createdAt: serverTimestamp() });
          }
        }
      } catch {
        teamsSeededRef.current = false; // retry on a later render
      }
    })();
  }, [user, isCoach, visibleTeams]);
  // Deep link (?tab=X from a notification or shared link) picks the first tab.
  // Gym/Nutrition/Videos live under the Train hub.
  const initialTab = (() => { try { return new URLSearchParams(window.location.search).get("tab") || ""; } catch { return ""; } })();
  const [tab, setTab] = useState(() => (TRAIN_VIEWS.includes(initialTab) ? "train" : initialTab || "home"));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewAsPlayer, setPreviewAsPlayer] = useState(false);
  const [trainView, setTrainView] = useState(() => (TRAIN_VIEWS.includes(initialTab) ? initialTab : null)); // Train sub-page: gym | nutrition | videos
  // Opened from a chat link to a document / folder: { folder, docId, at }.
  // `at` re-keys the Documents page so each tap lands fresh on that spot.
  const [libraryFocus, setLibraryFocus] = useState(null);
  // Coach Center → Game Stats opened on one game (live banner / push link
  // "?tab=practice&game=<id>"). `at` re-keys Coach Center so it opens fresh.
  const [statsFocus, setStatsFocus] = useState(() => {
    try { const g = new URLSearchParams(window.location.search).get("game"); return g ? { gameId: g, at: 1 } : null; } catch { return null; }
  });
  const openGameStats = (gameId) => { setStatsFocus({ gameId, at: Date.now() }); setTab("practice"); };
  const [videoFocus, setVideoFocus] = useState(null);
  // Player Hub: Videos and Documents open inside Team ("videos" | "library").
  const [teamView, setTeamView] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  // Coach Hub: which Coach Center tool is open inside a tab ({ tool, at,
  // gameId?, planId? }); null shows the tab's own page.
  const [coachView, setCoachView] = useState(null);
  const [coachHubOn] = useState(coachHubEnabled);
  const openCoachTool = (tool, extra = {}) => setCoachView({ tool, at: Date.now(), ...extra });
  // A chat push link (?chat=<channel> or ?dm=<threadId>) opens that
  // conversation; `at` re-keys the chat page so it opens fresh.
  const chatFocusFrom = (sp) => (sp.get("chat") ? { chat: sp.get("chat"), at: Date.now() } : sp.get("dm") ? { dm: sp.get("dm"), at: Date.now() } : null);
  const [chatFocus, setChatFocus] = useState(() => { try { return chatFocusFrom(new URLSearchParams(window.location.search)); } catch { return null; } });
  // A Train link tapped in chat: documents / document folders open Train →
  // Documents, videos / video folders open Train → Videos.
  const openFromChat = (a = {}) => {
    if (a.type === "videoLink" || a.type === "videoFolder") {
      setVideoFocus({ cat: a.cat || "", subfolder: a.subfolder || "", videoId: a.type === "videoLink" ? (a.videoId || "") : "", at: Date.now() });
      setTrainView("videos");
    } else {
      setLibraryFocus({ folder: a.folder || "", docId: a.type === "doc" ? (a.docId || "") : "", at: Date.now() });
      setTrainView("library");
    }
    setTab("train");
  };
  const [showTour, setShowTour] = useState(false);
  // First-login welcome tour, once per device (localStorage). Derived during
  // render instead of set from an effect.
  const [tourSeen, setTourSeen] = useState(() => { try { return Boolean(localStorage.getItem(TOUR_SEEN_KEY)); } catch { return true; } });
  const tourOpen = showTour || (Boolean(user) && !tourSeen);
  // Offer a refresh when a newer build is deployed while the app is open.
  const { updateReady, reload } = useAppUpdate();
  // Automatic live-data recovery: re-sync Firestore whenever the app comes
  // back to the foreground, so a stream killed while the app was backgrounded
  // never leaves chat and everything else frozen. Fully automatic — the
  // header Refresh button is only a backup.
  const { resync: resyncFirestore, syncing: firestoreSyncing } = useFirestoreResync();
  const firestoreStale = useFirestoreStale();

  // First-login welcome tour. "Seen" is tracked per-device in localStorage, so
  // it auto-runs once and never nags again (no backend/rules change needed).
  // Bump the key suffix to re-show the tour to everyone after a big update.
  const closeTour = () => {
    setShowTour(false); setTourSeen(true);
    try { localStorage.setItem(TOUR_SEEN_KEY, "1"); } catch { /* private mode */ }
  };

  // Shared face-photo upload for the welcome tour and the Home nudge.
  // Same flow as Settings: downscale, store under avatars/{uid}/{ts}.jpg,
  // save photoURL + photoPath on the user's doc. Returns the URL (or null).
  // On failure it toasts and throws the same message, so the caller can
  // show the reason inline instead of failing silently.
  const uploadOwnPhoto = async (file) => {
    if (!file || !user) return null;
    try {
      const oldPath = user.photoPath;
      const { snap, path } = await uploadFacePhoto(`avatars/${user.uid}/${Date.now()}`, file, 640, 0.85);
      const url = await getDownloadURL(snap.ref);
      await updateDoc(doc(db, "users", user.uid), { photoURL: url, photoPath: path });
      if (oldPath && oldPath !== path && oldPath.startsWith(`avatars/${user.uid}/`)) deleteStorageFile(oldPath);
      toast("Photo added.");
      return url;
    } catch (e) {
      const msg = "Couldn't add photo. " + (e.message || "Try again.");
      toast(msg);
      throw new Error(msg, { cause: e });
    }
  };

  // Returning from a magic-link email: finish the sign-in. If the link was
  // opened on a different device/browser (no stored email), LoginScreen asks
  // for the email inline instead of a blocking window.prompt.
  const [emailLinkPending, setEmailLinkPending] = useState(() => {
    try { return isSignInWithEmailLink(auth, window.location.href); } catch { return false; }
  });
  const completeEmailLink = async (email) => {
    await signInWithEmailLink(auth, email.trim().toLowerCase(), window.location.href);
    try { localStorage.removeItem(EMAIL_FOR_SIGNIN_KEY); } catch { /* private mode */ }
    window.history.replaceState({}, "", "/");
    setEmailLinkPending(false);
  };
  useEffect(() => {
    if (!emailLinkPending) return;
    let email = "";
    try { email = localStorage.getItem(EMAIL_FOR_SIGNIN_KEY) || ""; } catch { /* private mode */ }
    if (!email) return; // LoginScreen shows the confirm-email form
    signInWithEmailLink(auth, email, window.location.href)
      .then(() => {
        try { localStorage.removeItem(EMAIL_FOR_SIGNIN_KEY); } catch { /* private mode */ }
        window.history.replaceState({}, "", "/");
        setEmailLinkPending(false);
      })
      .catch((e) => {
        console.error("email-link sign-in failed:", e);
        toast("Couldn't finish sign-in — " + (e.message || "link expired."));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link to the right tab when arriving via ?tab=X or notification click.
  // Workouts/Nutrition/Videos no longer have their own tabs — route those to
  // the Train hub with the matching sub-view so old links keep working.
  const routeToTab = (t) => {
    if (TRAIN_VIEWS.includes(t)) {
      setTrainView(t);
      setTab("train");
    } else {
      setTab(t);
    }
  };
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
    if ("serviceWorker" in navigator) {
      const handler = (e) => {
        if (e.data?.type === "deeplink") {
          const url = new URL(e.data.link, window.location.origin);
          const sp = new URLSearchParams(url.search);
          const t = sp.get("tab");
          if (sp.get("game")) openGameStats(sp.get("game"));
          else if (t) { if (t === "messages") setChatFocus(chatFocusFrom(sp)); routeToTab(t); }
        }
      };
      navigator.serviceWorker.addEventListener("message", handler);
      return () => navigator.serviceWorker.removeEventListener("message", handler);
    }
  }, []);

  // Foreground messages (app open): show an in-app banner that slides down
  // from the top, like a phone notification. (Phones don't allow
  // new Notification() from a page, so the old code showed nothing.) Tapping
  // it goes where the notification points. A chat message isn't bannered
  // while you're already in Chat.
  const [inAppBanner, setInAppBanner] = useState(null);
  const activeTabRef = useRef(null);
  useEffect(() => { activeTabRef.current = tab; }, [tab]);
  useEffect(() => {
    if (!user || lockedOut) return;
    return onForegroundMessage((payload) => {
      const n = payload.notification || {};
      const d = payload.data || {};
      const link = d.link || payload.fcmOptions?.link || "/";
      const sp = new URLSearchParams(new URL(link, window.location.origin).search);
      const tab = sp.get("tab");
      const game = sp.get("game");
      if (tab === "messages" && activeTabRef.current === "messages") return;
      try { navigator.vibrate?.(30); } catch { /* not supported */ }
      setInAppBanner({ id: Date.now(), title: n.title || d.title || "Brophy Soccer", body: n.body || d.body || "", tab, game, chat: chatFocusFrom(sp) });
    });
  }, [user, lockedOut]);
  useEffect(() => {
    if (!inAppBanner) return undefined;
    const t = setTimeout(() => setInAppBanner(null), 5000);
    return () => clearTimeout(t);
  }, [inAppBanner]);
  // Keep this device's push token current (silently, once per open).
  useEffect(() => {
    if (!user?.uid || lockedOut) return undefined;
    refreshPushToken(user.uid);
    // Phones often keep the app suspended instead of reopening it: re-check
    // the push sign-up whenever it comes back to the screen.
    const onVisible = () => { if (!document.hidden) refreshPushToken(user.uid); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user?.uid, lockedOut]);

  // Live from Firestore — see Build Guide §4 + §8
  const announcements = useCollection(noData ? null : ("announcements"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  const addAnnouncement = (title, body) =>
    addDoc(collection(db, "announcements"), {
      teamId: activeTeamId,
      title: title.trim(),
      body: (body || "").trim(),
      pinned: false,
      createdAt: serverTimestamp(),
    });

  // Team-scoped app prompts + branding: one doc per kind PER TEAM
  // (`profilePrompt_{teamId}`, `lineupLogo_{teamId}`) so a coach of one team
  // can't change another team's settings (firestore.rules appConfig). The
  // legacy global docs are still read as a fallback until each team sets its own.
  // Each doc is read on its own (not the whole collection) so the rules can
  // keep one team's settings and roster snapshots away from other teams.
  const cfg = (id) => (noData || !activeTeamId ? null : `appConfig/${id}`);
  const profilePromptTeam = useDoc(cfg(`profilePrompt_${activeTeamId}`));
  const profilePromptLegacy = useDoc(cfg("profilePrompt"));
  const lineupLogoTeam = useDoc(cfg(`lineupLogo_${activeTeamId}`));
  const lineupLogoLegacy = useDoc(cfg("lineupLogo"));
  const statKeepersDoc = useDoc(cfg(`statKeepers_${activeTeamId}`));
  const rosterPositionsDoc = useDoc(cfg(`rosterPositions_${activeTeamId}`));
  const profilePrompt = profilePromptTeam || profilePromptLegacy;
  // Team logo used as the centered watermark on every game-day line-up.
  const lineupLogo = lineupLogoTeam || lineupLogoLegacy;
  // Game Stats stat keepers (appConfig/statKeepers_<team>): uids allowed to
  // record games + a roster snapshot their phones use (see GameStats).
  const statKeepers = statKeepersDoc || null;
  const isStatKeeper = Boolean(user && (user.role === "statistician" || (statKeepers?.uids || []).includes(user.uid)));
  const setStatKeepers = (uids, roster) =>
    setDoc(doc(db, "appConfig", `statKeepers_${activeTeamId}`), { uids, roster, updatedByName: user.name, updatedAt: new Date().toISOString() });
  // Coach-set positions for the roster (see PlayersByPosition).
  const positionsByUid = rosterPositionsDoc?.byUid || EMPTY_OBJ;
  const setPlayerPosition = (uid, pos) =>
    setDoc(doc(db, "appConfig", `rosterPositions_${activeTeamId}`), { byUid: { [uid]: pos }, updatedByName: user.name }, { merge: true });
  const setLineupLogo = async (url, path) => {
    const oldPath = lineupLogo?.path;
    await setDoc(doc(db, "appConfig", `lineupLogo_${activeTeamId}`), { url: url || "", path: path || "", updatedByName: user.name }, { merge: true });
    if (oldPath && oldPath !== path && oldPath.startsWith(`branding/${user.uid}/`)) deleteStorageFile(oldPath);
  };
  const requestProfileUpdate = async () => {
    await setDoc(doc(db, "appConfig", `profilePrompt_${activeTeamId}`), { requestedAt: new Date().toISOString(), byName: user.name }, { merge: true });
    // Reuse the announcement fan-out so it also lands as a push to everyone.
    await addAnnouncement("Update your profile", "Please add your full name so the team roster shows who's who. Tap Update now or open Settings.");
  };
  const togglePinAnnouncement = (id, pinned) =>
    updateDoc(doc(db, "announcements", id), { pinned: !pinned });
  const updateAnnouncement = (id, { title, body }) =>
    updateDoc(doc(db, "announcements", id), { title: title.trim(), body: (body || "").trim() });
  const deleteAnnouncement = (id) => deleteDoc(doc(db, "announcements", id));

  const eventsRaw = useAudienceCollection(noData ? null : ("events"), user, null, activeTeamId);
  const groupsList = useCollection(noData ? null : ("groups"), where("teamId", "==", activeTeamId), orderBy("name"));
  // Public season page (gamecast link): keep its schedule in step with the
  // team calendar. Only team-wide "Game" events, and only what a fan needs:
  // date, time, title and place. Written by a coach's phone when it changes.
  const castSeasonId = useSeasonCast(isCoach && !noData ? activeTeamId : "");
  const publishedSchedule = useRef("");
  useEffect(() => {
    if (!castSeasonId || isLoading(eventsRaw)) return;
    const from = teamDateKey(new Date(Date.now() - 200 * 86400000));
    const schedule = eventsRaw
      .filter((e) => e.type === "Game" && e.teamId === activeTeamId && !e.isPrivate && !(e.visibleTo?.groupIds?.length || e.visibleTo?.uids?.length) && (e.date || "") >= from)
      .map((e) => ({ date: e.date, start: e.start || "", title: (e.title || "Game").slice(0, 80), location: (e.location || "").slice(0, 120) }))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
      .slice(0, 60);
    const key = castSeasonId + JSON.stringify(schedule);
    if (key === publishedSchedule.current) return;
    const t = setTimeout(() => {
      updateDoc(doc(db, "publicTeams", castSeasonId), { schedule, updatedAt: Date.now() })
        .then(() => { publishedSchedule.current = key; })
        .catch((e) => console.warn("season schedule not published", e?.code || e));
    }, 1500);
    return () => clearTimeout(t);
  }, [castSeasonId, eventsRaw, activeTeamId]);
  // Admin-only view of signed-in players for the Groups picker. Defer the
  // listener until the user is known + actually an admin (rules deny otherwise).
  // Roster for the active team only (a coach picks players from their own
  // team; the org admin switches teams to see the others).
  // Stat keepers / statisticians load it too, so the Game Stats tracker has
  // the roster (and subs) on their phone — the rules let any team member
  // list their own team's people.
  const allUsersRaw = useCollection(
    noData ? null : (isCoach || isStatKeeper ? "users" : null),
    where("teamIds", "array-contains", activeTeamId),
    orderBy("name"),
  );
  // Games being tracked right now (by anyone — usually a stat keeper), so the
  // coach's Home shows a LIVE card and Game Stats fills in as they tap.
  const liveGames = useCollection(noData || !isCoach ? null : "games", where("teamId", "==", activeTeamId), where("status", "==", "live"));
  const invitesRaw = useCollection(noData || !isCoach ? null : ("invitedEmails"), where("teamId", "==", activeTeamId), orderBy("email"));
  // An invite marked Coach wins over an account still saying "player" (the
  // account was made before the invite was changed). People lists treat them
  // as a coach right away; the program admin's app also fixes the account
  // (below), which is what actually unlocks coach tools for them.
  const allUsers = useMemo(() => {
    const coachEmails = new Set((invitesRaw || []).filter((i) => i.role === "admin").map((i) => (i.email || i.id || "").toLowerCase()));
    if (!coachEmails.size) return allUsersRaw;
    const out = allUsersRaw.map((u) => (u.role === "player" && coachEmails.has((u.email || "").toLowerCase()) ? { ...u, role: "admin", roleFromInvite: true } : u));
    return Object.assign(out, allUsersRaw.loading ? { loading: true } : {});
  }, [allUsersRaw, invitesRaw]);
  useEffect(() => {
    if (user?.role !== "orgAdmin") return;
    const fix = allUsers.filter((u) => u.roleFromInvite);
    fix.forEach((u) => updateDoc(doc(db, "users", u.id), { role: "admin" })
      .then(() => console.info(`Role synced to coach for ${u.email}`))
      .catch((e) => console.warn("role sync failed", u.email, e?.code)));
  }, [allUsers, user?.role]);
  // Org-admin-only view of EVERY signed-in user across all three teams, for
  // the Settings admin model (§10): the program admin manages roles and team
  // assignments here. A team coach never subscribes (rules deny otherwise).
  const orgUsers = useCollection(
    noData ? null : (user?.role === "orgAdmin" ? "users" : null),
    orderBy("name"),
  );
  // Coach notes live in eventNotes/{eventId} (coach-only), merged in here.
  // Older events may still carry coachNotes on the event itself.
  const eventNotes = useCollection(noData || !isCoach ? null : ("eventNotes"), where("teamId", "==", activeTeamId));
  const events = useMemo(() => {
    if (!user) return eventsRaw;
    if (isCoach) {
      if (!Array.isArray(eventNotes) || !eventNotes.length || !Array.isArray(eventsRaw)) return eventsRaw; // team coaches AND the program admin see every event
      const notes = Object.fromEntries(eventNotes.map((n) => [n.id, n.notes || ""]));
      return eventsRaw.map((e) => (notes[e.id] ? { ...e, coachNotes: notes[e.id] } : e));
    }
    // Group membership stores uids (preferred). Falls back to emails for
    // players added before they signed in once.
    const myGroupIds = new Set(
      groupsList
        .filter((g) => {
          const m = g.memberUids || [];
          return m.includes(user.uid) || m.includes(user.email);
        })
        .map((g) => g.id),
    );
    return eventsRaw.filter((e) => {
      const v = e.visibleTo;
      if (!v) return true;
      const directList = v.uids || v.emails || []; // accept either name
      const groupIds = v.groupIds || [];
      if (directList.length === 0 && groupIds.length === 0) return true;
      if (directList.includes(user.uid) || directList.includes(user.email)) return true;
      return groupIds.some((id) => myGroupIds.has(id));
    });
  }, [eventsRaw, user, groupsList, isCoach, eventNotes]);
  // Keep `audienceKeys` in sync whenever an event's visibility is set/changed.
  const withEventAudience = (data) =>
    Object.prototype.hasOwnProperty.call(data, "visibleTo")
      ? { ...data, audienceKeys: audienceKeysFor(data.visibleTo, groupsList) }
      : data;
  // Coach notes go to eventNotes, never onto the event players download.
  const saveEventNotes = (id, notes) => {
    const text = (notes || "").trim();
    return text
      ? setDoc(doc(db, "eventNotes", id), { teamId: activeTeamId, notes: text, updatedAt: serverTimestamp() })
      : deleteDoc(doc(db, "eventNotes", id)).catch(() => {});
  };
  const addEvent = async (data) => {
    const { coachNotes, ...rest } = data;
    const ref = await addDoc(collection(db, "events"), {
      ...rest,
      teamId: activeTeamId,
      audienceKeys: audienceKeysFor(rest.visibleTo, groupsList),
      createdAt: serverTimestamp(),
    });
    if (coachNotes && String(coachNotes).trim()) await saveEventNotes(ref.id, coachNotes);
    return ref;
  };
  const updateEvent = async (id, data) => {
    if (!Object.prototype.hasOwnProperty.call(data, "coachNotes")) return updateDoc(doc(db, "events", id), withEventAudience(data));
    const { coachNotes, ...rest } = data;
    // deleteField also clears notes an older event kept on itself.
    await updateDoc(doc(db, "events", id), withEventAudience({ ...rest, coachNotes: deleteField() }));
    await saveEventNotes(id, coachNotes);
  };
  const deleteEvent = (id) => {
    if (isCoach) deleteDoc(doc(db, "eventNotes", id)).catch(() => {});
    return deleteDoc(doc(db, "events", id));
  };
  const importEvents = async (rows, { notify = true } = {}) => {
    const batch = writeBatch(db);
    rows.forEach((r) => batch.set(doc(collection(db, "events")), {
      ...r,
      // Absolute start (team time) so the reminder function can schedule the
      // 1-hour and 7 AM pings for imported / program-assigned sessions too.
      startAt: r.startAt || zonedDate(r.date, r.start),
      teamId: activeTeamId,
      audienceKeys: audienceKeysFor(r.visibleTo, groupsList),
      createdAt: serverTimestamp(),
      ...(notify ? {} : { notify: false }),
    }));
    await batch.commit();
  };

  // Personal events — own subcollection, never seen by others.
  const personalPath = user ? `users/${user.uid}/personalEvents` : null;
  const personalEvents = useCollection(noData ? null : (personalPath));
  const addPersonalEvent = (data) =>
    addDoc(collection(db, personalPath), { ...data, createdAt: serverTimestamp() });
  const updatePersonalEvent = (id, data) =>
    updateDoc(doc(db, personalPath, id), data);
  const deletePersonalEvent = (id) => deleteDoc(doc(db, personalPath, id));

  // Groups — admin manages, signed-in reads for the event visibility filter.
  const addGroup = (name) =>
    addDoc(collection(db, "groups"), {
      teamId: activeTeamId,
      name: name.trim(),
      memberUids: [],
      createdBy: user.name,
      createdAt: serverTimestamp(),
    });
  const updateGroupMembers = async (id, memberUids, { skipEvents = false } = {}) => {
    await updateDoc(doc(db, "groups", id), { memberUids });
    // Re-resolve audienceKeys on every event/channel addressed to this group
    // so server-side visibility tracks the new membership.
    const nextGroups = groupsList.map((g) => (g.id === id ? { ...g, memberUids } : g));
    const batch = writeBatch(db);
    let n = 0;
    eventsRaw.forEach((e) => {
      if (!skipEvents && (e.visibleTo?.groupIds || []).includes(id)) {
        batch.update(doc(db, "events", e.id), { audienceKeys: audienceKeysFor(e.visibleTo, nextGroups) });
        n++;
      }
    });
    const affectedChannels = [];
    chatGroups.forEach((c) => {
      if ((c.visibleTo?.groupIds || []).includes(id)) affectedChannels.push(c);
    });
    if (n) await batch.commit();
    // Channels addressed to this group: re-stamp their messages FIRST, then
    // the channel (same order as updateChatGroup), so removed members lose
    // the history and added members gain it — enforced by the rules.
    for (const c of affectedChannels) {
      await restampChannel(c.id, audienceKeysFor(c.visibleTo, nextGroups), c.teamId || activeTeamId);
    }
  };
  // Re-stamp EVERY message of a channel with the channel's audience. Queried
  // from the server (not just the messages loaded in this session), so older
  // history outside the chat window is covered too.
  const restampChannel = async (channelId, audienceKeys, teamId) => {
    const snap = await getDocs(query(collection(db, "messages"), where("teamId", "==", teamId), where("channel", "==", channelId)));
    await commitInChunks(snap.docs, (b, d) => b.update(d.ref, { audienceKeys }));
    await updateDoc(doc(db, "chatGroups", channelId), { audienceKeys });
  };
  // Deleting a roster group. Events sent ONLY to that group would end up
  // visible to no player, so they open up to the whole team; events that
  // also name other groups/people just lose this group. Chat channels are
  // different: they keep their audience minus this group (as if it had no
  // members), so private history is never opened up.
  const deleteGroup = async (id) => {
    const nextGroups = groupsList.filter((g) => g.id !== id);
    const mine = eventsRaw.filter((e) => (e.visibleTo?.groupIds || []).includes(id));
    await commitInChunks(mine, (b, e) => {
      const groupIds = (e.visibleTo.groupIds || []).filter((g) => g !== id);
      const left = groupIds.length + (e.visibleTo.uids || []).length + (e.visibleTo.emails || []).length;
      const visibleTo = left ? { ...e.visibleTo, groupIds } : null;
      b.update(doc(db, "events", e.id), { visibleTo, audienceKeys: audienceKeysFor(visibleTo, nextGroups) });
    });
    await updateGroupMembers(id, [], { skipEvents: true });
    await deleteDoc(doc(db, "groups", id));
  };
  // Org admin: remove a player's profile (e.g. someone who joined by link).
  // Their sign-in stops working until they're invited again.
  const removeUser = (uid) => deleteDoc(doc(db, "users", uid));

  const videos = useCollection(noData ? null : ("videos"), orderBy("createdAt", "desc"));
  const addVideo = (data) =>
    addDoc(collection(db, "videos"), { ...data, createdAt: serverTimestamp() });
  const updateVideo = (id, data) => updateDoc(doc(db, "videos", id), data);
  const deleteVideo = (id) => deleteDoc(doc(db, "videos", id));
  const importVideos = async (rows) => {
    const batch = writeBatch(db);
    rows.forEach((r) => batch.set(doc(collection(db, "videos")), { ...r, createdAt: serverTimestamp() }));
    await batch.commit();
  };

  // Video folders (Videos & Links under Training): coach-created top-level
  // folders and subfolders. Shared across all three teams, like the videos
  // themselves (no teamId). A folder doc is { name, parent, createdAt }.
  // parent is null for a top-level folder, or the parent folder's name for
  // a subfolder. The six built-in folders (VIDEO_CATS) always show; custom
  // folders from here join them.
  const videoFolderDocs = useCollection(noData ? null : ("videoFolders"), orderBy("name"));
  const addVideoFolder = (name, parent) =>
    addDoc(collection(db, "videoFolders"), { name: name.trim(), parent: parent || null, createdAt: serverTimestamp() });
  const deleteVideoFolder = (id) => deleteDoc(doc(db, "videoFolders", id));
  // Renaming a folder moves everything filed under it: the videos in it and,
  // for a top-level folder, its subfolders are re-filed under the new name
  // in the same batch, so nothing is ever orphaned.
  // F54: the videos are found with a fresh query (not just the ones loaded
  // on this phone) and re-filed in chunks (no 500-write batch limit); the
  // folder doc is renamed last, and the Videos page also shows any folder a
  // video is filed under, so an interrupted rename never hides anything.
  const renameVideoFolder = async (folder, newName) => {
    const name = newName.trim();
    if (!folder.parent) {
      const vids = await getDocs(query(collection(db, "videos"), where("cat", "==", folder.name)));
      await commitInChunks(vids.docs, (b, d) => b.update(d.ref, { cat: name }));
      const kids = await getDocs(query(collection(db, "videoFolders"), where("parent", "==", folder.name)));
      await commitInChunks(kids.docs, (b, d) => b.update(d.ref, { parent: name }));
    } else {
      const vids = await getDocs(query(collection(db, "videos"), where("cat", "==", folder.parent)));
      const inSub = vids.docs.filter((d) => d.data().subfolder === folder.name);
      await commitInChunks(inSub, (b, d) => b.update(d.ref, { subfolder: name }));
    }
    await updateDoc(doc(db, "videoFolders", folder.id), { name });
  };

  // Shared documents library (Train → Documents): items for all teams plus
  // the active team's own. Coaches upload to Storage library/{scope}/{uid}/.
  const libraryItems = useCollection(noData ? null : ("libraryItems"), where("teamId", "in", ["all", activeTeamId]), orderBy("createdAt", "desc"));
  const addLibraryItem = async ({ kind, file, url, title, folder, desc, scope, notify }, onProgress) => {
    const teamId = scope === "all" ? "all" : activeTeamId;
    const base = { teamId, title, folder: folder || "", desc: desc || "", notify: Boolean(notify), createdByUid: user.uid, createdByName: user.name, createdAt: serverTimestamp() };
    if (kind === "link") return addDoc(collection(db, "libraryItems"), { ...base, kind: "link", url });
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const contentType = file.type || LIBRARY_MIME_BY_EXT[ext] || "application/octet-stream";
    const safe = file.name.replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(0, 80) || "file";
    const path = `library/${teamId}/${user.uid}/${uploadStamp()}-${safe}`;
    const task = uploadBytesResumable(storageRef(storage, path), file, { contentType });
    await new Promise((resolve, reject) => task.on("state_changed",
      (s) => onProgress?.(Math.round((s.bytesTransferred / Math.max(1, s.totalBytes)) * 100)), reject, resolve));
    const fileUrl = await getDownloadURL(task.snapshot.ref);
    return addDoc(collection(db, "libraryItems"), { ...base, kind: "file", url: fileUrl, path, name: file.name, fileType: contentType, size: file.size });
  };
  const updateLibraryItem = (id, data) => updateDoc(doc(db, "libraryItems", id), data);
  const deleteLibraryItem = (id) => deleteDoc(doc(db, "libraryItems", id));

  // Drills, practice plans, programs and line-ups: see data/useCoachPlans.js.
  const skill = useSkillDrills({ user, activeTeamId, enabled: !noData });
  const coachDev = useCoachDev({ user, activeTeamId, enabled: isCoach && !noData });
  const { drills, addDrill, updateDrill, deleteDrill, practices: teamPractices, addPractice, updatePractice, deletePractice, programs, addProgram, updateProgram, sharedPrograms, loadPlans, copyProgram, deleteProgram, lineups, addLineup, updateLineup, deleteLineup } = useCoachPlans({ user, activeTeamId, noData, isCoach });
  const practices = useOlderPlans({ events, practices: teamPractices, isCoach });

  // Coach-authored exercises — mixed into the public Exercise Library, same
  // shape so they slot under the same equipment/muscle tags.
  const customExercises = useCollection(noData ? null : ("customExercises"), orderBy("createdAt", "desc"));
  const addCustomExercise = (data) =>
    addDoc(collection(db, "customExercises"), { ...data, createdAt: serverTimestamp() });
  const updateCustomExercise = (id, data) => updateDoc(doc(db, "customExercises", id), data);
  const deleteCustomExercise = (id) => deleteDoc(doc(db, "customExercises", id));
  // One-tap starter library — batch-writes the curated lift seed, skipping any
  // lift whose name already exists (additive; never disturbs existing exercises).
  const seedLifts = async () => {
    const { liftSeedDocs } = await import("./data/liftSeed");
    const have = new Set(customExercises.map((e) => (e.name || "").toLowerCase().trim()));
    const fresh = liftSeedDocs().filter((l) => !have.has(l.name.toLowerCase().trim()));
    if (!fresh.length) return { added: 0, skipped: liftSeedDocs().length };
    const batch = writeBatch(db);
    fresh.forEach((l) => batch.set(doc(collection(db, "customExercises")), { ...l, createdAt: serverTimestamp() }));
    await batch.commit();
    return { added: fresh.length, skipped: liftSeedDocs().length - fresh.length };
  };

  // Recipes and categories: see data/useRecipes.js.
  const { recipes, addRecipe, updateRecipe, deleteRecipe, importRecipes, categories, addCategory, seedRecipes } = useRecipes({ noData });

  // Wellness — guide §4 + §8 (one doc per player per day, ID = `${uid}_${date}`).
  // The three numbers share ONE direction: 1 = worst, 5 = ready to go
  // (Energy 1 = wiped out, Soreness 1 = very sore, Tiredness 1 = exhausted).
  // A readiness verdict (Ready / Modified / Rest) is stored on the doc at
  // submit time and normalized on read, so older docs still render.
  // "Today" on the team clock (America/Phoenix) — see lib/dates.js. Kept in
  // state and re-checked every minute and on return to the app, so a phone
  // left open (or suspended) overnight files the morning's wellness and
  // water under the new day instead of yesterday's.
  const [today, setToday] = useState(() => teamDateKey());
  useEffect(() => {
    const tick = () => setToday((prev) => { const k = teamDateKey(); return k === prev ? prev : k; });
    const id = setInterval(tick, 60 * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, []);
  // Coach-only: the whole team's check-ins (players' read rule only allows
  // their own doc, so players don't open this query at all).
  const wellnessRaw = useCollection(noData || !isCoach ? null : ("wellnessCheckins"), where("teamId", "==", activeTeamId), where("date", "==", today));
  const wellness = useMemo(
    () => wellnessRaw.map((w) => normalizeWellness({ ...w, time: formatAgo(w.updatedAt) })),
    [wellnessRaw],
  );
  // Coach-only compliance history — every check-in on this team, so Home
  // can show who logs wellness and who doesn't (today, last 7/14 days,
  // last logged, never). Single-field teamId filter on purpose: no
  // composite-index dependency, and a team's season of check-ins is small.
  // Team isolation comes from the query + rules (coach reads own team;
  // orgAdmin switches teams to see the others).
  const wellnessHistory = useCollection(noData || !isCoach ? null : ("wellnessCheckins"), where("teamId", "==", activeTeamId));
  const submitWellness = ({ energy, soreness, tiredness }) => {
    const verdict = readinessFor({ energy, soreness, tiredness });
    return setDoc(doc(db, "wellnessCheckins", `${user.uid}_${today}`), {
      teamId: activeTeamId,
      uid: user.uid,
      name: user.name,
      initials: user.initials,
      energy, soreness, tiredness, verdict,
      date: today,
      updatedAt: serverTimestamp(),
    });
  };

  // Food log — private subcollection per player (guide §4 + §5)
  const logsPath = user ? `logs/${user.uid}/entries` : null;
  // Most recent 400 entries — enough for today's totals, recents and a
  // year-long streak without downloading the whole history every launch.
  const logged = useCollection(noData ? null : (logsPath), orderBy("createdAt", "desc"), limit(400));
  const addLog = async (data) => {
    // A player's food log is their own: nothing about it is shared with the
    // coach (the old "who logged a meal today" marker is no longer written).
    const ref = await addDoc(collection(db, logsPath), { ...data, createdAt: serverTimestamp() });
    return ref;
  };
  const updateLog = (id, data) =>
    updateDoc(doc(db, logsPath, id), data);
  const deleteLog = (id) => deleteDoc(doc(db, logsPath, id));

  // Saved / favorite foods — private per player, for one-tap re-logging.
  const savedFoodsPath = user ? `logs/${user.uid}/savedFoods` : null;
  const savedFoods = useCollection(noData ? null : (savedFoodsPath), orderBy("createdAt", "desc"));
  const addSavedFood = (data) =>
    addDoc(collection(db, savedFoodsPath), { ...data, createdAt: serverTimestamp() });
  const deleteSavedFood = (id) => deleteDoc(doc(db, savedFoodsPath, id));

  // Water tracking — one doc per player per day.
  const waterDocId = user ? `${user.uid}_${today}` : null;
  const waterToday = useCollection(
    noData ? null : (user ? "water" : null),
    where("uid", "==", user?.uid || "_"),
    where("date", "==", today),
  );
  const waterCups = waterToday[0]?.cups || 0;
  const setWaterCups = (cups) =>
    setDoc(doc(db, "water", waterDocId), {
      uid: user.uid,
      date: today,
      cups: Math.max(0, cups),
      updatedAt: serverTimestamp(),
    }, { merge: true });

  // The player's OWN daily nutrition goal (calories + protein, optional).
  // No coach sets it — the player sets it for themselves if they want to,
  // and it lives in their private food-log area (logs/{uid}/goals/main).
  // The Today page and the nutrition hero only ever show the player their
  // own goal. (Path must be a valid Firestore document: an even number of
  // segments. logs/{uid}/goal has 3 and crashes the app on sign-in.)
  const myNutritionGoal = useDoc(noData ? null : (user ? `logs/${user.uid}/goals/main` : null));
  const saveMyNutritionGoal = ({ cal, protein }) =>
    setDoc(doc(db, "logs", user.uid, "goals", "main"), {
      cal: Number(cal) || 0,
      protein: Number(protein) || 0,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  const clearMyNutritionGoal = () => deleteDoc(doc(db, "logs", user.uid, "goals", "main"));
  const myNutritionTotals = useMemo(() => {
    return logged.filter((l) => formatDayKey(l.createdAt) === today)
      .reduce((a, l) => ({
        cal: a.cal + (Number(l.cal) || 0),
        protein: a.protein + (Number(l.p) || 0),
        c: a.c + (Number(l.c) || 0),
        f: a.f + (Number(l.f) || 0),
      }), { cal: 0, protein: 0, c: 0, f: 0 });
  }, [logged, today]);

  // Coach-only compliance view — players' read rule would deny these.


  // Player "Today" completion signals — scoped to the current user so the
  // queries satisfy the per-owner read rules.
  const myWellnessDocs = useCollection(
    noData ? null : (user ? "wellnessCheckins" : null),
    where("uid", "==", user?.uid || "_"),
    where("date", "==", today),
  );
  // The player's own wellness doc for today (normalized to the new schema).
  // The per-user query finds it even if it was logged under another team,
  // since the doc id is `${uid}_${date}` (one wellness doc per player per day).
  const myWellnessToday = myWellnessDocs[0]
    ? normalizeWellness(myWellnessDocs[0])
    : (wellness.find((w) => w.uid === user?.uid) || null);
  const wellnessLoggedToday = !!myWellnessToday;
  const athleteLifts = useCollection(!noData && user?.role === "player" && (tab === "train" || tab === "home") ? "users/"+user.uid+"/liftLogs" : null, orderBy("createdAt","desc"), limit(60));
  const loggedToday = useMemo(
    () => logged.some((l) => formatDayKey(l.createdAt) === today),
    [logged, today],
  );

  // Team documents + e-sign — coach uploads, everyone signs (signatures array).
  const documents = useCollection(noData ? null : ("documents"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  const addDocument = async ({ title, file }) => {
    if (!file) throw new Error("No file selected.");
    const path = `documents/${activeTeamId}/${user.uid}/${Date.now()}-${file.name}`;
    const r = storageRef(storage, path);
    // Fingerprint of the exact file: every signature records it, and the
    // rules lock url/path/sha256 so a signed document can't be swapped.
    const sha256 = await sha256Hex(file);
    const snap = await uploadBytes(r, file, { contentType: file.type || "application/octet-stream" });
    const url = await getDownloadURL(snap.ref);
    return addDoc(collection(db, "documents"), {
      teamId: activeTeamId,
      title: (title || "").trim() || file.name,
      url, path, sha256, name: file.name || "", fileType: file.type || "",
      createdByName: user.name, createdAt: serverTimestamp(),
    });
  };
  const deleteDocument = (id) => deleteDoc(doc(db, "documents", id));
  // E-signature: one immutable record per signer (rules check every field).
  const signDocument = (d, { typedName, drawing, consentText }) =>
    setDoc(doc(db, "documents", d.id, "signatures", user.uid), {
      uid: user.uid,
      typedName,
      email: (auth.currentUser?.email || user.email || "").toLowerCase(),
      signedAt: serverTimestamp(),
      sha256: d.sha256 || "",
      consentVersion: SIGN_CONSENT_VERSION,
      consentText,
      drawing,
      documentTitle: (d.title || "").slice(0, 300),
      userAgent: (navigator.userAgent || "").slice(0, 500),
    });



  // Roster (invite gate) — admin manages, useAuth reads on first signup.
  // Two ways in, both team-specific:
  //  - Email invites (below): the coach adds an email to invitedEmails for
  //    one team; useAuth reads it at first sign-in.
  //  - Invite LINKS (decision 2026-11-08): a coach generates a link for ONE
  //    team and shares it; a player signing up via that link lands on that
  //    team (useAuth redeems ?invite=CODE at first sign-in). The doc id IS
  //    the code (a random token = the capability); shape documented in
  //    src/data/teams.js, rules in firestore.rules.
  // Coach-only: the roster's emails are not visible to players (rules).
  // An invite keeps the role it was sent with, but the account's role is the
  // truth (e.g. someone invited as a player and later made program admin).
  // Use the account's role when it is staff, so staff never show as players.
  const invites = useMemo(() => {
    const staffByEmail = new Map((allUsers || []).filter((u) => u.email && (isStaffRole(u.role) || u.role === "statistician")).map((u) => [u.email.toLowerCase(), u.role]));
    if (user && isStaffRole(user.role) && user.email) staffByEmail.set(user.email.toLowerCase(), user.role);
    if (!staffByEmail.size) return invitesRaw;
    const out = invitesRaw.map((inv) => {
      const r = staffByEmail.get((inv.email || inv.id || "").toLowerCase());
      return r && inv.role !== r ? { ...inv, role: r } : inv;
    });
    return Object.assign(out, invitesRaw.loading ? { loading: true } : {});
  }, [invitesRaw, allUsers, user]);
  const addInvite = (email, teamId) => {
    const e = email.trim().toLowerCase();
    if (!e.includes("@")) return Promise.reject(new Error("Invalid email."));
    // The invite carries the team so a new player lands on the right team
    // (useAuth reads it at first sign-in). The coach picks the team in the
    // roster UI; default to the team currently being viewed.
    const tid = isValidTeamId(teamId) ? teamId : activeTeamId;
    return setDoc(doc(db, "invitedEmails", e), {
      email: e,
      role: "player",
      teamId: tid,
      addedBy: user.name,
      addedAt: serverTimestamp(),
    });
  };
  const removeInvite = (email) => deleteDoc(doc(db, "invitedEmails", email));
  const addInvitesBatch = async (emails, teamId) => {
    const tid = isValidTeamId(teamId) ? teamId : activeTeamId;
    // One at a time, so one problem email can't sink the whole paste, and an
    // existing invite (another team, or a coach) is never overwritten.
    const out = { added: [], already: [], blocked: [] };
    const mine = new Map((invitesRaw || []).map((i) => [(i.email || i.id || "").toLowerCase(), i]));
    for (const e of emails) {
      const known = mine.get(e);
      if (known && (known.teamId || tid) === tid) { out.already.push(e); continue; }
      try {
        if (user.role === "orgAdmin" && (known || (await getDoc(doc(db, "invitedEmails", e))).exists())) { out.blocked.push(e); continue; }
        await setDoc(doc(db, "invitedEmails", e), { email: e, role: "player", teamId: tid, addedBy: user.name, addedAt: serverTimestamp() });
        out.added.push(e);
      } catch { out.blocked.push(e); }
    }
    return out;
  };
  // Random invite-link code (16 chars, no look-alikes: no 0/O/1/l).
  const makeInviteCode = () => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    const rand = new Uint32Array(16);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(rand);
    else for (let i = 0; i < rand.length; i++) rand[i] = Math.floor(Math.random() * 4294967296);
    return Array.from(rand, (n) => chars[n % chars.length]).join("");
  };
  // Mint a team-specific invite link. expiresAt is a Date (or null = never);
  // maxUses is a number (or null = unlimited).
  const addInviteLink = async (teamId, { expiresAt = null, maxUses = null } = {}) => {
    if (!isValidTeamId(teamId)) throw new Error("Pick a team for the link.");
    const code = makeInviteCode();
    await setDoc(doc(db, "inviteLinks", code), {
      teamId,
      createdByUid: user.uid,
      createdByName: user.name,
      code,
      createdAt: serverTimestamp(),
      expiresAt: expiresAt || null,
      maxUses: maxUses || null,
      uses: 0,
    });
    return code;
  };
  const removeInviteLink = (code) => deleteDoc(doc(db, "inviteLinks", code));
  // Invite links for the team being viewed. Single-field query (no composite
  // index needed); sorted client-side in the roster UI. Players can't list
  // them (rules) — the hook swallows that permission error.
  const inviteLinks = useCollection(noData || !isCoach ? null : ("inviteLinks"), where("teamId", "==", activeTeamId));
  // Toggle a roster entry between player and admin. Updates the invite doc
  // (controls role for future first-sign-ins) AND any existing users doc with
  // that email (changes role for already-signed-up players immediately).
  // ORG-ADMIN-ONLY (decision 2026-11-08): a team coach can invite and manage
  // their roster, but only the program admin promotes/demotes anyone. The
  // rules enforce this server-side too (users + invitedEmails); this guard
  // gives a clear error instead of a silent rules denial.
  const setInviteRole = async (email, nextRole) => {
    if (user.role !== "orgAdmin") {
      throw new Error("Only the program admin can change roles.");
    }
    if (email === user.email && nextRole !== "admin") {
      throw new Error("You can't demote yourself.");
    }
    await updateDoc(doc(db, "invitedEmails", email), { role: nextRole });
    const q = query(collection(db, "users"), where("email", "==", email));
    const snap = await getDocs(q);
    await Promise.all(snap.docs.map((d) => updateDoc(d.ref, { role: nextRole })));
  };

  // Change a signed-in user's role + team assignment. ORG-ADMIN-ONLY (§10
  // admin model, decision 2026-11-08): only the program admin promotes /
  // demotes anyone — Player ↔ Team Coach ↔ Org Admin — and assigns which
  // team(s) a coach coaches. A team coach can invite and manage their roster
  // but can never promote anyone. The users-doc rules enforce this
  // server-side too (only orgAdmin may write role/teamIds); this guard gives
  // a clear error instead of a silent rules denial.
  const setUserRoleAndTeams = async (uid, email, { role, teamIds, primaryTeamId }) => {
    if (user.role !== "orgAdmin") {
      throw new Error("Only the program admin can change roles.");
    }
    if (uid === user.uid) {
      throw new Error("You can't change your own role.");
    }
    const validTeams = (teamIds || []).filter(isValidTeamId);
    if (role !== "orgAdmin" && !validTeams.length) {
      throw new Error("Pick at least one team.");
    }
    const finalRole = ["orgAdmin", "admin", "statistician"].includes(role) ? role : "player";
    // Org admins see all three teams; everyone else gets exactly the teams
    // the admin picked. Primary is the first picked team (or the existing
    // primary if it's still one of them).
    const finalTeams = finalRole === "orgAdmin" ? [...TEAM_IDS] : validTeams;
    const finalPrimary = finalTeams.includes(primaryTeamId) ? primaryTeamId : (finalTeams[0] || null);
    // Invite FIRST, then the account: the role-sync effect above trusts a
    // coach invite over a "player" account, so the other order silently
    // turned a demoted coach back into a coach. Best-effort: invite-link
    // sign-ups have no invitedEmails doc (updateDoc fails → ignored).
    if (email) {
      try { await updateDoc(doc(db, "invitedEmails", email), { role: finalRole }); } catch { /* no invite doc */ }
    }
    await updateDoc(doc(db, "users", uid), { role: finalRole, teamIds: finalTeams, primaryTeamId: finalPrimary });
  };

  // Workouts — personal (private subcollection) + team-published
  const myWorkoutsPath = user ? `users/${user.uid}/workouts` : null;
  const myWorkouts = useCollection(noData ? null : (myWorkoutsPath), orderBy("updatedAt", "desc"));
  const addMyWorkout = (input) => {
    const base = typeof input === "string" ? { name: input } : (input || {});
    return addDoc(collection(db, myWorkoutsPath), {
      exercises: [],
      ...base,
      name: (base.name || "").trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };
  const updateMyWorkout = (id, data) =>
    updateDoc(doc(db, myWorkoutsPath, id), { ...data, updatedAt: serverTimestamp() });
  const deleteMyWorkout = (id) => deleteDoc(doc(db, myWorkoutsPath, id));

  // Training maxes (F47) for %-of-max workouts.
  const myMaxDocs = useCollection(noData || !user ? null : `users/${user.uid}/maxes`);
  const myMaxes = useMemo(() => Object.fromEntries(myMaxDocs.map((d) => [d.id, d])), [myMaxDocs]);
  const [maxesOpen, setMaxesOpen] = useState(false); // false | true | entry (focus that lift)
  const maxesCtx = useMemo(() => ({ maxes: myMaxes, openMaxes: (entry) => setMaxesOpen(entry || true) }), [myMaxes, setMaxesOpen]);
  const teamWorkouts = useCollection(noData ? null : ("teamWorkouts"), where("teamId", "==", activeTeamId), orderBy("updatedAt", "desc"));
  // Numbers for the Athlete OS-style header on each Train area. Display
  // only, from data already loaded above; "—" while something is loading.
  const trainAreaHero = useMemo(() => {
    const areaView = trainView || teamView;
    const n = (list) => (isLoading(list) ? null : list.length);
    const isPlayer = user?.role === "player";
    if (areaView === "gym") {
      const base = new Date(`${today}T12:00:00Z`).getTime();
      const week = new Set(Array.from({ length: 7 }, (_, i) => new Date(base - i * 86400000).toISOString().slice(0, 10)));
      const lifts = isPlayer && !isLoading(athleteLifts) ? athleteLifts.filter((l) => week.has(l.date)).length : null;
      return isPlayer
        ? { line: "Log every lift so your coach can see progress.", tiles: [{ label: "Lifts", value: lifts, sub: "Last 7 days" }, { label: "Team", value: n(teamWorkouts), sub: "Workouts" }, { label: "Maxes", value: Object.keys(myMaxes).length, sub: "Saved" }] }
        : { line: "Build team workouts and check players' lift logs.", tiles: [{ label: "Team", value: n(teamWorkouts), sub: "Workouts" }, { label: "Mine", value: n(myWorkouts), sub: "Workouts" }] };
    }
    if (areaView === "nutrition") {
      // This week, from the food log: which days have entries and the
      // average protein on those days. Today's totals are in the card below.
      if (isLoading(logged)) return { line: "", tiles: [{ label: "This week", value: null, sub: "Days logged" }, { label: "Avg protein", value: null, sub: "Per logged day" }] };
      const base = new Date(`${today}T12:00:00Z`).getTime();
      const week = new Set(Array.from({ length: 7 }, (_, i) => new Date(base - i * 86400000).toISOString().slice(0, 10)));
      const byDay = {};
      for (const l of logged) { const d = formatDayKey(l.createdAt); if (week.has(d)) byDay[d] = (byDay[d] || 0) + (Number(l.p) || 0); }
      const days = Object.keys(byDay).length;
      const goal = myNutritionGoal && !myNutritionGoal.loading ? myNutritionGoal.protein : null;
      const avg = days ? Math.round(Object.values(byDay).reduce((a, b) => a + b, 0) / days) : null;
      return { line: loggedToday ? "Food logged today. Keep it going." : "Nothing logged yet today.", tiles: [
        { label: "This week", value: days, unit: "/ 7", sub: "Days logged", pct: (100 * days) / 7 },
        { label: "Avg protein", value: avg, unit: avg != null ? "g" : "", sub: goal ? `Goal ${goal} g` : "Per logged day", pct: goal && avg != null ? (100 * avg) / goal : null },
      ] };
    }
    if (areaView === "videos") { const c = n(videos); return { line: c == null ? "Film, drills and guides from your coaches." : `${c} ${c === 1 ? "video" : "videos"} · film, drills and guides from your coaches.`, tiles: [] }; }
    if (areaView === "library") { const c = n(libraryItems); return { line: c == null ? "Playbooks, scouting, forms and plans." : `${c} ${c === 1 ? "file" : "files"} · playbooks, scouting, forms and plans.`, tiles: [] }; }
    return {};
  }, [trainView, teamView, today, user, athleteLifts, teamWorkouts, myWorkouts, myMaxes, myNutritionGoal, logged, loggedToday, videos, libraryItems]);
  const addTeamWorkout = (input) => {
    const base = typeof input === "string" ? { name: input } : (input || {});
    return addDoc(collection(db, "teamWorkouts"), {
      exercises: [],
      ...base,
      teamId: activeTeamId,
      name: (base.name || "").trim(),
      createdByUid: user.uid,
      createdByName: user.name,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };
  const updateTeamWorkout = (id, data) =>
    updateDoc(doc(db, "teamWorkouts", id), { ...data, updatedAt: serverTimestamp() });
  const deleteTeamWorkout = (id) => deleteDoc(doc(db, "teamWorkouts", id));
  // One-tap starter sessions — batch-writes the curated team workouts, grouped by
  // focus area. De-dupes by name so it's additive and safe to re-run.
  const seedTeamWorkouts = async () => {
    const { workoutSeedDocs } = await import("./data/workoutSeed");
    const have = new Set(teamWorkouts.map((w) => (w.name || "").toLowerCase().trim()));
    const all = workoutSeedDocs();
    const fresh = all.filter((w) => !have.has(w.name.toLowerCase().trim()));
    if (fresh.length) {
      const batch = writeBatch(db);
      fresh.forEach((w) => batch.set(doc(collection(db, "teamWorkouts")), {
        ...w, teamId: activeTeamId, createdByUid: user.uid, createdByName: user.name || "Starter",
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }));
      await batch.commit();
    }
    return { added: fresh.length, skipped: all.length - fresh.length };
  };
  // One-time upgrade of starter content seeded before the 2026-11-23 content
  // audit (see lib/seedUpgrade.js — never overwrites a coach's edits). Runs
  // once per team on a coach's device, after the three lists have loaded.
  // Teams already handled this session. The team's workouts are read fresh
  // here: right after a team switch the live list still holds the previous
  // team's workouts, and upgrading from that list wrote the old team's
  // starter set into the new team.
  const seedUpgradeRan = useRef(new Set());
  useEffect(() => {
    if (user?.role !== "admin" || !activeTeamId || seedUpgradeRan.current.has(activeTeamId)) return;
    if (isLoading(teamWorkouts) || isLoading(customExercises) || isLoading(recipes)) return;
    const flag = `brophy.seedUpgrade.v2.${activeTeamId}`; // bump with SEED_UPGRADE_VERSION
    try { if (localStorage.getItem(flag)) return; } catch { /* storage blocked — just run (idempotent) */ }
    const teamId = activeTeamId;
    seedUpgradeRan.current.add(teamId);
    (async () => {
      const { planLiftUpgrade, planRecipeUpgrade, planWorkoutUpgrade } = await import("./lib/seedUpgrade");
      const wSnap = await getDocs(query(collection(db, "teamWorkouts"), where("teamId", "==", teamId)));
      const w = planWorkoutUpgrade(wSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      const l = planLiftUpgrade(customExercises);
      const r = planRecipeUpgrade(recipes);
      const ops = [
        ...w.updates.map((u) => (b) => b.update(doc(db, "teamWorkouts", u.id), { ...u.data, updatedAt: serverTimestamp() })),
        ...w.adds.map((a) => (b) => b.set(doc(collection(db, "teamWorkouts")), {
          ...a, teamId, createdByUid: user.uid, createdByName: user.name || "Starter",
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        })),
        ...l.updates.map((u) => (b) => b.update(doc(db, "customExercises", u.id), u.data)),
        ...l.adds.map((a) => (b) => b.set(doc(collection(db, "customExercises")), { ...a, createdAt: serverTimestamp() })),
        ...r.updates.map((u) => (b) => b.update(doc(db, "recipes", u.id), u.data)),
      ];
      if (ops.length) await commitInChunks(ops, (b, op) => op(b));
      try { localStorage.setItem(flag, String(Date.now())); } catch { /* ignore */ }
    })().catch((e) => { seedUpgradeRan.current.delete(teamId); console.warn("Starter content upgrade failed", e); });
  }, [user?.role, user?.uid, user?.name, activeTeamId, teamWorkouts, customExercises, recipes]);

  // Chat — pinned status lives on each message doc (guide §4)
  // Most recent `msgLimit` messages of the team (all channels); "Load older"
  // in the chat raises the window. Keeps launches fast as history grows.
  const MSG_PAGE = 300;
  const [msgLimit, setMsgLimit] = useState(MSG_PAGE);
  const messages = useAudienceCollection(noData ? null : ("messages"), user, "createdAt", activeTeamId, msgLimit);
  const loadOlderMessages = () => setMsgLimit((n) => n + MSG_PAGE);
  // Switching teams drops anything opened from the old team (a game in Game
  // Stats, a document, a video) and the "load older" chat window.
  const switchTeam = (id) => {
    if (id === activeTeamId) return;
    setPreferredTeamId(id);
    setStatsFocus(null); setLibraryFocus(null); setVideoFocus(null);
    setMsgLimit(MSG_PAGE);
  };
  const hasOlderMessages = messages.length >= msgLimit;
  const addMessage = (text, { attachment, pinned, replyTo, poll, channel } = {}) => {
    // A message inherits the audience of its channel so hidden channels stay
    // private server-side; the Team channel is visible to everyone.
    const ch = channel && channel !== "team" ? chatGroups.find((c) => c.id === channel) : null;
    const data = {
      senderUid: user.uid,
      sender: user.name,
      initials: user.initials,
      text: (text || "").trim(),
      pinned: !!pinned,
      channel: channel || "team",
      // A message belongs to its channel's team (the "team" channel is the
      // active team's main channel). Rules + queries scope by this field.
      teamId: ch?.teamId || activeTeamId,
      audienceKeys: ch?.audienceKeys?.length ? ch.audienceKeys : ["*"],
      isCoach: user.role === "admin" || user.role === "orgAdmin",
      readBy: { [user.uid]: serverTimestamp() },
      createdAt: serverTimestamp(),
    };
    if (attachment) data.attachment = attachment;
    if (replyTo) {
      data.replyToId = replyTo.id;
      data.replyToSender = replyTo.sender;
      const preview = replyTo.kind === "poll"
        ? `📊 ${replyTo.question}`
        : (replyTo.text || "");
      data.replyToText = preview.slice(0, 140);
    }
    if (poll) {
      data.kind = "poll";
      data.question = poll.question;
      data.options = poll.options;
      // Totals only on the message; each vote is a private doc.
      data.voteCounts = poll.options.map(() => 0);
      data.voteTotal = 0;
    }
    return addDoc(collection(db, "messages"), data);
  };
  // Post a rendered line-up card (image blob) into a chat channel — "team" or
  // any chatGroup id. Reuses the chat image pipeline so it lands in the feed
  // exactly like a shared photo.
  // Train → Documents → "Send to chat": a message with a link back to the
  // document or folder (attachment type "doc" / "folder", no file URL — the
  // chat opens it in Documents, where the team's access rules apply).
  const sendLibraryToChat = (channel, text, attachment) => addMessage(text, { attachment, channel });
  const postLineupImage = async (blob, channel, name) => {
    const ch = channel || "team";
    const chDoc = ch !== "team" ? chatGroups.find((c) => c.id === ch) : null;
    const path = `chat/${chDoc?.teamId || activeTeamId}/${ch}/${user.uid}/${uploadStamp()}.jpg`;
    const r = storageRef(storage, path);
    const snap = await uploadBytes(r, blob, { contentType: "image/jpeg" });
    const url = await getDownloadURL(snap.ref);
    await addMessage(name ? `Starting XI · ${name}` : "Starting XI", {
      attachment: { type: "image", url, path, name: `${(name || "lineup").replace(/[^\w\s-]/g, "").trim() || "lineup"}.jpg` },
      channel: ch,
    });
  };
  // Game Stats → "Send report to team": the report card image + summary text
  // as a team-chat message (onMessageCreated pushes it to everyone).
  const postGameReport = async (blob, text, filename) => {
    const path = `chat/${activeTeamId}/team/${user.uid}/${uploadStamp()}.jpg`;
    const snap = await uploadBytes(storageRef(storage, path), blob, { contentType: "image/jpeg" });
    const url = await getDownloadURL(snap.ref);
    await addMessage(text, { attachment: { type: "image", url, path, name: filename || "game-report.jpg" }, channel: "team" });
  };
  const togglePinMessage = (id, pinned) =>
    updateDoc(doc(db, "messages", id), { pinned: !pinned });
  const deleteMessage = (id) => deleteDoc(doc(db, "messages", id));
  const markMessagesRead = async (ids) => {
    if (!ids?.length) return;
    // Chunked: a single batch over 500 writes always fails.
    await commitInChunks(ids, (b, id) => b.update(doc(db, "messages", id), {
      [`readBy.${user.uid}`]: serverTimestamp(),
    }));
  };
  // Poll votes are private (messages/{id}/votes/{uid}): players see totals
  // only, kept on the poll by the onPollVoteWritten function; the coach can
  // see who voted for what.
  const voteOnPoll = (messageId, optionIndex) =>
    setDoc(doc(db, "messages", messageId, "votes", user.uid), {
      uid: user.uid,
      option: optionIndex,
      updatedAt: serverTimestamp(),
    });
  // React to a message (👍/👎/❤️). Passing a falsy reaction clears it (toggle).
  const reactToMessage = (messageId, reaction) =>
    updateDoc(doc(db, "messages", messageId), {
      [`reactions.${user.uid}`]: reaction || deleteField(),
    });

  // Chat channels ("group chats") — admin creates, sets who can see each one.
  // Empty visibleTo = everyone. `audienceKeys` enforces this server-side.
  const chatGroups = useAudienceCollection(noData ? null : ("chatGroups"), user, "createdAt", activeTeamId);
  const addChatGroup = (name, visibleTo) =>
    addDoc(collection(db, "chatGroups"), {
      teamId: activeTeamId,
      name: name.trim(),
      visibleTo: visibleTo || { groupIds: [], uids: [] },
      audienceKeys: audienceKeysFor(visibleTo, groupsList),
      createdByName: user.name,
      createdAt: serverTimestamp(),
    });
  // Deleting a group chat also deletes its messages (otherwise they stay
  // readable, keep counting as unread with no way to open them) and any
  // polls still scheduled for it. The group doc goes last so a failure
  // part-way can simply be retried.
  const deleteChatGroup = async (id) => {
    const ch = chatGroups.find((c) => c.id === id);
    const teamId = ch?.teamId || activeTeamId;
    const msgs = await getDocs(query(collection(db, "messages"), where("teamId", "==", teamId), where("channel", "==", id)));
    await commitInChunks(msgs.docs, (b, d) => b.delete(d.ref));
    const queued = (scheduled || []).filter((sc) => sc.channel === id);
    await Promise.all(queued.map((sc) => deleteDoc(doc(db, "scheduled", sc.id)).catch(() => {})));
    await deleteDoc(doc(db, "chatGroups", id));
  };
  const renameChatGroup = (id, name) => updateDoc(doc(db, "chatGroups", id), { name: String(name || "").trim() });
  // Edit who can see an existing group chat. Messages inherit their channel's
  // audience at post time, so changing the channel means re-stamping every
  // message already in it: added members gain the history, removed members
  // lose it. Both sides are enforced by rules, not just hidden in the UI.
  // The channel is written last — if the re-stamp fails partway, the channel
  // still lists its old members and a retry re-runs the whole sweep, rather
  // than leaving a private channel whose backlog is still world-readable.
  const updateChatGroup = async (id, visibleTo) => {
    const audienceKeys = audienceKeysFor(visibleTo, groupsList);
    const ch = chatGroups.find((c) => c.id === id);
    await restampChannel(id, audienceKeys, ch?.teamId || activeTeamId);
    await updateDoc(doc(db, "chatGroups", id), { visibleTo, audienceKeys });
  };

  // Scheduled reminders + polls — coach queues them; a Cloud Function fires
  // each at its sendAt time (see functions/index.js runScheduled).
  const scheduled = useCollection(noData ? null : (isCoach ? "scheduled" : null), where("teamId", "==", activeTeamId), orderBy("sendAt"));
  const addScheduled = (data) =>
    addDoc(collection(db, "scheduled"), {
      ...data,
      teamId: activeTeamId,
      sent: false,
      createdByUid: user.uid,
      createdByName: user.name,
      createdByInitials: user.initials,
      createdAt: serverTimestamp(),
    });
  const deleteScheduled = (id) => deleteDoc(doc(db, "scheduled", id));
  const pinChatGroup = (id, pinned) => updateDoc(doc(db, "chatGroups", id), { pinned: !!pinned });

  // Custom push notifications. The coach sends one now or schedules it, and
  // both paths store a doc in `pushNotifications` for the `runScheduled`
  // runner, which also handles the daily wellness auto-nudge. Team-scoped,
  // same audience pattern as announcements.
  const pushNotifications = useCollection(noData ? null : (isCoach ? "pushNotifications" : null), where("teamId", "==", activeTeamId), orderBy("sendAt", "desc"));
  const addPushNotification = (data) =>
    addDoc(collection(db, "pushNotifications"), {
      ...data,
      teamId: activeTeamId,
      status: "scheduled",
      createdByUid: user.uid,
      createdByName: user.name,
      createdAt: serverTimestamp(),
    });
  const deletePushNotification = (id) => deleteDoc(doc(db, "pushNotifications", id));
  // "Send now" queues a pushNotifications doc with sendAt = now; the
  // onPushNotificationCreated Cloud Function sends it the moment it's
  // written (the 1-minute sweep is only a safety net).
  const sendPushNotificationNow = async ({ title, body, audienceKeys, visibleTo }) => {
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })();
    await addPushNotification({ title, body, audienceKeys, visibleTo, sendAt: serverTimestamp(), recurrence: { type: "none", time: "", days: [] }, tz });
  };

  // Documents: nudge the players who haven't signed one yet.
  const remindToSign = (d, uids) => {
    const visibleTo = { groupIds: [], uids };
    return sendPushNotificationNow({ title: "Document to sign", body: `Please sign "${d.title}" — open the app, it's on your Home screen.`, visibleTo, audienceKeys: audienceKeysFor(visibleTo, groupsList) });
  };

  // One-time, idempotent backfill: stamp `audienceKeys` onto any event/channel/
  // message created before server-side visibility existed. Without it the
  // players' array-contains-any query would skip field-less legacy docs and
  // they'd vanish. Runs only for the coach (who can write all three), once per
  // session, and self-terminates once nothing is missing. Legacy events/channels
  // resolve from their saved visibleTo; messages inherit their channel's keys
  // (Team / unknown channel → everyone), matching today's all-readable behaviour.
  const backfilledRef = useRef(false);
  useEffect(() => {
    if (!isCoach || backfilledRef.current) return;
    // Right after a team switch the lists can still hold the other team's
    // docs (events vs. groups from different teams would stamp the wrong
    // audience). Wait until everything belongs to the team being viewed.
    if (isLoading(eventsRaw) || isLoading(groupsList) || isLoading(chatGroups)) return;
    const otherTeam = (x) => x.teamId && x.teamId !== activeTeamId;
    if (eventsRaw.some(otherTeam) || groupsList.some(otherTeam) || chatGroups.some(otherTeam)) return;
    const updates = [];
    eventsRaw.forEach((e) => {
      if (e.audienceKeys === undefined) updates.push({ ref: doc(db, "events", e.id), data: { audienceKeys: audienceKeysFor(e.visibleTo, groupsList) } });
    });
    chatGroups.forEach((c) => {
      if (c.audienceKeys === undefined) updates.push({ ref: doc(db, "chatGroups", c.id), data: { audienceKeys: audienceKeysFor(c.visibleTo, groupsList) } });
    });
    messages.forEach((m) => {
      if (m.audienceKeys === undefined) {
        const ch = m.channel && m.channel !== "team" ? chatGroups.find((c) => c.id === m.channel) : null;
        updates.push({ ref: doc(db, "messages", m.id), data: { audienceKeys: ch?.audienceKeys?.length ? ch.audienceKeys : ["*"] } });
      }
    });
    if (updates.length === 0) return;
    backfilledRef.current = true;
    (async () => {
      try {
        for (let i = 0; i < updates.length; i += 400) {
          const batch = writeBatch(db);
          updates.slice(i, i + 400).forEach((u) => batch.update(u.ref, u.data));
          await batch.commit();
        }
      } catch {
        backfilledRef.current = false; // let it retry on the next render
      }
    })();
  }, [isCoach, eventsRaw, chatGroups, messages, groupsList, activeTeamId]);

  // Direct messages with the team's coach. Players read only their own
  // thread; a team coach reads all threads on their team; the org admin
  // (a coach of every team) reads and writes all threads (2026-11-30).
  const dms = useCollection(
    noData ? null : (user ? "dms" : null),
    where("teamId", "==", activeTeamId),
    ...(isTeamCoach || user?.role === "orgAdmin" ? [] : [where("threadId", "==", user?.uid || "_")]),
    orderBy("createdAt", "desc"),
    limit(msgLimit),
  );
  const addDM = (text, threadId, { attachment } = {}) => {
    const data = {
      teamId: activeTeamId,
      threadId,
      senderUid: user.uid,
      senderName: user.name,
      isCoach: user.role === "admin" || user.role === "orgAdmin",
      text: (text || "").trim(),
      readBy: { [user.uid]: serverTimestamp() },
      createdAt: serverTimestamp(),
    };
    // Photos/videos/files in a DM live on the DM doc itself — never in the
    // channel `messages` collection, where they would be team-visible.
    if (attachment) data.attachment = attachment;
    return addDoc(collection(db, "dms"), data);
  };
  // Mark DM messages read (readBy only — same pattern as channel messages).
  const markDMsRead = async (ids) => {
    if (!ids?.length) return;
    await commitInChunks(ids, (b, id) => b.update(doc(db, "dms", id), {
      [`readBy.${user.uid}`]: serverTimestamp(),
    }));
  };

  // Quote of the Day — latest coach-posted quote; posting one fans out a push.
  const quotes = useCollection(noData ? null : ("quotes"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  const todayQuote = quotes[0] || null;
  const addQuote = ({ text, author }) =>
    addDoc(collection(db, "quotes"), { teamId: activeTeamId, text, author: author || "", createdByName: user.name, createdAt: serverTimestamp() });

  // Total unread chat messages for this user → number badge on the Chat tab.
  // Mirrors the inbox: channel messages not sent by me and not yet in readBy,
  // plus DM messages not sent by me and not yet in readBy.
  const chatUnread = useMemo(
    () => {
      // The program admin loads every coach–player DM; only threads they've
      // written in count as theirs. A coach's own-side messages never count.
      const mine = user?.role === "orgAdmin" ? new Set(dms.filter((d) => d.senderUid === user.uid).map((d) => d.threadId)) : null;
      const staff = user?.role === "admin" || user?.role === "orgAdmin";
      return messages.filter((m) => m.senderUid !== user?.uid && !m.readBy?.[user?.uid]).length
        + dms.filter((d) => d.senderUid !== user?.uid && !d.readBy?.[user?.uid] && !(staff && d.isCoach) && (!mine || mine.has(d.threadId))).length;
    },
    [messages, dms, user],
  );

  // App icon badge = unread chat messages, like WhatsApp.
  useEffect(() => { if (user) syncAppBadge(chatUnread); }, [user, chatUnread]);
  // Wellness answers in progress. Tied to the day they were picked on, so a
  // half-filled check-in from yesterday isn't sent as today's.
  // Team intro video: once a day after sign-in (see components/Intro).
  const [introOn, setIntroOn] = useState(shouldPlayIntro);
  const [checkinRaw, setCheckinRaw] = useState({ energy: 0, soreness: 0, tiredness: 0, day: today });
  const checkin = checkinRaw.day === today ? checkinRaw : { energy: 0, soreness: 0, tiredness: 0, day: today };
  const setCheckin = (c) => setCheckinRaw({ ...c, day: today });

  // The branded loading screen lives in index.html (it shows before any app
  // code loads). Keep it up while auth/profile loads, then fade it out.
  useEffect(() => { if (!loading) window.__hideSplash?.(); }, [loading]);
  if (loading) {
    return <div className="min-h-screen bg-ink-950" />;
  }
  if (!user) return <LoginScreen externalError={authError} clearExternalError={clearError} emailLinkPending={emailLinkPending} onCompleteEmailLink={completeEmailLink} />;
  // Locked door: drill-library-only accounts (role drillBuilder, or any role
  // outside the three team roles) see the no-access screen instead of the
  // app shell — no team views render, and every subscription above was
  // skipped (lockedOut ? null), so no team data is fetched behind it.
  if (lockedOut) return <NoAccessScreen user={user} />;

  // Force a real first+last name before using the app (auto name = email prefix).
  const emailPrefix = (user.email || "").split("@")[0];
  const needsProfile = !user.name || user.name.trim() === emailPrefix || !user.name.trim().includes(" ");
  // The live profile (useAuth) picks up the saved name — no reload needed.
  if (needsProfile) return <NameGate user={user} />;

  // "View as player" preview — a real coach can drop their effective role to
  // player to see exactly what the team sees. Identity (uid/name) stays real.
  const realIsAdmin = user.role === "admin" || user.role === "orgAdmin";
  // An org admin gets the full coach UI (same tabs/buttons as a coach); the
  // team switcher above is what scopes them to one team at a time.
  const effUser = previewAsPlayer && realIsAdmin
    ? { ...user, role: "player" }
    : user.role === "orgAdmin"
      ? { ...user, role: "admin" }
      : user;

  // "Published to players": players (and a coach previewing as a player)
  // only get the practice plans a coach has published.
  const shownPractices = effUser.role === "admin" || isLoading(practices) ? practices : practices.filter(planPublished);

  // Both roles get a slim 5-tab nav. Workouts/Nutrition/Videos live under a
  // single "Train" hub so coaches aren't juggling three training-content tabs
  // (they keep every create/manage ability inside each Train sub-page).
  const coachTabs = [
    { id: "home", label: "Home", icon: Home, title: "Home" },
    { id: "practice", label: "Coach", icon: ClipboardList, title: "Coach Center" },
    { id: "calendar", label: "Schedule", icon: CalendarIcon, title: "Schedule" },
    { id: "train", label: "Train", icon: Dumbbell, title: "Train" },
    { id: "messages", label: "Chat", icon: MessageCircle, title: "Team Chat" },
  ];
  const playerTabs = [
    { id: "home", label: "Today", icon: Home, title: "Today" },
    // Same order as the coach tabs (Schedule before Train).
    { id: "calendar", label: "Schedule", icon: CalendarIcon, title: "Schedule" },
    { id: "train", label: "Train", icon: Dumbbell, title: "Train" },
    { id: "messages", label: "Chat", icon: MessageCircle, title: "Team Chat" },
  ];
  // Player Hub (v2.2): players get Home · Schedule · Train · Performance ·
  // Team. Chat lives in Team (same "messages" id, so old ?tab=messages links
  // and badges keep working). Team managers keep the four-tab layout.
  const hubTabs = [
    { id: "home", label: "Home", icon: Home, title: "Home" },
    { id: "calendar", label: "Schedule", icon: CalendarIcon, title: "Schedule" },
    { id: "train", label: "Train", icon: Dumbbell, title: "Train" },
    { id: "performance", label: "Performance", icon: BarChart3, title: "Performance" },
    { id: "messages", label: "Team", icon: Users, title: "Team Room" },
  ];
  const isHub = effUser.role === "player";
  // Coach Hub (v2.3): Today · Practice · Match · Insights · Team. Calendar,
  // chat and Train pages stay reachable as routes (old links, push
  // notifications) and light up the tab they now live under.
  const isCoachHub = effUser.role === "admin" && coachHubOn;
  const coachHubTabs = [
    { id: "home", label: "Today", icon: Home, title: "Today" },
    { id: "practice", label: "Practice", icon: ClipboardList, title: "Practice" },
    { id: "match", label: "Match", icon: Flag, title: "Match" },
    { id: "insights", label: "Insights", icon: BarChart3, title: "Insights" },
    { id: "team", label: "Team", icon: Users, title: "Team" },
  ];
  const COACH_ROUTE_TAB = { messages: "team", calendar: "team", train: "practice" };
  const COACH_TOOL_TAB = { practice: "practice", gameday: "match", stats: "match", intel: "insights", roster: "team", calendar: "team", documents: "team", announcements: "team" };
  const tabs = isCoachHub ? coachHubTabs : effUser.role === "admin" ? coachTabs : isHub ? hubTabs : playerTabs;
  // Old "open this game" links (Coach Center → Game Stats) open in Match.
  if (isCoachHub && statsFocus && tab === "practice") {
    setCoachView({ tool: "stats", at: statsFocus.at, gameId: statsFocus.gameId });
    setStatsFocus(null);
    setTab("match");
  }
  // Videos (film) live under Insights for coaches; the rest of Train under Practice.
  // Old Videos / Documents links (Train sub-pages) open inside Team for
  // players, with the same item selected.
  if (isHub && tab === "train" && (trainView === "videos" || trainView === "library")) {
    setTeamView(trainView);
    setTrainView(null);
    setTab("messages");
  }
  const myJersey = isHub ? jerseyFor(effUser, activeTeamId) : "";
  const nowHM = new Date().toLocaleTimeString("en-GB", { timeZone: "America/Phoenix", hour: "2-digit", minute: "2-digit" });
  // Push links: ?chat=<channel id> for group chats; ?dm=<threadId> for a
  // direct message (a player's own thread is "coach-dm"; a coach opens the
  // player's thread as dm:<threadId>).
  const hubChannel = chatFocus?.chat || (chatFocus?.dm ? "coach-dm" : null);
  const coachChannel = chatFocus?.chat || (chatFocus?.dm ? `dm:${chatFocus.dm}` : null);
  // Fall back to the first tab if the active one isn't available to this role
  // (e.g. a coach previewing as a player while on the Practice tab).
  const activeTab = tabs.some((t) => t.id === tab) || (isCoachHub && COACH_ROUTE_TAB[tab]) ? tab : "home";
  const navTab = isCoachHub ? (activeTab === "train" && trainView === "videos" ? "insights" : COACH_ROUTE_TAB[activeTab] || activeTab) : activeTab;
  const title = activeTab === "messages" && isCoachHub ? "Team Chat" : activeTab === "calendar" && isCoachHub ? "Calendar" : (tabs.find((t) => t.id === navTab) || tabs[0]).title;


  return (
    <MaxesContext.Provider value={maxesCtx}>
    {introOn && <Intro onDone={() => setIntroOn(false)} />}
    <div
      className="app-shell min-h-screen min-h-dvh flex justify-center relative"
      style={{ backgroundColor: COLORS.bg }}
    >
      <Toaster />
      {/* The live region stays mounted so screen readers hear each banner;
          the banner itself is a plain button inside it. */}
      <div role="status" aria-live="polite">
      {inAppBanner && (
        <button
          key={inAppBanner.id}
          onClick={() => { if (inAppBanner.game) openGameStats(inAppBanner.game); else if (inAppBanner.tab) { if (inAppBanner.chat) setChatFocus({ ...inAppBanner.chat, at: Date.now() }); routeToTab(inAppBanner.tab); } setInAppBanner(null); }}
          className="fixed left-3 right-3 z-[9000] flex items-start gap-3 text-left rounded-2xl bg-ink-800 border border-line-strong px-3.5 py-3 sm:max-w-sm sm:left-auto motion-reduce:!animate-none"
          style={{ top: "calc(10px + env(safe-area-inset-top))", animation: "banner-in .35s cubic-bezier(.2,.9,.3,1.2)" }}
        >
          <img src="/brand/favicon.png" alt="" className="w-9 h-9 rounded-xl flex-shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-white truncate">{inAppBanner.title}</span>
              <span className="text-[12px] text-zinc-500 flex-shrink-0">now</span>
            </span>
            {inAppBanner.body && <span className="block text-[13px] text-zinc-300 leading-snug line-clamp-2">{inAppBanner.body}</span>}
          </span>
        </button>
      )}
      </div>
      {/* Fixed-inset app shell: a definite viewport height (top/bottom 0) that
          iOS lays out reliably — a flex column with an internal-scroll <main>
          and an in-flow bottom nav that can't scroll away. Centered without a
          transform so full-screen `fixed inset-0` modals still cover the page.
          Responsive: phone keeps the 28rem column; iPad (md) widens to 42rem;
          laptop (lg) goes full-width with a left sidebar nav instead of the
          bottom tabs. */}
      <div className="w-full max-w-md md:max-w-2xl lg:max-w-none md:border-x md:border-line lg:border-x-0 flex flex-col lg:flex-row z-10" style={{ position: "fixed", top: 0, bottom: 0, left: 0, right: 0, margin: "0 auto", backgroundColor: COLORS.bg }}>
        {/* Desktop sidebar — laptop and wider only. Phone and iPad keep the
            bottom tabs. Carries the brand, the team switcher (multi-team
            users only) and the nav, so the content column can go wide. */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 bg-ink-900 border-r border-line z-20">
          <div className="px-5 pt-6 pb-5 flex items-center gap-3 border-b border-line">
            <img src="/brand/logo-white.png" alt="" className="w-11 h-11 object-contain" />
            <div className="min-w-0">
              <div className="font-display text-[24px] text-white">Brophy Soccer</div>
              <div className="text-[13px] font-medium truncate text-brand-text mt-0.5">{getTeam(activeTeamId).name}</div>
            </div>
          </div>
          {canSeeMultipleTeams && (
            <div className="px-4 pt-4 flex flex-col gap-1.5">
              {visibleTeams.map((t) => {
                const active = t.id === activeTeamId;
                return (
                  <button key={t.id} onClick={() => switchTeam(t.id)} aria-pressed={active} className={`press text-left px-3 min-h-[44px] rounded-xl font-display text-[20px] pt-0.5 border ${active ? "bg-brand border-transparent text-white" : "bg-ink-850 border-line text-zinc-400 hover:text-white"}`}>
                    {t.shortName}
                  </button>
                );
              })}
            </div>
          )}
          <nav className="flex-1 px-3 pt-4 flex flex-col gap-1 overflow-y-auto">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = navTab === t.id;
              const badge = t.id === "messages" || (isCoachHub && t.id === "team") ? chatUnread : 0;
              return (
                <button key={t.id} onClick={() => { setTrainView(null); setTeamView(null); setCoachView(null); setChatFocus(null); setLibraryFocus(null); setVideoFocus(null); setStatsFocus(null); setTab(t.id); }} aria-current={active ? "page" : undefined} className={`relative flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-[15px] font-semibold text-left transition-colors ${active ? "bg-ink-800 text-white" : "text-zinc-400 hover:text-white hover:bg-ink-850"}`}>
                  {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-brand-bright" aria-hidden="true" />}
                  <span className="relative">
                    <Icon className={`w-5 h-5 ${active ? "text-brand-text" : "text-zinc-400"}`} strokeWidth={active ? 2.25 : 2} />
                    {badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 text-[11px] font-bold text-white rounded-full px-1 min-w-[18px] h-[18px] flex items-center justify-center leading-none bg-brand-bright border-2 border-ink-900 tabular-nums">{badge > 99 ? "99+" : badge}</span>
                    )}
                  </span>
                  {t.label}
                </button>
              );
            })}
          </nav>
          <div className="p-3 border-t border-line">
            <button onClick={() => setSettingsOpen(true)} className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-ink-800 text-left">
              <Avatar photoURL={effUser.photoURL} initials={effUser.initials} size={36} />
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-white truncate">{effUser.name}</span>
                <span className="block text-[12px] text-zinc-400 truncate">{previewAsPlayer ? "Viewing as player" : user.role === "orgAdmin" ? "Program Admin" : effUser.role === "admin" ? "Coach" : effUser.role === "statistician" ? "Team manager" : "Player"} · {getTeamShortName(activeTeamId)}</span>
              </span>
            </button>
          </div>
        </aside>
        {/* Content column — the phone/tablet column and the desktop content area. */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Clears the iPhone status bar / notch (the page runs edge to edge). */}
        <div className="lg:hidden flex-shrink-0 bg-ink-900" style={{ height: "env(safe-area-inset-top)" }} aria-hidden="true" />
        {updateReady && <UpdateBanner onReload={reload} color={COLORS.primary} />}
        <Header title={title} user={effUser} onChat={isCoachHub && activeTab !== "messages" ? () => { setCoachView(null); setTrainView(null); setTab("messages"); } : null} chatUnread={chatUnread} jersey={isHub ? myJersey : null} onAvatarClick={() => (isHub ? setProfileOpen(true) : setSettingsOpen(true))} refreshing={firestoreSyncing} stale={firestoreStale} />
        {canSeeMultipleTeams && <TeamSwitcher teams={visibleTeams} activeTeamId={activeTeamId} onSelect={switchTeam} />}
        {settingsOpen && <SettingsModal user={user} onClose={() => setSettingsOpen(false)} onSignOut={() => signOutUser(user.uid)} onReplayTour={() => { setSettingsOpen(false); setShowTour(true); }} onRefresh={() => { setSettingsOpen(false); resyncFirestore(); }} onPreview={effUser.role === "admin" ? () => { setSettingsOpen(false); setPreviewAsPlayer(true); setTab("home"); } : null} isOrgAdmin={user.role === "orgAdmin"} orgUsers={orgUsers} setUserRoleAndTeams={setUserRoleAndTeams} />}
        {!tourOpen && <PushApprovalSheet user={user} />}
        {profileOpen && isHub && <PlayerProfileSheet user={effUser} activeTeamId={activeTeamId} positionsByUid={positionsByUid} jersey={myJersey} onClose={() => setProfileOpen(false)} onOpenSettings={() => { setProfileOpen(false); setSettingsOpen(true); }} />}
        <WelcomeTour key={tourOpen ? "tour-open" : "tour-closed"} open={tourOpen} role={effUser.role} onClose={closeTour} user={user} onUploadPhoto={uploadOwnPhoto} />
        {previewAsPlayer && realIsAdmin && (
          <button onClick={() => setPreviewAsPlayer(false)} className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2 text-[13px] font-semibold text-white bg-brand/25 border-b border-brand/50 hover:bg-brand/35">
            <Eye className="w-4 h-4 text-brand-text" /> Viewing as a player · Tap to go back
          </button>
        )}
        <main className="flex-1 min-h-0 overflow-y-auto pb-4">
          <Suspense fallback={<ScreenLoading />}>
          {/* Desktop content cap: the column goes wide on a laptop, but the
              pages stay readable (and the pitch stays usable) at 72rem. */}
          <div className="w-full lg:max-w-6xl lg:mx-auto h-full flex flex-col">
          {activeTab === "home" && isCoachHub && (
            <CoachToday activeTeamId={activeTeamId} todayKey={today} nowHM={nowHM} events={events} liveGames={liveGames} practices={shownPractices}
              players={allUsers.filter((u) => u.role === "player")}
              rosterSize={teamPeopleOf(invites, allUsers).filter((p) => p.role === "player").length}
              pendingInvites={(() => { const signed = new Set(allUsers.map((u) => (u.email || "").toLowerCase())); return invites.filter((inv) => inv.email && !signed.has(inv.email.toLowerCase())).length; })()}
              chatUnread={chatUnread}
              actions={{
                openTracker: (gameId) => { setTab("match"); openCoachTool("stats", gameId ? { gameId } : {}); },
                openGameDay: () => { setTab("match"); openCoachTool("gameday"); },
                openPlan: (planId) => { setTab("practice"); openCoachTool("practice", { planId }); },
                openPractice: () => { setTab("practice"); openCoachTool("practice"); },
                openCalendar: () => setTab("calendar"),
                openRoster: () => { setTab("team"); openCoachTool("roster"); },
                openChat: () => setTab("messages"),
              }} />
          )}
          {activeTab === "home" && effUser.role === "admin" && !isCoachHub && liveGames.length > 0 && (
            <div className="px-4 pt-4 -mb-1 space-y-2">
              {liveGames.map((g) => (
                <button key={g.id} onClick={() => openGameStats(g.id)} className="press relative w-full overflow-hidden rounded-2xl border border-brand/60 bg-ink-850 hover:bg-ink-800 p-4 text-white flex items-center gap-3 text-left">
                  <span className="absolute left-0 top-0 bottom-0 w-1 bg-brand-bright" aria-hidden="true" />
                  <span className="flex flex-col items-center justify-center w-12 flex-shrink-0">
                    <span className="flex items-center gap-1.5 text-[12px] font-bold text-brand-text"><span className="w-2 h-2 rounded-full bg-brand-bright animate-pulse" aria-hidden="true" />LIVE</span>
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display text-[24px] truncate">{g.homeAway === "away" ? "@ " : "vs "}{g.opponent}</span>
                    <span className="block text-[13px] text-zinc-400 truncate mt-0.5">{g.createdByName ? `${g.createdByName} is tracking` : "Being tracked"} · tap to watch the stats live</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-zinc-400" />
                </button>
              ))}
            </div>
          )}
          {activeTab === "home" && effUser.role === "admin" && <HomePage hideGreeting={isCoachHub} groups={groupsList} addGroup={addGroup} updateGroupMembers={updateGroupMembers} deleteGroup={deleteGroup} user={effUser} isOrgAdmin={user.role === "orgAdmin"} practices={shownPractices} announcements={announcements} addAnnouncement={addAnnouncement} updateAnnouncement={updateAnnouncement} togglePinAnnouncement={togglePinAnnouncement} deleteAnnouncement={deleteAnnouncement} events={events} wellness={wellness} wellnessHistory={wellnessHistory} wellnessLoading={isLoading(wellnessRaw)} invites={invites} addInvite={addInvite} removeInvite={removeInvite} addInvitesBatch={addInvitesBatch} setInviteRole={setInviteRole} inviteLinks={inviteLinks} addInviteLink={addInviteLink} removeInviteLink={removeInviteLink} documents={documents} addDocument={addDocument} deleteDocument={deleteDocument} signDocument={signDocument} allUsers={allUsers} requestProfileUpdate={requestProfileUpdate} pushNotifications={pushNotifications} addPushNotification={addPushNotification} deletePushNotification={deletePushNotification} sendPushNotificationNow={sendPushNotificationNow} activeTeamId={activeTeamId} todayQuote={todayQuote} addQuote={addQuote} />}
          {activeTab === "home" && effUser.role !== "admin" && <div className="px-4 pt-4 -mb-1 empty:hidden"><PushPrompt user={effUser} /></div>}
          {activeTab === "home" && effUser.role !== "admin" && <LatestGameCard mode={isHub ? "keeper" : "card"} user={effUser} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} isStatKeeper={isStatKeeper} statKeepers={statKeepers} lineups={lineups} />}
          {activeTab === "home" && effUser.role !== "admin" && <PlayerTodayPage user={effUser} events={events} announcements={announcements} checkin={checkin} setCheckin={setCheckin} submitWellness={submitWellness} wellnessLoggedToday={wellnessLoggedToday} myWellness={myWellnessToday} loggedToday={loggedToday} waterCups={waterCups} setWaterCups={setWaterCups} documents={documents} signDocument={signDocument} onOpenTrain={(v) => { setTrainView(v); setTab("train"); }} onOpenSchedule={() => setTab("calendar")} practices={shownPractices} activeTeamId={activeTeamId} todayQuote={todayQuote} addQuote={addQuote} nutritionTarget={myNutritionGoal} nutritionTotals={myNutritionTotals} profilePrompt={profilePrompt} onOpenProfile={() => setSettingsOpen(true)} onUploadPhoto={uploadOwnPhoto}  hub={isHub ? {
            jersey: myJersey,
            event: isLoading(events) ? null : nextEvent(events, today, nowHM),
            upNext: <UpNextCard events={isLoading(events) ? [] : events} todayKey={today} nowHM={nowHM} onOpen={() => setTab("calendar")} />,
            afterCheckin: (
              <>
                <MyFocusCard uid={user.uid} onOpen={() => { setTrainView(null); setTab("train"); }} />
                <MyWeek user={effUser} activeTeamId={activeTeamId} lifts={athleteLifts} todayKey={today} onOpenTrain={() => { setTrainView("gym"); setTab("train"); }} onOpenPerformance={() => setTab("performance")} />
              </>
            ),
          } : null} />}
          {activeTab === "train" && (
            trainView ? (
              <div>
                <div className="px-2 pt-2"><button onClick={() => { if (isCoachHub) setTab(trainView === "videos" ? "insights" : trainView === "library" ? "team" : "practice"); setTrainView(null); setLibraryFocus(null); setVideoFocus(null); }} className="min-h-[44px] px-2 text-[15px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1"><ChevronLeft className="w-5 h-5" /> {isCoachHub ? (trainView === "videos" ? "Insights" : trainView === "library" ? "Team" : "Practice") : "Train"}</button></div>
                <AthleteArea area={trainView} {...trainAreaHero} />
                {trainView === "gym" && <GymPage user={effUser} players={allUsers.filter((u) => u.role === "player").map((u) => ({ id: u.id || u.uid, name: u.name || u.email || "Player" }))} myWorkouts={myWorkouts} addMyWorkout={addMyWorkout} updateMyWorkout={updateMyWorkout} deleteMyWorkout={deleteMyWorkout} teamWorkouts={teamWorkouts} addTeamWorkout={addTeamWorkout} updateTeamWorkout={updateTeamWorkout} deleteTeamWorkout={deleteTeamWorkout} customExercises={customExercises} addCustomExercise={addCustomExercise} updateCustomExercise={updateCustomExercise} deleteCustomExercise={deleteCustomExercise} seedLifts={seedLifts} seedTeamWorkouts={seedTeamWorkouts} />}
                {trainView === "touches" && <BallWorkPage key={activeTeamId} isCoach={isCoach} drills={drills} picks={skill.picks} addPick={skill.addPick} updatePick={skill.updatePick} removePick={skill.removePick} />}
                {trainView === "nutrition" && <NutritionPage user={effUser} recipes={recipes} addRecipe={addRecipe} updateRecipe={updateRecipe} deleteRecipe={deleteRecipe} importRecipes={importRecipes} seedRecipes={seedRecipes} categories={categories} addCategory={addCategory} logged={logged} addLog={addLog} updateLog={updateLog} deleteLog={deleteLog} waterCups={waterCups} setWaterCups={setWaterCups} myNutritionGoal={myNutritionGoal} myNutritionTotals={myNutritionTotals} saveMyNutritionGoal={saveMyNutritionGoal} clearMyNutritionGoal={clearMyNutritionGoal} savedFoods={savedFoods} addSavedFood={addSavedFood} deleteSavedFood={deleteSavedFood} />}
                {trainView === "library" && <LibraryPage key={libraryFocus?.at || 0} focus={libraryFocus} chatGroups={chatGroups} onSendToChat={sendLibraryToChat} user={effUser} items={libraryItems} activeTeamId={activeTeamId} addItem={addLibraryItem} updateItem={updateLibraryItem} deleteItem={deleteLibraryItem} />}
                {trainView === "videos" && <VideosPage key={videoFocus?.at || 0} focus={videoFocus} chatGroups={chatGroups} onSendToChat={sendLibraryToChat} user={effUser} videos={videos} addVideo={addVideo} updateVideo={updateVideo} deleteVideo={deleteVideo} importVideos={importVideos} videoFolders={videoFolderDocs} addVideoFolder={addVideoFolder} renameVideoFolder={renameVideoFolder} deleteVideoFolder={deleteVideoFolder} />}
              </div>
            ) : <TrainHub onPick={setTrainView} hide={isHub ? ["videos", "library"] : []} info={{
              touches: Array.isArray(skill.picks) && skill.picks.length ? `${skill.picks.length} from your coaches` : "",
              gym: teamWorkouts.length ? `${teamWorkouts.length} team workout${teamWorkouts.length === 1 ? "" : "s"} ready` : "",
              nutrition: `Water today: ${waterCups} cup${waterCups === 1 ? "" : "s"}${recipes.length ? ` · ${recipes.length} recipes` : ""}`,
              videos: videos.length ? `${videos.length} video${videos.length === 1 ? "" : "s"}` : "",
              library: libraryItems.length ? `${libraryItems.length} file${libraryItems.length === 1 ? "" : "s"}` : "",
            }}>
              {effUser.role === "player" && user?.uid && !noData && (
                <AthleteOS key={user.uid + today} uid={user.uid} today={today}
                  lifts={athleteLifts} proteinTarget={myNutritionGoal?.protein} foods={logged.map(l=>({date:formatDayKey(l.createdAt),p:l.p}))} wellness={wellnessLoggedToday} checkin={wellnessLoggedToday ? myWellnessToday : null} food={loggedToday} water={waterCups} onPick={setTrainView} />
              )}
            </TrainHub>
          )}
          {activeTab === "performance" && isHub && (
            <PlayerPerformancePage user={effUser} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} isStatKeeper={isStatKeeper} statKeepers={statKeepers} lineups={lineups}
              onOpenProfile={() => setProfileOpen(true)} onOpenFilm={() => { setTeamView("videos"); setTab("messages"); }} onOpenFocus={() => { setTrainView(null); setTab("train"); }} />
          )}
          {activeTab === "practice" && effUser.role === "admin" && !isCoachHub && (
            <CoachCenterPage
              key={statsFocus?.at || 0}
              initialView={statsFocus ? "stats" : null}
              liveGameCount={liveGames.length}
              practiceProps={{ user: { ...effUser, isOrgAdmin: user.role === "orgAdmin" }, drills, addDrill, updateDrill, deleteDrill, practices, addPractice, updatePractice, deletePractice, programs, sharedPrograms, copyProgram, loadPlans, addProgram, updateProgram, deleteProgram, importEvents, events }}
              gameDayProps={{ user: effUser, lineups, addLineup, updateLineup, deleteLineup, allUsers, invites, chatGroups, postLineupImage, lineupLogo: lineupLogo?.url || "", setLineupLogo, teamShortName: getTeamShortName(activeTeamId), activeTeamId, positionsByUid }}
              gameStatsProps={{ user: effUser, startGameId: statsFocus?.gameId || null, activeTeamId, allUsers, lineups, positionsByUid, isCoach, canRecord: isCoach || isStatKeeper, statKeepers, setStatKeepers, onSendReport: postGameReport }}
              rosterProps={{ user: effUser, isOrgAdmin: user.role === "orgAdmin", setUserRoleAndTeams, removeUser, invites, addInvite, removeInvite, addInvitesBatch, setInviteRole, inviteLinks, addInviteLink, removeInviteLink, allUsers, requestProfileUpdate, activeTeamId, positionsByUid, setPlayerPosition }}
              calendarProps={{ user: effUser, events, practices: shownPractices, teamWorkouts, personalEvents, addEvent, updateEvent, addPersonalEvent, updatePersonalEvent, deleteEvent, deletePersonalEvent, importEvents, groups: groupsList, addGroup, updateGroupMembers, deleteGroup, invites, allUsers, chatGroups }}
              documentsProps={{ user: effUser, documents, rosterCount: teamPeopleOf(invites, allUsers).filter((p) => p.role === "player").length, onUpload: addDocument, onDelete: deleteDocument, onSign: signDocument, roster: allUsers.filter((u) => u.role === "player").map((u) => ({ id: u.id, name: u.name || u.email || "Player" })), onRemind: remindToSign }}
              announcementsProps={{ announcements, addAnnouncement, updateAnnouncement, togglePinAnnouncement, deleteAnnouncement }}
            />
          )}
          {isCoachHub && coachView && COACH_TOOL_TAB[coachView.tool] === activeTab && (
            <CoachCenterPage
              key={coachView.at}
              initialView={coachView.tool}
              onExit={() => setCoachView(null)}
              exitLabel={(tabs.find((t) => t.id === activeTab) || tabs[0]).title}
              liveGameCount={liveGames.length}
              practiceProps={{ openPlanId: coachView?.planId || null, user: { ...effUser, isOrgAdmin: user.role === "orgAdmin" }, drills, addDrill, updateDrill, deleteDrill, practices, addPractice, updatePractice, deletePractice, programs, sharedPrograms, copyProgram, loadPlans, addProgram, updateProgram, deleteProgram, importEvents, events }}
              gameDayProps={{ user: effUser, lineups, addLineup, updateLineup, deleteLineup, allUsers, invites, chatGroups, postLineupImage, lineupLogo: lineupLogo?.url || "", setLineupLogo, teamShortName: getTeamShortName(activeTeamId), activeTeamId, positionsByUid }}
              gameStatsProps={{ user: effUser, startGameId: coachView?.gameId || null, activeTeamId, allUsers, lineups, positionsByUid, isCoach, canRecord: isCoach || isStatKeeper, statKeepers, setStatKeepers, onSendReport: postGameReport }}
              rosterProps={{ user: effUser, isOrgAdmin: user.role === "orgAdmin", setUserRoleAndTeams, removeUser, invites, addInvite, removeInvite, addInvitesBatch, setInviteRole, inviteLinks, addInviteLink, removeInviteLink, allUsers, requestProfileUpdate, activeTeamId, positionsByUid, setPlayerPosition }}
              calendarProps={{ user: effUser, events, practices: shownPractices, teamWorkouts, personalEvents, addEvent, updateEvent, addPersonalEvent, updatePersonalEvent, deleteEvent, deletePersonalEvent, importEvents, groups: groupsList, addGroup, updateGroupMembers, deleteGroup, invites, allUsers, chatGroups }}
              documentsProps={{ user: effUser, documents, rosterCount: teamPeopleOf(invites, allUsers).filter((p) => p.role === "player").length, onUpload: addDocument, onDelete: deleteDocument, onSign: signDocument, roster: allUsers.filter((u) => u.role === "player").map((u) => ({ id: u.id, name: u.name || u.email || "Player" })), onRemind: remindToSign }}
              announcementsProps={{ announcements, addAnnouncement, updateAnnouncement, togglePinAnnouncement, deleteAnnouncement }}
            />
          )}
          {isCoachHub && !coachView && activeTab === "practice" && (
            <CoachSection eyebrowText={`${getTeamShortName(activeTeamId)} / Sessions`} title="Practice" items={[
              { id: "plans", icon: ClipboardList, title: "Practice plans & drills", sub: `${practices.length} plans · ${programs.length} programs · drill library`, onClick: () => openCoachTool("practice") },
              { id: "touches", icon: Footprints, title: "Ball work", sub: Array.isArray(skill.picks) && skill.picks.length ? `${skill.picks.length} drills picked for players · solo touch drills` : "Pick drills players do on their own", onClick: () => { setTrainView("touches"); setTab("train"); } },
              { id: "gym", icon: Dumbbell, title: "Workouts", sub: teamWorkouts.length ? `${teamWorkouts.length} team workouts · players' lift logs` : "Team workouts and lift logs", onClick: () => { setTrainView("gym"); setTab("train"); } },
              { id: "nutrition", icon: Apple, title: "Nutrition", sub: "Recipes and meal guidance", onClick: () => { setTrainView("nutrition"); setTab("train"); } },
            ]} top={<PracticeTabTop key={activeTeamId} events={events} practices={shownPractices} drills={drills} todayKey={today} nowHM={nowHM} updatePractice={updatePractice} onOpenPlan={(id) => openCoachTool("practice", { planId: id })} onAttachPlan={() => setTab("calendar")} />} />
          )}
          {isCoachHub && !coachView && activeTab === "match" && (
            <CoachSection eyebrowText={`${getTeamShortName(activeTeamId)} / Game day`} title="Match" items={[
              { id: "gameday", icon: Goal, title: "Line-up builder", sub: `${lineups.length} saved line-ups · formations · share`, onClick: () => openCoachTool("gameday") },
              { id: "stats", icon: Radio, title: "Track a game", sub: "Live tracker, finished games, reports and exports", onClick: () => openCoachTool("stats"), badge: <LiveDot n={liveGames.length} /> },
            ]} top={<MatchTabTop key={activeTeamId} user={effUser} activeTeamId={activeTeamId} events={events} todayKey={today} nowHM={nowHM} lineups={lineups} nameOf={(u) => allUsers.find((x) => (x.id || x.uid) === u)?.name || "A player"} onOpenLineups={() => openCoachTool("gameday")} onOpenGame={(id) => openCoachTool("stats", { gameId: id })} />} />
          )}
          {isCoachHub && !coachView && activeTab === "insights" && (
            <InsightsTab key={activeTeamId} user={effUser} activeTeamId={activeTeamId} dev={coachDev} positionsByUid={positionsByUid}
              players={allUsers.filter((p) => p.role === "player" && (p.teamIds || []).includes(activeTeamId))}
              jerseyOf={(p) => jerseyFor(p, activeTeamId)}
              sectionItems={{ eyebrow: `${getTeamShortName(activeTeamId)} / Coaches only`, items: [
                { id: "intel", icon: Brain, title: "Intelligence", sub: "Players, passing, season trends, data quality", onClick: () => openCoachTool("intel") },
                { id: "season", icon: BarChart3, title: "Season stats", sub: "Every finished game, leaders and player reports", onClick: () => openCoachTool("stats") },
                { id: "film", icon: PlayCircle, title: "Film room", sub: videos.length ? `${videos.length} videos` : "Game film and clips", onClick: () => { setTrainView("videos"); setTab("train"); } },
              ] }} />
          )}
          {isCoachHub && !coachView && activeTab === "team" && (
            <CoachSection eyebrowText={`${getTeamShortName(activeTeamId)} / Staff`} title="Team" items={[
              { id: "chat", icon: MessageCircle, title: "Team chat", sub: "Channels, groups and player messages", onClick: () => setTab("messages"), badge: <CountBadge n={chatUnread} /> },
              { id: "roster", icon: Users, title: "Roster & invites", sub: "Players, coaches, positions and invite links", onClick: () => openCoachTool("roster") },
              { id: "calendar", icon: CalendarIcon, title: "Calendar", sub: "Practices, games, events and attendance", onClick: () => setTab("calendar") },
              { id: "announcements", icon: Megaphone, title: "Announcements", sub: `${announcements.length} posts`, onClick: () => openCoachTool("announcements") },
              { id: "documents", icon: FileText, title: "Forms & signatures", sub: `${documents.length} files to read or sign`, onClick: () => openCoachTool("documents") },
              { id: "library", icon: FolderOpen, title: "Library", sub: libraryItems.length ? `${libraryItems.length} playbooks, scouting and plans` : "Playbooks, scouting and plans", onClick: () => { setTrainView("library"); setTab("train"); } },
            ]} />
          )}

          {activeTab === "calendar" && <CalendarPage user={effUser} events={events} practices={shownPractices} teamWorkouts={teamWorkouts} personalEvents={personalEvents} addEvent={addEvent} updateEvent={updateEvent} addPersonalEvent={addPersonalEvent} updatePersonalEvent={updatePersonalEvent} deleteEvent={deleteEvent} deletePersonalEvent={deletePersonalEvent} importEvents={importEvents} groups={groupsList} addGroup={addGroup} updateGroupMembers={updateGroupMembers} deleteGroup={deleteGroup} invites={invites} allUsers={allUsers} chatGroups={chatGroups} />}
          {activeTab === "messages" && isHub && teamView && (
            <div>
              <div className="px-2 pt-2"><button onClick={() => { setTeamView(null); setLibraryFocus(null); setVideoFocus(null); }} className="min-h-[44px] px-2 text-[15px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1"><ChevronLeft className="w-5 h-5" /> Team room</button></div>
              <AthleteArea area={teamView} {...trainAreaHero} />
              {teamView === "library" && <LibraryPage key={libraryFocus?.at || 0} focus={libraryFocus} chatGroups={chatGroups} onSendToChat={sendLibraryToChat} user={effUser} items={libraryItems} activeTeamId={activeTeamId} addItem={addLibraryItem} updateItem={updateLibraryItem} deleteItem={deleteLibraryItem} />}
              {teamView === "videos" && <VideosPage key={videoFocus?.at || 0} focus={videoFocus} chatGroups={chatGroups} onSendToChat={sendLibraryToChat} user={effUser} videos={videos} addVideo={addVideo} updateVideo={updateVideo} deleteVideo={deleteVideo} importVideos={importVideos} videoFolders={videoFolderDocs} addVideoFolder={addVideoFolder} renameVideoFolder={renameVideoFolder} deleteVideoFolder={deleteVideoFolder} />}
            </div>
          )}
          {activeTab === "messages" && isHub && !teamView && <MessagesPage key={chatFocus?.at || "team-room"} initialChannel={hubChannel} listEyebrow={`${getTeamShortName(activeTeamId)} / Brophy`} listTitle="Team room" listFooter={<TeamResources videos={videos.length} documents={libraryItems.length} onOpen={setTeamView} />} onOpenDocument={openFromChat} renameChatGroup={renameChatGroup} user={effUser} activeTeamId={activeTeamId} hasOlderMessages={hasOlderMessages} onLoadOlder={loadOlderMessages} isOrgAdmin={user.role === "orgAdmin"} allUsers={allUsers} messages={messages} addMessage={addMessage} togglePinMessage={togglePinMessage} deleteMessage={deleteMessage} markMessagesRead={markMessagesRead} voteOnPoll={voteOnPoll} reactToMessage={reactToMessage} rosterCount={teamPeopleOf(invites, allUsers).length} chatGroups={chatGroups} addChatGroup={addChatGroup} deleteChatGroup={deleteChatGroup} updateChatGroup={updateChatGroup} onPinChannel={pinChatGroup} groups={groupsList} invites={invites} announcements={announcements} addAnnouncement={addAnnouncement} deleteAnnouncement={deleteAnnouncement} dms={dms} addDM={addDM} markDMsRead={markDMsRead} scheduled={scheduled} addScheduled={addScheduled} deleteScheduled={deleteScheduled} />}
          {activeTab === "messages" && !isHub && <MessagesPage key={chatFocus?.at || "chat"} initialChannel={coachChannel} onOpenDocument={openFromChat} renameChatGroup={renameChatGroup} user={effUser} activeTeamId={activeTeamId} hasOlderMessages={hasOlderMessages} onLoadOlder={loadOlderMessages} isOrgAdmin={user.role === "orgAdmin"} allUsers={allUsers} messages={messages} addMessage={addMessage} togglePinMessage={togglePinMessage} deleteMessage={deleteMessage} markMessagesRead={markMessagesRead} voteOnPoll={voteOnPoll} reactToMessage={reactToMessage} rosterCount={teamPeopleOf(invites, allUsers).length} chatGroups={chatGroups} addChatGroup={addChatGroup} deleteChatGroup={deleteChatGroup} updateChatGroup={updateChatGroup} onPinChannel={pinChatGroup} groups={groupsList} invites={invites} announcements={announcements} addAnnouncement={addAnnouncement} deleteAnnouncement={deleteAnnouncement} dms={dms} addDM={addDM} markDMsRead={markDMsRead} scheduled={scheduled} addScheduled={addScheduled} deleteScheduled={deleteScheduled} />}
          </div>
          </Suspense>
        </main>
        <nav className="lg:hidden flex-shrink-0 w-full bg-ink-900 border-t border-line z-20" style={{ paddingBottom: "max(0.25rem, env(safe-area-inset-bottom))" }}>
          <div className="grid px-1" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
            {tabs.map((t) => {
              const Icon = t.icon; const active = navTab === t.id;
              const badge = t.id === "messages" || (isCoachHub && t.id === "team") ? chatUnread : 0;
              return (
                <button key={t.id} onClick={() => { setTrainView(null); setTeamView(null); setCoachView(null); setChatFocus(null); setLibraryFocus(null); setVideoFocus(null); setStatsFocus(null); setTab(t.id); }} aria-current={active ? "page" : undefined} className="relative flex flex-col items-center justify-center min-h-[56px] pt-2 pb-1 gap-1">
                  <span className={`absolute top-0 h-[3px] w-8 rounded-b-full transition-colors ${active ? "bg-brand-bright" : "bg-transparent"}`} aria-hidden="true" />
                  <span className="relative">
                    <Icon className={`w-[22px] h-[22px] transition-colors ${active ? "text-white" : "text-zinc-500"}`} strokeWidth={active ? 2.25 : 2} />
                    {badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 text-[11px] font-bold text-white rounded-full px-1 min-w-[18px] h-[18px] flex items-center justify-center leading-none bg-brand-bright border-2 border-ink-900 tabular-nums">{badge > 99 ? "99+" : badge}</span>
                    )}
                  </span>
                  <span className={`text-[11px] font-semibold transition-colors ${active ? "text-white" : "text-zinc-400"}`}>{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
        </div>
      </div>
    </div>
    {maxesOpen && <MaxesSheet uid={user.uid} maxes={myMaxes} workouts={[...teamWorkouts, ...myWorkouts]} focus={maxesOpen === true ? null : maxesOpen} onClose={() => setMaxesOpen(false)} />}
    </MaxesContext.Provider>
  );
}
