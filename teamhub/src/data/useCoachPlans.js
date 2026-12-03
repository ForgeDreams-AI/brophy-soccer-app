// Coach planning data, moved out of TeamHubRoles.jsx: the drill library,
// practice plans, programs (incl. the shared curriculum) and line-ups for
// the active team, with their create / change / delete actions.
import { useMemo } from "react";
import { addDoc, collection, deleteDoc, doc, getDoc, orderBy, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";
import { normalizeDrillDoc } from "../lib/drillDoc";
import { planPublished } from "../app/shared";

export function useCoachPlans({ user, activeTeamId, noData, isCoach }) {
  // Drill library — building blocks for the Practice page (same CRUD as videos).
  // ONE shared library: the `drillLibrary` collection is read and written by
  // this app AND the standalone Drill Library site — a drill made in either
  // shows up in both. The shared document shape lives in src/lib/drillDoc.js.
  // `createdByUid` is stamped on create: the drillLibrary rules require it.
  const drillsRaw = useCollection(noData ? null : ("drillLibrary"), orderBy("createdAt", "desc"));
  const drills = useMemo(() => drillsRaw.map(normalizeDrillDoc), [drillsRaw]);
  const addDrill = (data) =>
    addDoc(collection(db, "drillLibrary"), {
      ...data,
      createdAt: serverTimestamp(),
      createdByUid: user.uid,
      createdByName: user.name,
    });
  const updateDrill = (id, data) => updateDoc(doc(db, "drillLibrary", id), { ...data, updatedAt: serverTimestamp() });
  const deleteDrill = (id) => deleteDoc(doc(db, "drillLibrary", id));

  // Practices — saved sessions assembled from drills (mirrors teamWorkouts).
  const practices = useCollection(noData ? null : ("practices"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  // Accepts a plain name (string) or a full template object (blank / starter / copy).
  const addPractice = (input) => {
    const base = typeof input === "string" ? { name: input } : (input || {});
    return addDoc(collection(db, "practices"), {
      desc: "", cat: "", blocks: [], published: false, publishSet: true,
      createdByName: user.name, createdByUid: user.uid, createdAt: serverTimestamp(),
      ...base,
      teamId: activeTeamId,
      name: (base.name || "").trim(),
    });
  };
  const updatePractice = (id, data) => {
    const before = practices.find((p) => p.id === id);
    const flipped = before && "published" in data && !!data.published !== planPublished(before);
    return updateDoc(doc(db, "practices", id), flipped ? { ...data, publishSet: true } : data);
  };
  const deletePractice = (id) => deleteDoc(doc(db, "practices", id));

  // Programs — ordered sequences of practices (dates assigned at assign-time).
  const programs = useCollection(noData ? null : ("programs"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  // Accepts a plain name (string) or a full object (copy / shared curriculum).
  const addProgram = (input) => {
    const base = typeof input === "string" ? { name: input } : (input || {});
    return addDoc(collection(db, "programs"), {
      teamId: activeTeamId, name: (base.name || "").trim(), desc: base.desc || "", days: base.days || [],
      published: !!base.published, shared: !!base.shared,
      createdByUid: user.uid, createdByName: user.name, createdAt: serverTimestamp(),
    });
  };
  // "Published to players" on a program publishes (or hides) the practice
  // plans inside it — players never see the program itself, only its plans
  // on the calendar.
  const updateProgram = async (id, data) => {
    const before = programs.find((p) => p.id === id);
    await updateDoc(doc(db, "programs", id), data);
    if (before && "published" in data && !!data.published !== !!before.published) {
      const ids = [...new Set((data.days || before.days || []).map((d) => d.practiceId).filter(Boolean))]
        .filter((pid) => practices.some((p) => p.id === pid && planPublished(p) !== !!data.published));
      await Promise.all(ids.map((pid) => updateDoc(doc(db, "practices", pid), { published: !!data.published, publishSet: true })));
    }
  };
  // Shared curriculum: programs another team's coach marked "shared". Read
  // only here — a coach copies one to their own team to use it.
  const sharedRaw = useCollection(noData || !isCoach ? null : ("programs"), where("shared", "==", true));
  const sharedPrograms = sharedRaw.filter((p) => p.teamId !== activeTeamId);
  // The practice plans inside another team's shared program, for the preview.
  const loadPlans = async (ids) => {
    const snaps = await Promise.all([...new Set(ids.filter(Boolean))].map((pid) => getDoc(doc(db, "practices", pid)).catch(() => null)));
    return snaps.filter((s) => s?.exists()).map((s) => ({ id: s.id, ...s.data() }));
  };
  // Copy a program (your own, or another team's shared one). Its practice
  // plans come along as new drafts on this team, so the copy is complete.
  const copyProgram = async (program) => {
    const foreign = program.teamId !== activeTeamId;
    let days = program.days || [];
    if (foreign) {
      const map = {};
      for (const pid of [...new Set(days.map((d) => d.practiceId).filter(Boolean))]) {
        const snap = await getDoc(doc(db, "practices", pid)).catch(() => null);
        if (!snap?.exists()) continue;
        const src = snap.data();
        const ref = await addPractice({ name: src.name || "Practice", desc: src.desc || "", cat: src.cat || "", blocks: src.blocks || [], ...(src.targetMin ? { targetMin: src.targetMin } : {}) });
        map[pid] = ref.id;
      }
      days = days.map((d) => ({ ...d, practiceId: map[d.practiceId] || "" }));
    }
    return addProgram({ name: foreign ? program.name : `${program.name} (copy)`, desc: program.desc || "", days, published: false, shared: false });
  };
  const deleteProgram = (id) => deleteDoc(doc(db, "programs", id));

  // Game-day starting line-ups — coach assembles players onto a pitch and
  // saves the "field" under a custom name (mirrors practices CRUD).
  const lineups = useCollection(noData ? null : ("lineups"), where("teamId", "==", activeTeamId), orderBy("createdAt", "desc"));
  const addLineup = (data) =>
    addDoc(collection(db, "lineups"), {
      teamId: activeTeamId,
      name: (data?.name || "").trim(), formation: data?.formation || "", slots: data?.slots || [],
      createdByName: user.name, createdAt: serverTimestamp(),
    });
  const updateLineup = (id, data) => updateDoc(doc(db, "lineups", id), data);
  const deleteLineup = (id) => deleteDoc(doc(db, "lineups", id));

  return { drills, addDrill, updateDrill, deleteDrill, practices, addPractice, updatePractice, deletePractice, programs, addProgram, updateProgram, sharedPrograms, loadPlans, copyProgram, deleteProgram, lineups, addLineup, updateLineup, deleteLineup };
}
