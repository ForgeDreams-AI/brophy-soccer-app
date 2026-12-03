// Manual (safe to re-run): put EVERY game on each team's season gamecast page.
// For each team with a season link (appConfig/gamecast_<team>.seasonId):
// games never shared get a public copy; all results are written to
// publicTeams/{seasonId}. A game whose sharing was turned off (shareId "")
// is left off. Names + jersey numbers only. Prints counts.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const crypto = require("node:crypto");
initializeApp({ projectId: "brophy-soccer-app" });
(async () => {
  const { buildPublicGame, publicGameSummary } = await import("../../src/lib/gamecast.js");
  const { jerseyFor } = await import("../../src/data/rosterPositions.js");
  const db = getFirestore();
  const users = Object.fromEntries((await db.collection("users").get()).docs.map((d) => [d.id, d.data()]));
  const newId = () => { const abc = "abcdefghijkmnpqrstuvwxyz23456789"; return [...crypto.randomBytes(14)].map((n) => abc[n % abc.length]).join(""); };
  for (const teamId of ["varsity", "jva", "jvb"]) {
    const cfg = await db.doc(`appConfig/gamecast_${teamId}`).get();
    const seasonId = cfg.data()?.seasonId || "";
    const games = (await db.collection("games").where("teamId", "==", teamId).get()).docs;
    if (!seasonId) { console.log(`${teamId}: season link off · ${games.length} games`); continue; }
    const seasonRef = db.doc(`publicTeams/${seasonId}`);
    const seasonSnap = await seasonRef.get();
    if (!seasonSnap.exists) { console.log(`${teamId}: season page missing`); continue; }
    let added = 0, off = 0; const entries = {};
    for (const g of games) {
      const game = { id: g.id, ...g.data() };
      if (game.shareId === "") { off++; continue; }
      const events = (await db.collection("gameEvents").where("gameId", "==", g.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const person = (uid) => {
        const name = game.roster?.[uid]?.name || users[uid]?.name || (String(uid).startsWith("sheet:") ? String(uid).slice(6) : "Player");
        return { name, num: jerseyFor({ name, sheetName: String(uid).startsWith("sheet:") ? String(uid).slice(6) : "" }, teamId) };
      };
      const pub = JSON.parse(JSON.stringify(buildPublicGame(game, events, person, Date.now())));
      let shareId = game.shareId;
      if (!shareId) { shareId = newId(); await db.doc(`publicGames/${shareId}`).set(pub); await g.ref.update({ shareId }); added++; }
      else await db.doc(`publicGames/${shareId}`).set(pub);
      entries[shareId] = publicGameSummary(pub);
    }
    // The list is replaced, so a second copy of a game (an old link nothing
    // points to any more) goes away, with its public page.
    const stale = Object.keys(seasonSnap.data().games || {}).filter((k) => !entries[k]);
    for (const k of stale) await db.doc(`publicGames/${k}`).delete();
    await seasonRef.update({ games: entries, updatedAt: Date.now() });
    console.log(`${teamId}: ${games.length} games · newly shared ${added} · on the season page ${Object.keys(entries).length} · turned off ${off} · duplicates removed ${stale.length}`);
  }
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
