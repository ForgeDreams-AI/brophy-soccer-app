// Coach Hub (v2.3) data: player development items (draft → reviewed →
// published → archived), staff-only private notes and film notes. The
// rules keep drafts, private notes and film notes away from players; a
// player only ever downloads their own published items (useMyDevItems).
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";

export const DEV_STATUSES = ["draft", "reviewed", "published", "archived"];
export const DEV_STATUS_LABEL = { draft: "Draft", reviewed: "Reviewed", published: "Published", archived: "Archived" };

export function useCoachDev({ user, activeTeamId, enabled }) {
  const on = enabled && activeTeamId;
  const devItems = useCollection(on ? "devItems" : null, where("teamId", "==", activeTeamId));
  const devPrivate = useCollection(on ? "devPrivate" : null, where("teamId", "==", activeTeamId));
  const filmNotes = useCollection(on ? "filmNotes" : null, where("teamId", "==", activeTeamId));
  const stamp = () => ({ updatedAt: serverTimestamp(), updatedBy: user?.uid || "", updatedByName: user?.name || "" });
  // Every write names the active squad explicitly (teamId) — the rules
  // check the caller coaches that team.
  const addDevItem = (uid, data) => addDoc(collection(db, "devItems"), { teamId: activeTeamId, uid, status: "draft", title: "", detail: "", measure: "", due: "", drillIds: [], ...data, createdAt: serverTimestamp(), createdBy: user?.uid || "", ...stamp() });
  const updateDevItem = (id, data) => updateDoc(doc(db, "devItems", id), { ...data, ...stamp() });
  const deleteDevItem = (id) => deleteDoc(doc(db, "devItems", id));
  const savePrivateNote = (uid, text, existingId = null) => (existingId
    ? updateDoc(doc(db, "devPrivate", existingId), { text, ...stamp() })
    : addDoc(collection(db, "devPrivate"), { teamId: activeTeamId, uid, text, createdAt: serverTimestamp(), ...stamp() }));
  const addFilmNote = (data) => addDoc(collection(db, "filmNotes"), { teamId: activeTeamId, gameId: "", opponent: "", minute: null, uid: "", topic: "", cue: "", videoUrl: "", ...data, createdAt: serverTimestamp(), createdBy: user?.uid || "", ...stamp() });
  const updateFilmNote = (id, data) => updateDoc(doc(db, "filmNotes", id), { ...data, ...stamp() });
  const deleteFilmNote = (id) => deleteDoc(doc(db, "filmNotes", id));
  return { devItems, devPrivate, filmNotes, addDevItem, updateDevItem, deleteDevItem, savePrivateNote, addFilmNote, updateFilmNote, deleteFilmNote };
}

// A player's own published development items (the only ones the rules let
// them read; the query must carry all three filters).
export function useMyDevItems(uid, activeTeamId) {
  return useCollection(uid && activeTeamId ? "devItems" : null, where("teamId", "==", activeTeamId), where("uid", "==", uid), where("status", "==", "published"));
}
