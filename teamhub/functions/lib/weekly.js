// Weekly coach summary (pure — unit-tested with `node --test`).
// players: [{ uid, name }], checkins: [{ uid, date, verdict }] for the week,
// docs: [{ title, signedUids: [uid] }]. Returns { title, body } for the push.
const first = (name = "") => String(name).trim().split(/\s+/)[0] || "Player";
const names = (list, max = 4) => {
  const shown = list.slice(0, max).map((p) => first(p.name));
  return shown.join(", ") + (list.length > max ? ` +${list.length - max}` : "");
};

function buildWeeklySummary({ teamName = "Team", players = [], checkins = [], docs = [], days = 7 }) {
  const ids = new Set(players.map((p) => p.uid));
  const mine = checkins.filter((c) => ids.has(c.uid));
  const countByUid = {};
  const latest = {};
  for (const c of mine) {
    countByUid[c.uid] = (countByUid[c.uid] || 0) + 1;
    if (!latest[c.uid] || String(c.date) > String(latest[c.uid].date)) latest[c.uid] = c;
  }
  const never = players.filter((p) => !countByUid[p.uid]);
  const flagged = players.filter((p) => latest[p.uid] && latest[p.uid].verdict && latest[p.uid].verdict !== "Ready");
  const possible = players.length * days;
  const rate = possible ? Math.round((mine.length / possible) * 100) : null;
  const unsigned = docs.map((d) => ({ title: d.title || "Document", missing: players.filter((p) => !(d.signedUids || []).includes(p.uid)).length })).filter((d) => d.missing > 0);

  const lines = [];
  if (players.length) lines.push(`Check-ins: ${rate}% of days${never.length ? ` · none from ${names(never)}` : " · everyone checked in"}`);
  if (flagged.length) lines.push(`Sore or tired at last check-in: ${names(flagged)}`);
  if (unsigned.length) lines.push(`Unsigned: ${unsigned.slice(0, 2).map((d) => `${d.title} (${d.missing})`).join(", ")}${unsigned.length > 2 ? ` +${unsigned.length - 2} more` : ""}`);
  if (!lines.length) return null;
  return { title: `📊 ${teamName} — your week`, body: lines.join("\n") };
}

// The 7 date keys (YYYY-MM-DD) ending on `today`.
function lastDays(today, n = 7) {
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1, d - i, 12)).toISOString().slice(0, 10));
}

module.exports = { buildWeeklySummary, lastDays };
