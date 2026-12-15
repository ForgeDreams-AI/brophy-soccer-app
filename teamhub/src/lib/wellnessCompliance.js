// Wellness compliance — who logs their daily check-in and who doesn't.
//
// Pure logic for the coach Home view. Inputs are plain data so it can be
// unit-tested without Firestore:
//   players  — signed-up player accounts on the team ({ id, name, email,
//              initials, role }); staff are filtered out by the caller or
//              here via role !== "player".
//   invites  — roster invites ({ email/id, role }); player invites with no
//              matching account are "not signed up yet" and can't log.
//   checkins — wellnessCheckins docs for the team ({ uid, date, ... }),
//              date = "YYYY-MM-DD" on the team clock.
//   today    — today's date key, same format.
//
// Windows are inclusive of today: last 7 days = today and the 6 days
// before it; last 14 days = today and the 13 days before it.

const DAY_MS = 24 * 60 * 60 * 1000;

const parseKey = (key) => {
  const t = Date.parse(`${key}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
};

export const daysAgoKey = (today, days) => {
  const t = parseKey(today);
  if (t === null) return today;
  return new Date(t - days * DAY_MS).toISOString().slice(0, 10);
};

const initialsOf = (name, email) => {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (email || "?").slice(0, 2).toUpperCase();
};

export function buildWellnessCompliance({ players = [], invites = [], checkins = [], today }) {
  const since7 = daysAgoKey(today, 6);
  const since14 = daysAgoKey(today, 13);

  // Per-uid set of logged dates (one doc per player per day, but dedupe
  // anyway so a stray duplicate can't inflate the counts).
  const datesByUid = new Map();
  for (const c of checkins || []) {
    const uid = c?.uid;
    const date = c?.date;
    if (!uid || !date || parseKey(date) === null || date > today) continue;
    if (!datesByUid.has(uid)) datesByUid.set(uid, new Set());
    datesByUid.get(uid).add(date);
  }

  const roster = (players || []).filter((u) => !u.role || u.role === "player");
  const signedUpEmails = new Set(roster.map((u) => (u.email || "").toLowerCase()).filter(Boolean));

  const rows = roster.map((u) => {
    const dates = [...(datesByUid.get(u.id) || [])].sort();
    const lastLogged = dates.length ? dates[dates.length - 1] : null;
    return {
      uid: u.id,
      name: u.name || u.email || "Player",
      email: (u.email || "").toLowerCase(),
      initials: u.initials || initialsOf(u.name, u.email),
      loggedToday: dates.includes(today),
      days7: dates.filter((d) => d >= since7).length,
      days14: dates.filter((d) => d >= since14).length,
      lastLogged,
      neverLogged: dates.length === 0,
      signedUp: true,
    };
  });

  // Invited players who haven't signed up yet — they can't log, so they
  // sit in their own group instead of counting against compliance.
  const notSignedUp = [];
  const seenInvite = new Set();
  for (const inv of invites || []) {
    if (inv.role && inv.role !== "player") continue;
    const email = (inv.email || inv.id || "").toLowerCase();
    if (!email.includes("@") || signedUpEmails.has(email) || seenInvite.has(email)) continue;
    seenInvite.add(email);
    notSignedUp.push({
      uid: null,
      name: email.split("@")[0],
      email,
      initials: initialsOf("", email),
      loggedToday: false,
      days7: 0,
      days14: 0,
      lastLogged: null,
      neverLogged: true,
      signedUp: false,
    });
  }

  const byName = (a, b) => a.name.localeCompare(b.name);
  // Doesn't-log group first in the UI; inside it, the longest-silent
  // players (never, then oldest last log) sit at the top.
  const notToday = rows
    .filter((r) => !r.loggedToday)
    .sort((a, b) => {
      if (a.neverLogged !== b.neverLogged) return a.neverLogged ? -1 : 1;
      if (a.lastLogged !== b.lastLogged) return (a.lastLogged || "") < (b.lastLogged || "") ? -1 : 1;
      return byName(a, b);
    });
  const loggedToday = rows.filter((r) => r.loggedToday).sort(byName);
  notSignedUp.sort(byName);

  return {
    rows,
    loggedToday,
    notToday,
    notSignedUp,
    total: rows.length,
    loggedTodayCount: loggedToday.length,
    neverCount: rows.filter((r) => r.neverLogged).length,
  };
}
