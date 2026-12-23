// Drills a squad's coaches picked from the shared library for players to
// do on their own (Train → Ball work). Team-scoped: one doc per drill per
// team, id `${teamId}_${drillId}`, so a drill can't be picked twice.
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";

export function useSkillDrills({ user, activeTeamId, enabled }) {
  const picks = useCollection(enabled && activeTeamId ? "skillDrills" : null, where("teamId", "==", activeTeamId));
  const id = (drillId) => `${activeTeamId}_${drillId}`;
  const addPick = (drillId, note = "") => setDoc(doc(db, "skillDrills", id(drillId)), { teamId: activeTeamId, drillId, note, createdAt: serverTimestamp(), createdBy: user?.uid || "", createdByName: user?.name || "" });
  const updatePick = (drillId, note) => updateDoc(doc(db, "skillDrills", id(drillId)), { note });
  const removePick = (drillId) => deleteDoc(doc(db, "skillDrills", id(drillId)));
  return { picks, addPick, updatePick, removePick };
}
