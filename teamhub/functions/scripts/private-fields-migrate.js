// One-off (manual workflow, safe to re-run): move every profile's push tokens
// into the owner-only userTokens/{uid} doc and remove the used invite code,
// so neither is readable by teammates any more. Prints counts only.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
initializeApp({ projectId: "brophy-soccer-app" });
(async () => {
  const db = getFirestore();
  const snap = await db.collection("users").get();
  let moved = 0, codes = 0;
  for (const d of snap.docs) {
    const data = d.data();
    const tokens = Array.isArray(data.fcmTokens) ? data.fcmTokens.filter((t) => typeof t === "string" && t) : [];
    const patch = {};
    if (tokens.length) {
      await db.doc(`userTokens/${d.id}`).set({ tokens: FieldValue.arrayUnion(...tokens) }, { merge: true });
      moved++;
    }
    if ("fcmTokens" in data) patch.fcmTokens = FieldValue.delete();
    if ("inviteCode" in data) { patch.inviteCode = FieldValue.delete(); codes++; }
    if (Object.keys(patch).length) await d.ref.update(patch);
  }
  console.log(`profiles: ${snap.size} · tokens moved for: ${moved} · invite codes removed: ${codes}`);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
