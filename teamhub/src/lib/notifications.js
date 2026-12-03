// Web push notifications via Firebase Cloud Messaging.
// The VAPID *public* key is generated in the Brophy Firebase console
// (Project Settings → Cloud Messaging → Web Push certificates) and set as
// VITE_FIREBASE_VAPID_KEY in .env (gitignored) and as a build secret on
// Cloudflare Pages (see .env.example). The key is public by design — it
// ships in every browser bundle — but it belongs to the Brophy project:
// the old Phoenix College key was removed in the §11 rebrand and there is
// NO fallback here. Until the Brophy key is set, push stays unconfigured
// and enablePushNotifications throws a clear error.

import { getToken, onMessage } from "firebase/messaging";
import { addDoc, collection, deleteField, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, arrayUnion, arrayRemove } from "firebase/firestore";
import { messaging, db } from "../firebase";

// Push key: the project's own web-push key (VITE_FIREBASE_VAPID_KEY, from
// Firebase console → Cloud Messaging → Web Push certificates). iPhones
// (Apple's push service) need it — with Firebase's built-in default key,
// real sends to Safari/iOS fail with messaging/invalid-argument even though
// a dry run passes (2026-11-30). The earlier "mismatched-credential" was the
// functions' account missing FCM send permission, not this key.
const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || "";
const tokenOptions = (registration) => ({ vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });

// Push tokens live in userTokens/{uid} (only the owner and the server can
// read it) — NOT on the profile, which teammates can read. Saving a token
// also clears the old copy from the profile (security review 2026-12-03).
const tokenDoc = (uid) => doc(db, "userTokens", uid);
async function saveToken(uid, token) {
  await setDoc(tokenDoc(uid), { tokens: arrayUnion(token), updatedAt: new Date().toISOString() }, { merge: true });
  updateDoc(doc(db, "users", uid), { fcmTokens: deleteField(), notificationsEnabledAt: new Date().toISOString() }).catch(() => {});
}
async function removeToken(uid, token) {
  await setDoc(tokenDoc(uid), { tokens: arrayRemove(token) }, { merge: true });
  updateDoc(doc(db, "users", uid), { fcmTokens: arrayRemove(token) }).catch(() => {}); // legacy copy
}

export const notificationsSupported = () =>
  typeof window !== "undefined"
    && "Notification" in window
    && "serviceWorker" in navigator
    && messaging;

export const currentPermission = () =>
  typeof Notification === "undefined" ? "default" : Notification.permission;

// Request permission, register the service worker, fetch + persist the FCM
// token to the user's profile. Returns the token, or null if blocked.
export async function enablePushNotifications(uid) {
  if (!notificationsSupported()) throw new Error("Your browser doesn't support push notifications.");
  if (!VAPID_KEY) throw new Error("Push notifications aren't configured yet (missing VAPID key).");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(permission === "denied"
      ? "Notifications were blocked. Re-enable them in your browser's site settings."
      : "Permission not granted.");
  }

  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  await navigator.serviceWorker.ready;

  const token = await getToken(messaging, tokenOptions(registration));
  if (!token) throw new Error("Couldn't get a push token from FCM.");

  await saveToken(uid, token);
  rememberDeviceToken(token);
  try { localStorage.removeItem(PUSH_OFF_KEY); } catch { /* private mode */ }

  return token;
}

// Set when the user turns push Off in Settings, so the automatic re-sign-up
// below never turns it back on behind their back.
const PUSH_OFF_KEY = "brophy_push_off";
// Bump to make every phone re-register once on its next open (v2: switch to
// Firebase's default push key, 2026-11-30).
const PUSH_REGISTRATION_VERSION = "5"; // v5: tokens move to the private userTokens/{uid} doc (2026-12-03)
const PUSH_VERSION_KEY = "brophy_push_version";

// This device's FCM token, remembered at enable time so "Turn off" and
// sign-out remove ONLY this device (other phones keep their pushes).
const DEVICE_TOKEN_KEY = "brophy_fcm_token";
function rememberDeviceToken(token) {
  try { localStorage.setItem(DEVICE_TOKEN_KEY, token); } catch { /* private mode */ }
}
export function deviceToken() {
  try { return localStorage.getItem(DEVICE_TOKEN_KEY) || ""; } catch { return ""; }
}
function forgetDeviceToken() {
  try { localStorage.removeItem(DEVICE_TOKEN_KEY); } catch { /* private mode */ }
}

// Push is "on" for this device when permission is granted AND this
// device's token was saved (permission alone stays granted after Off).
export const pushEnabledOnThisDevice = () =>
  currentPermission() === "granted" && Boolean(deviceToken());

// Remove THIS device's token (Settings "Off" toggle, and sign-out so a
// shared phone stops receiving the previous user's pushes). Other devices
// of the same user keep theirs.
// userChoice = the Settings "Turn Off" (remembered, so it isn't turned back
// on automatically); sign-out only unlinks the phone from that account.
export async function disablePushOnThisDevice(uid, { userChoice = false } = {}) {
  const token = deviceToken();
  forgetDeviceToken();
  if (userChoice) { try { localStorage.setItem(PUSH_OFF_KEY, "1"); } catch { /* private mode */ } }
  if (!uid || !token) return;
  await removeToken(uid, token);
}

// Keep this device's push token fresh. FCM can rotate a token (browser or
// service-worker updates); a stale token means silent, missed pushes. On each
// app open (when push is on here) fetch the current token and save it if it
// changed — or once a day anyway, in case it was pruned server-side.
const LAST_SYNC_KEY = "brophy_fcm_synced_at";
export async function refreshPushToken(uid) {
  // Any phone that has allowed notifications (and didn't turn them Off here)
  // re-registers — including phones whose saved token was lost.
  let off = false;
  try { off = localStorage.getItem(PUSH_OFF_KEY) === "1"; } catch { /* private mode */ }
  if (!uid || !notificationsSupported() || !VAPID_KEY || currentPermission() !== "granted" || off) return;
  try {
    const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    await navigator.serviceWorker.ready;
    const token = await getToken(messaging, tokenOptions(registration));
    if (!token) return;
    const old = deviceToken();
    let last = 0;
    try { last = Number(localStorage.getItem(LAST_SYNC_KEY)) || 0; } catch { /* private mode */ }
    let ver = "";
    try { ver = localStorage.getItem(PUSH_VERSION_KEY) || ""; } catch { /* private mode */ }
    if (token === old && ver === PUSH_REGISTRATION_VERSION && Date.now() - last < 24 * 3600 * 1000) return;
    await saveToken(uid, token);
    if (old && old !== token) await removeToken(uid, old);
    rememberDeviceToken(token);
    try { localStorage.setItem(LAST_SYNC_KEY, String(Date.now())); localStorage.setItem(PUSH_VERSION_KEY, PUSH_REGISTRATION_VERSION); } catch { /* private mode */ }
  } catch (e) {
    console.warn("push token refresh failed:", e?.message || e);
  }
}

// iPhone/iPad: web push only works once the app is added to the Home Screen
// and opened from that icon (iOS 16.4+).
export const isIOS = () => typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
export const isStandalone = () => typeof window !== "undefined"
  && (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator?.standalone === true);

// Foreground messages (app is open). The app shows its own in-app banner
// (phones don't allow new Notification() from a page).
export function onForegroundMessage(handler) {
  if (!messaging) return () => {};
  return onMessage(messaging, handler);
}

// ─── WhatsApp-style preferences (users/{uid}.notifPrefs) ─────────────────
// Same shape the server reads (functions/lib/notify.js).
export const NOTIF_CATEGORIES = [
  ["chat", "Team & group chats", "Messages in Team chat and your groups"],
  ["dms", "Direct messages", "Messages with your coach"],
  ["announcements", "Announcements", "News from coaches"],
  ["schedule", "Schedule", "New events and sessions you're running"],
  ["reminders", "Reminders", "Before games, practices and coach reminders"],
  ["games", "Live games", "When a stat keeper starts tracking a game (coaches)"],
  ["library", "Documents", "New files and links"],
  ["quotes", "Quote of the Day", ""],
  ["wellness", "Wellness check-in", "Morning reminder to log how you feel"],
];
export const isChatMuted = (prefs, chatKey, now = Date.now()) => {
  const until = prefs?.muted?.[chatKey];
  if (until == null) return false;
  return Number(until) === -1 || Number(until) > now;
};
export const mutedLabel = (until) => (Number(until) === -1 ? "Always" : `Until ${new Date(Number(until)).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`);

// Close this chat's notifications on the phone (when you open the chat).
export async function clearChatNotifications(tag) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.("/firebase-messaging-sw.js");
    const list = reg ? await reg.getNotifications({ tag }) : [];
    list.forEach((n) => n.close());
  } catch { /* not supported */ }
}

// App icon badge = unread chat messages (also tells the worker the real count).
export function syncAppBadge(count) {
  try {
    if (count > 0) navigator.setAppBadge?.(count); else navigator.clearAppBadge?.();
    navigator.serviceWorker?.controller?.postMessage({ type: "badge", count });
    navigator.serviceWorker?.getRegistration?.("/firebase-messaging-sw.js").then((r) => r?.active?.postMessage({ type: "badge", count })).catch(() => {});
  } catch { /* not supported */ }
}

// ─── "Send me a test" (Settings → Notifications) ───────────────────────────
// Checks every link of the push chain on THIS phone, repairs what it can
// (re-saves the device token), then asks the server to push to this account
// and reports what the server saw. Each check: { label, ok, detail }.
export async function pushDiagnostics(uid) {
  const checks = [];
  const add = (label, ok, detail = "") => { checks.push({ label, ok, detail }); return ok; };
  const ios = isIOS();
  if (ios) add("Opened from the Home Screen icon", isStandalone(), isStandalone() ? "" : "Push only works in the installed app on iPhone.");
  if (!add("Phone supports push", Boolean(notificationsSupported()))) return checks;
  if (!add("Push key set up in the app", Boolean(VAPID_KEY))) return checks;
  const perm = currentPermission();
  if (!add("Notifications allowed", perm === "granted", perm === "denied" ? "Blocked — turn on in iPhone Settings → Notifications → Brophy." : perm !== "granted" ? "Not allowed yet — tap Turn On." : "")) return checks;
  let reg;
  try {
    reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
    await navigator.serviceWorker.ready;
  } catch (e) { add("Background helper installed", false, e?.message || ""); return checks; }
  add("Background helper installed", Boolean(reg?.active || reg?.installing || reg?.waiting));
  let token;
  try { token = await getToken(messaging, tokenOptions(reg)); } catch (e) { add("This phone registered for push", false, e?.message || ""); return checks; }
  const sub = await reg.pushManager?.getSubscription?.().catch(() => null);
  if (!add("This phone registered for push", Boolean(token && sub !== null))) return checks;
  // Make sure the account has this phone's token (repairs a lost save).
  try {
    const d = await getDoc(tokenDoc(uid));
    if (!(d.data()?.tokens || []).includes(token)) {
      await saveToken(uid, token);
      rememberDeviceToken(token);
      add("Phone linked to your account", true, "Was missing — fixed now.");
    } else {
      rememberDeviceToken(token);
      add("Phone linked to your account", true);
    }
  } catch (e) { add("Phone linked to your account", false, e?.message || ""); return checks; }
  add("App icon number supported", typeof navigator.setAppBadge === "function", typeof navigator.setAppBadge === "function" ? "" : "This phone doesn't support the number on the icon.");
  return checks;
}

// Ask the server to push to this account; resolves with its result
// { devices, sent, errors[] } or null after 20s.
export function sendTestPush(uid) {
  return new Promise((resolve, reject) => {
    addDoc(collection(db, "pushTests"), { uid, createdAt: serverTimestamp() }).then((ref) => {
      let done = false;
      const stop = onSnapshot(ref, (snap) => {
        const r = snap.data()?.result;
        if (r && !done) { done = true; stop(); resolve(r); }
      }, () => {});
      setTimeout(() => { if (!done) { done = true; stop(); resolve(null); } }, 45000);
    }).catch(reject);
  });
}

// The user turned notifications Off in Settings on this phone (don't nag).
export const pushTurnedOffByUser = () => { try { return localStorage.getItem("brophy_push_off") === "1"; } catch { return false; } };
