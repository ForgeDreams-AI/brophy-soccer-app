// Diagnostics (manual workflow): validate push messages against the org
// admins' saved tokens with dryRun — nothing is delivered. Prints which
// message shape FCM accepts and the full error for the ones it rejects.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
initializeApp({ projectId: "brophy-soccer-app" });
(async () => {
  const db = getFirestore();
  const snap = await db.collection("users").where("role", "==", "orgAdmin").get();
  const variants = {
    minimal: (t) => ({ token: t, data: { a: "b" } }),
    ourShape: (t) => ({ token: t, data: { title: "T", body: "B", link: "/?tab=home", tag: "x", kind: "test", group: "G", line: "L" }, webpush: { headers: { Urgency: "high", TTL: "600" } } }),
    withNotification: (t) => ({ token: t, notification: { title: "T", body: "B" } }),
    webpushNotification: (t) => ({ token: t, webpush: { notification: { title: "T", body: "B" } } }),
  };
  for (const d of snap.docs) {
    const tokens = d.data().fcmTokens || [];
    console.log(`user ${d.id.slice(0, 6)}… tokens: ${tokens.length}`);
    for (const t of tokens) {
      console.log(`  token len=${t.length} starts=${t.slice(0, 12)} hasColon=${t.includes(":")}`);
      if (process.env.REAL === "1") {
        try {
          const id = await getMessaging().send({ token: t, data: { title: "🔔 Test from the server", body: "If you see this, push works.", link: "/?tab=home", tag: "srv-test", kind: "test", group: "Test", line: "If you see this, push works." }, webpush: { headers: { Urgency: "high", TTL: "600" } } });
          console.log(`    REAL SEND: OK ${id}`);
        } catch (e) { console.log(`    REAL SEND: ${e.code} | ${e.message} | ${JSON.stringify(e.errorInfo || {}).slice(0, 300)}`); }
        continue;
      }
      for (const [name, mk] of Object.entries(variants)) {
        try { await getMessaging().send(mk(t), true); console.log(`    ${name}: OK`); }
        catch (e) { console.log(`    ${name}: ${e.code} | ${e.message} | ${JSON.stringify(e.errorInfo || {}).slice(0, 300)}`); }
      }
    }
  }
})().catch((e) => { console.error("FAILED", e); process.exit(1); });
