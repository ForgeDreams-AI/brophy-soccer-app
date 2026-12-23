// Split out of TeamHubRoles.jsx (F81). Area: practice.
// Every top-level declaration here is exported for the other app modules.
import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar as CalendarIcon, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Goal, Image as ImageIcon, ImagePlus, Layers, Pencil, Play, Plus, Printer, SquareDashed, Swords, Tag, Target, Trash2, Users, X } from "lucide-react";
import { storage } from "../firebase";
import { getDownloadURL, ref as storageRef, uploadBytes } from "firebase/storage";
import { isLoading } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { teamDateKey } from "../lib/dates";
import { getTeam } from "../data/teams";
import TacticsBoard, { BoardPlayer, BoardSvg } from "../components/TacticsBoard";
import DrillPrintSheet from "../components/DrillPrintSheet";
import PracticePrintSheet from "../components/PracticePrintSheet";
import PracticesPrintSheet from "../components/PracticesPrintSheet";
import { stripUndefined } from "../lib/drillDoc";
import { ARROW_LEGEND, wavyPath } from "../components/boardData";
import { SkelLine, SkelList } from "../components/Skeleton";
import { AutoGrowTextarea, DRILL_CATS, DRILL_CAT_ICON, DRILL_PHASES, EMBED_SANDBOX, PhotoCarousel, ReadOnlyHint, planPublished, deleteStorageFile, downscaleToBlob, formatHourTime, reportError, toEmbedUrl } from "./shared";


// Uniform drill diagram: Brophy logo watermark at exactly 20% opacity behind the
// drill's diagram photo (or behind the category icon tile when no diagram yet).
export const DrillDiagram = ({ d, icon: Icon, className = "" }) => (
  <div className={`relative overflow-hidden rounded-xl bg-ink-900 border border-line ${className}`}>
    <img src="/brand/logo.png" alt="" aria-hidden="true" draggable="false"
      className="absolute inset-0 m-auto w-3/4 max-h-full object-contain pointer-events-none select-none"
      style={{ opacity: 0.2 }} />
    {d.diagramImage ? (
      <img src={d.diagramImage} alt="Drill diagram" className="relative w-full h-full object-cover" loading="lazy" />
    ) : d.diagramData ? (
      <BoardSvg state={d.diagramData} className="relative w-full h-full" />
    ) : d.diagram ? (
      <img src={d.diagram} alt="Drill diagram" className="relative w-full h-full object-cover" loading="lazy" />
    ) : (
      <div className="relative w-full h-full flex items-center justify-center">
        {Icon ? <Icon className="w-8 h-8 text-zinc-300" /> : null}
      </div>
    )}
  </div>
);

// The fixed 5-arrow board legend, shown under any drill diagram drawn on the
// board (the same legend is also baked into the exported board PNG).
export const ArrowLegendChips = () => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-1">
    {ARROW_LEGEND.map((a) => (
      <span key={a.id} className="flex items-center gap-1 text-xs font-semibold text-zinc-400">
        <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
          {a.id === "dribble"
            ? <path d={wavyPath(1, 5, 23, 5, 2.5, 8)} fill="none" stroke="#F59E0B" strokeWidth={1.8} />
            : a.id === "shot"
              ? <g><line x1="1" y1="3" x2="23" y2="3" stroke="#F59E0B" strokeWidth={1.4} /><line x1="1" y1="7" x2="23" y2="7" stroke="#F59E0B" strokeWidth={1.4} /></g>
              : <line x1="1" y1="5" x2="23" y2="5" stroke="#F59E0B" strokeWidth={2} strokeDasharray={a.id === "run" ? "4 3" : undefined} />}
        </svg>
        {a.label}
      </span>
    ))}
  </div>
);

// Full uniform drill card: clear title → diagram (Brophy watermark) → setup
// block → How to run it → Look for. Empty sections are hidden.
export const DrillModal = ({ item, onClose }) => {
  const [printOpen, setPrintOpen] = useState(false);
  const [playOpen, setPlayOpen] = useState(false);
  const embedUrl = item.videoUrl ? toEmbedUrl(item.videoUrl) : null;
  const Icon = DRILL_CAT_ICON[item.cat] || Target;
  const title = item.title || item.name;
  const hasAnimation = Boolean(item.diagramData?.animation?.steps?.length);
  const setup = item.setup || {};
  const gridLabel = setup.lengthYd && setup.widthYd ? `${setup.lengthYd} × ${setup.widthYd} yd` : setup.grid;
  const equipList = Array.isArray(setup.equipment) ? setup.equipment.join(", ") : (setup.equipment || item.equipment);
  const setupRows = [
    ["Grid", gridLabel],
    ["Teams", setup.teams],
    ["Players", item.players],
    ["Duration", item.dur],
    ["Cones", setup.cones],
    ["Balls", setup.balls],
    ["Goals", setup.goals],
    ["Mannequins", setup.mannequins],
    ["Equipment", equipList],
  ].filter(([, v]) => v !== undefined && v !== null && v !== "" && String(v).trim());
  const howTo = item.howTo || item.desc || "";
  const objectives = (item.objectives || [])
    .map((o) => String(o).replace(/^General:\s*/i, "").trim())
    .filter(Boolean);
  const infoStr = typeof item.info === "string" ? item.info : "";
  const source = infoStr.startsWith("Source: ") ? infoStr.slice(8) : "";
  const coachNotes = infoStr && !infoStr.startsWith("Source: ") ? infoStr : "";
  return (
    <>
    <div className="fixed inset-0 z-50 bg-black/70 animate-fade-in flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-ink-900 border border-line rounded-3xl animate-sheet-up w-full max-w-md max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="h-0.5 w-full bg-brand-bright" />
        <div className="p-5 pb-4 border-b border-line space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap gap-1.5">
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand/20 text-brand-text">{item.cat}</span>
                {item.playerTag && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-ink-800 text-zinc-300">{item.playerTag}</span>}
              </div>
              <h3 className="font-display text-[26px] text-white mt-2">{title}</h3>
            </div>
            <button onClick={onClose} aria-label="Close" className="press w-11 h-11 -mr-2 -mt-1 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center flex-shrink-0"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex gap-2">
            {hasAnimation && (
              <button
                onClick={(e) => { e.stopPropagation(); setPlayOpen(true); }}
                className="press flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-3 rounded-xl text-white min-h-11 bg-brand hover:bg-brand-deep"
                title="Play the saved animation"
              >
                <Play className="w-4 h-4 fill-white" /> Play animation
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); setPrintOpen(true); }}
              className="press flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold px-3 rounded-xl bg-ink-800 border border-line text-white min-h-11"
              title="Print / Save PDF"
            >
              <Printer className="w-4 h-4 text-zinc-400" /> Print / Save PDF
            </button>
          </div>
        </div>
        <div className="p-5 space-y-4">
          <DrillDiagram d={item} icon={Icon} className="w-full aspect-[4/3]" />
          {item.diagramData && <ArrowLegendChips />}
          {setupRows.length > 0 && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Setup</h4>
              <div className="bg-ink-850 rounded-xl divide-y divide-line border border-line">
                {setupRows.map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-[13px] text-zinc-400">{label}</span>
                    <span className="text-sm font-semibold text-white text-right tabular-nums">{value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {howTo && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">How to run it</h4>
              <p className="text-[15px] text-zinc-200 leading-relaxed whitespace-pre-wrap">{howTo}</p>
            </div>
          )}
          {objectives.length > 0 && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Look for</h4>
              <ul className="space-y-1.5">
                {objectives.map((o, i) => (
                  <li key={i} className="flex gap-2.5 text-[15px] text-zinc-200 leading-relaxed">
                    <span className="mt-2 w-2.5 h-0.5 flex-shrink-0 bg-brand-bright -skew-x-12" aria-hidden="true" />
                    <span>{o}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {coachNotes && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Coach notes</h4>
              <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">{coachNotes}</p>
            </div>
          )}
          {item.photos?.length > 0 && <PhotoCarousel photos={item.photos} />}
          {embedUrl && (
            <div className="aspect-video rounded-2xl bg-ink-900 overflow-hidden">
              <iframe src={embedUrl} title={title} className="w-full h-full" sandbox={EMBED_SANDBOX} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
            </div>
          )}
          {item.tags?.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {item.tags.map((t) => <span key={t} className="text-xs font-semibold text-zinc-300 bg-ink-800 border border-line rounded-full px-2 py-0.5">#{t}</span>)}
            </div>
          )}
          {source && <p className="text-xs text-zinc-400">Source: {source}</p>}
        </div>
      </div>
    </div>
    {printOpen && <DrillPrintSheet drill={item} onClose={() => setPrintOpen(false)} />}
    {playOpen && <BoardPlayer state={item.diagramData} title={title} onClose={() => setPlayOpen(false)} />}
    </>
  );
};

export const DrillsPage = ({ user, drills, addDrill, updateDrill, deleteDrill, startCreating = false }) => {
  const isAdmin = user.role === "admin";
  const blank = { name: "", title: "", kind: "drill", cat: DRILL_CATS[0], tags: "", dur: "", players: "", equipment: "", setupLengthYd: "", setupWidthYd: "", setupCones: "", setupBalls: "", setupGoals: "", setupMannequins: "", setupTeams: "", howTo: "", objectives: "", desc: "", info: "", videoUrl: "", photos: [], diagram: "", diagramData: null, diagramImage: "", scenario: "", cues: "" };
  const [cat, setCat] = useState("All");
  const [tag, setTag] = useState("All");
  const [adding, setAdding] = useState(startCreating);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(blank);
  const [modal, setModal] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [newCat, setNewCat] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  // F33: pictures uploaded while editing this drill. On save, any that ended
  // up unused (replaced before saving) are deleted; on cancel, all of them.
  // Pictures already saved on a drill are never deleted here (a duplicated
  // drill can share them).
  const sessionUploads = useRef(new Set());
  const cleanupUploads = (keep = new Set()) => {
    for (const u of sessionUploads.current) if (!keep.has(u)) deleteStorageFile(u);
    sessionUploads.current = new Set();
  };

  // Save the tactics board: rasterize to a PNG diagram (so it renders anywhere a
  // drill diagram shows) and keep the editable JSON so it can be reopened.
  // Drawing a board replaces a video setup photo (photo-first rule).
  const saveBoard = async (pngBlob, state) => {
    setBoardOpen(false);
    // The board's yard dimensions are the drill's setup dimensions.
    setForm((p) => ({ ...p, diagramData: state, diagramImage: "", setupLengthYd: state?.lengthYd ?? p.setupLengthYd, setupWidthYd: state?.widthYd ?? p.setupWidthYd }));
    if (!pngBlob) return;
    setUploading(true);
    try {
      const path = `drills/${user.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
      const r = storageRef(storage, path);
      const snap = await uploadBytes(r, pngBlob, { contentType: "image/png" });
      const url = await getDownloadURL(snap.ref);
      sessionUploads.current.add(url);
      setForm((p) => ({ ...p, diagram: url }));
    } catch (e) {
      toast("Couldn't save board image — " + (e.message || "check Storage rules."));
    } finally {
      setUploading(false);
    }
  };

  // Categories = the defaults plus anything a coach has already typed (old coaching-point items are hidden).
  const cats = useMemo(() => {
    const set = new Set(DRILL_CATS);
    drills.filter((d) => (d.kind || "drill") !== "point").forEach((d) => d.cat && set.add(d.cat));
    return [...set];
  }, [drills]);
  // Tag pills are scoped to the active category (all drills when viewing All).
  const tags = useMemo(() => {
    const set = new Set();
    drills.filter((d) => cat === "All" || d.cat === cat).forEach((d) => (d.tags || []).forEach((t) => set.add(t)));
    return ["All", ...[...set].sort()];
  }, [drills, cat]);
  const filtered = drills.filter((d) => (d.kind || "drill") !== "point" && (cat === "All" || d.cat === cat) && (tag === "All" || (d.tags || []).includes(tag)));

  const uploadImage = async (file) => {
    const blob = await downscaleToBlob(file);
    const path = `drills/${user.uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const r = storageRef(storage, path);
    const snap = await uploadBytes(r, blob, { contentType: "image/jpeg" });
    const url = await getDownloadURL(snap.ref);
    sessionUploads.current.add(url);
    return url;
  };
  const addPhotos = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const urls = [];
      for (const f of Array.from(files)) urls.push(await uploadImage(f));
      setForm((p) => ({ ...p, photos: [...p.photos, ...urls] }));
    } catch (e) { toast("Couldn't upload photo — " + (e.message || "check Storage rules.")); }
    finally { setUploading(false); }
  };
  const setDiagram = async (file) => {
    if (!file) return;
    setUploading(true);
    try { setForm((p) => ({ ...p, diagram: "", diagramImage: "" })); const url = await uploadImage(file); setForm((p) => ({ ...p, diagram: url })); }
    catch (e) { toast("Couldn't upload diagram — " + (e.message || "check Storage rules.")); }
    finally { setUploading(false); }
  };

  const startEdit = (d) => {
    setEditingId(d.id);
    const gridMatch = String(d.setup?.grid || "").match(/(\d+)\s*[x×]\s*(\d+)/);
    const lenYd = d.setup?.lengthYd ?? d.diagramData?.lengthYd ?? (gridMatch ? gridMatch[1] : "");
    const widYd = d.setup?.widthYd ?? d.diagramData?.widthYd ?? (gridMatch ? gridMatch[2] : "");
    const equipStr = Array.isArray(d.setup?.equipment) ? d.setup.equipment.join(", ") : (d.equipment || "");
    setForm({ name: d.name || "", title: d.title || "", kind: d.kind || "drill", cat: d.cat || DRILL_CATS[0], tags: (d.tags || []).join(", "), dur: d.dur || "", players: d.players || "", equipment: equipStr, setupLengthYd: lenYd, setupWidthYd: widYd, setupCones: d.setup?.cones ?? "", setupBalls: d.setup?.balls ?? "", setupGoals: d.setup?.goals ?? "", setupMannequins: d.setup?.mannequins ?? "", setupTeams: d.setup?.teams || "", howTo: d.howTo || "", objectives: (d.objectives || []).join("\n"), desc: d.desc || "", info: d.info || "", videoUrl: d.videoUrl || "", photos: d.photos || [], diagram: d.diagram || "", diagramData: d.diagramData || null, diagramImage: d.diagramImage || "", scenario: d.scenario || "", cues: (d.cues || []).join("\n") });
    setAdding(true);
  };
  const cancel = () => { cleanupUploads(); setEditingId(null); setForm(blank); setAdding(false); setNewCat(false); };
  // Structured drill record: setup carries real yard dimensions + counts.
  const buildData = () => {
    const numOrNull = (v) => { const n = Number(v); return Number.isFinite(n) && String(v).trim() !== "" ? n : null; };
    const lenYd = numOrNull(form.setupLengthYd), widYd = numOrNull(form.setupWidthYd);
    const equipArr = form.equipment.split(",").map((t) => t.trim()).filter(Boolean);
    return {
      name: form.name.trim(),
      title: form.title.trim(),
      kind: "drill",
      cat: (form.cat || "").trim() || DRILL_CATS[0],
      tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
      dur: form.dur.trim(), players: form.players.trim(), equipment: form.equipment.trim(),
      setup: {
        grid: lenYd && widYd ? `${lenYd}x${widYd} yd` : "",
        teams: form.setupTeams.trim(),
        lengthYd: lenYd, widthYd: widYd,
        cones: numOrNull(form.setupCones), balls: numOrNull(form.setupBalls),
        goals: numOrNull(form.setupGoals), mannequins: numOrNull(form.setupMannequins),
        equipment: equipArr,
      },
      howTo: form.howTo.trim(),
      objectives: form.objectives.split("\n").map((t) => t.trim()).filter(Boolean),
      desc: form.desc.trim(), info: form.info.trim(), videoUrl: form.videoUrl.trim(),
      photos: form.photos, diagram: form.diagram, diagramData: form.diagramData ? stripUndefined(form.diagramData) : null,
      diagramImage: form.diagramImage || null,
      scenario: form.scenario.trim(),
      cues: form.cues.split("\n").map((t) => t.trim()).filter(Boolean),
    };
  };
  const save = async () => {
    if (!form.name.trim()) return;
    const data = buildData();
    try {
      if (editingId) await updateDrill(editingId, data);
      else await addDrill(data);
      cleanupUploads(new Set([...(data.photos || []), data.diagram, data.diagramImage].filter(Boolean)));
      if (cat !== "All") setCat(data.cat); // stay on All — the new drill is already visible there
      cancel();
    } catch (e) { toast("Couldn't save drill — " + (e.message || "check Firestore rules.")); }
  };
  // Duplicate for a progression: same drill + board, harder variation to fill in.
  const duplicateDrill = async (d) => {
    const copy = { ...d };
    delete copy.id;
    // Fresh authorship: the create rule requires createdByUid == the caller,
    // so a copy stamped with the original coach's uid would be denied.
    delete copy.createdByUid;
    delete copy.createdByName;
    copy.name = `${d.name || "Drill"} — Progression`;
    copy.title = `${d.title || d.name || "Drill"} — Progression`;
    try { await addDrill(copy); toast("Duplicated — edit the copy for the progression."); }
    catch (e) { toast("Couldn't duplicate — " + (e.message || "check Firestore rules.")); }
  };
  const del = (id) => {
    if (!confirm("Delete this drill from the shared library? Practices that use it will show it as missing.")) return;
    deleteDrill(id).catch(reportError("Couldn't delete the drill (only its creator or the program admin can)"));
  };

  return (
    <div className="pt-1 pb-4 space-y-5">
      <div className="px-5 flex items-center justify-between gap-2">
        <h3 className="text-[13px] text-zinc-400">Drill Library · {drills.filter((d) => (d.kind || "drill") !== "point").length} drills</h3>
        {isAdmin
          ? <button onClick={() => (adding ? cancel() : setAdding(true))} className="press min-h-11 px-4 rounded-xl text-sm font-semibold text-white flex items-center gap-1.5 bg-brand hover:bg-brand-deep"><Plus className="w-4 h-4" /> New drill</button>
          : <ReadOnlyHint label="Coach builds the drills" />}
      </div>

      {isAdmin && adding && (
        <div className="px-5"><div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2.5 animate-rise-in">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Drill name" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Display title (shown on the card — defaults to drill name)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <div className="grid grid-cols-2 gap-2">
            {newCat ? (
              <div className="flex gap-1">
                <input autoFocus value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })} placeholder="New category" className="flex-1 min-w-0 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
                <button type="button" onClick={() => { setNewCat(false); setForm({ ...form, cat: cats[0] || DRILL_CATS[0] }); }} className="press w-11 rounded-xl bg-ink-800 border border-line text-zinc-300 flex items-center justify-center" aria-label="Back to the category list"><X className="w-4 h-4" /></button>
              </div>
            ) : (
              <select value={form.cat} onChange={(e) => { if (e.target.value === "__new__") { setNewCat(true); setForm({ ...form, cat: "" }); } else setForm({ ...form, cat: e.target.value }); }} className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]">
                {cats.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="__new__">Add new category…</option>
              </select>
            )}
            <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags (comma-separated) — or tap a phase below" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          </div>
          {/* Session-phase quick-add chips */}
          <div className="flex flex-wrap gap-1.5 px-0.5">
            {DRILL_PHASES.map((p) => {
              const active = form.tags.split(",").map((t) => t.trim()).includes(p);
              return (
                <button key={p} type="button" onClick={() => {
                  const cur = form.tags.split(",").map((t) => t.trim()).filter(Boolean);
                  const next = active ? cur.filter((t) => t !== p) : [...cur, p];
                  setForm({ ...form, tags: next.join(", ") });
                }} aria-pressed={active} className={`press min-h-9 text-xs font-semibold px-3 rounded-full border ${active ? "bg-brand text-white border-brand" : "text-zinc-300 border-line bg-ink-800"}`}>{p}</button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input value={form.dur} onChange={(e) => setForm({ ...form, dur: e.target.value })} placeholder="Duration" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
            <input value={form.players} onChange={(e) => setForm({ ...form, players: e.target.value })} placeholder="# Players" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
            <input value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })} placeholder="Equipment (comma-separated)" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
          </div>
          {/* Structured setup — dimensions in yards + counts. The board uses
              the same yard dimensions, so the diagram is drawn to scale. */}
          <div className="bg-ink-900 rounded-xl border border-line p-3 space-y-2">
            <div className="text-[13px] font-semibold text-zinc-300">Setup — grid &amp; equipment</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                <input type="number" min={0} value={form.setupLengthYd} onChange={(e) => setForm({ ...form, setupLengthYd: e.target.value })} placeholder="—" className="w-full min-w-0 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /> yd long
              </label>
              <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                <input type="number" min={0} value={form.setupWidthYd} onChange={(e) => setForm({ ...form, setupWidthYd: e.target.value })} placeholder="—" className="w-full min-w-0 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /> yd wide
              </label>
              <input value={form.setupTeams} onChange={(e) => setForm({ ...form, setupTeams: e.target.value })} placeholder="Teams (e.g. 4v4+2)" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
            </div>
            <div className="grid grid-cols-4 gap-2">
              <label className="text-xs font-semibold text-zinc-300">Cones<input type="number" min={0} value={form.setupCones} onChange={(e) => setForm({ ...form, setupCones: e.target.value })} placeholder="0" className="w-full mt-0.5 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /></label>
              <label className="text-xs font-semibold text-zinc-300">Balls<input type="number" min={0} value={form.setupBalls} onChange={(e) => setForm({ ...form, setupBalls: e.target.value })} placeholder="0" className="w-full mt-0.5 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /></label>
              <label className="text-xs font-semibold text-zinc-300">Goals<input type="number" min={0} value={form.setupGoals} onChange={(e) => setForm({ ...form, setupGoals: e.target.value })} placeholder="0" className="w-full mt-0.5 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /></label>
              <label className="text-xs font-semibold text-zinc-300">Mannequins<input type="number" min={0} value={form.setupMannequins} onChange={(e) => setForm({ ...form, setupMannequins: e.target.value })} placeholder="0" className="w-full mt-0.5 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /></label>
            </div>
          </div>
          <AutoGrowTextarea value={form.howTo} onChange={(e) => setForm({ ...form, howTo: e.target.value })} minRows={3} placeholder="How to run it — instructions" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <AutoGrowTextarea value={form.objectives} onChange={(e) => setForm({ ...form, objectives: e.target.value })} minRows={2} placeholder="Look for — one goal per line" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <AutoGrowTextarea value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} minRows={2} placeholder="Description" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <AutoGrowTextarea value={form.info} onChange={(e) => setForm({ ...form, info: e.target.value })} minRows={2} placeholder="Coach notes (optional)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <input value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} placeholder="Video URL (optional)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />

          {/* Photo carousel uploads */}
          {form.photos.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-1">
              {form.photos.map((src, i) => (
                <div key={i} className="relative flex-shrink-0">
                  <img src={src} alt="" className="w-16 h-16 rounded-lg object-cover" />
                  <button onClick={() => setForm((p) => ({ ...p, photos: p.photos.filter((_, j) => j !== i) }))} aria-label={`Remove photo ${i + 1}`} className="absolute -top-1.5 -right-1.5 w-7 h-7 rounded-full bg-ink-700 border border-line-strong flex items-center justify-center"><X className="w-3 h-3 text-zinc-400" /></button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <label className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white text-center cursor-pointer flex items-center justify-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5" /> Photos
              <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
            <button type="button" onClick={() => setBoardOpen(true)} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white text-center flex items-center justify-center gap-1.5 bg-ink-700 border border-line-strong">
              <Layers className="w-3.5 h-3.5" /> {form.diagramData ? "Edit board" : "Build on the board"}
            </button>
            <label className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white text-center cursor-pointer flex items-center justify-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5" /> {form.diagram && !form.diagramData ? <>Diagram <Check className="w-3.5 h-3.5 text-emerald-400" aria-label="added" /></> : "Diagram"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { setDiagram(e.target.files?.[0]); setForm((p) => ({ ...p, diagramData: null, diagramImage: "" })); e.target.value = ""; }} />
            </label>
          </div>
          {/* diagram — photo from the video wins, then the board, then the
              uploaded raster (photo-first rule, same as the Drill Library) */}
          {form.diagramImage ? (
            <div className="relative">
              <img src={form.diagramImage} alt="Diagram photo from the video" className="w-full rounded-xl border border-line" onError={(e) => { e.currentTarget.style.display = "none"; }} />
              <button type="button" onClick={() => setForm((p) => ({ ...p, diagramImage: "" }))} aria-label="Remove diagram photo" className="absolute top-1.5 right-1.5 w-9 h-9 rounded-full bg-ink-900/90 border border-line flex items-center justify-center"><X className="w-3.5 h-3.5 text-zinc-300" /></button>
            </div>
          ) : form.diagramData ? (
            <div className="relative">
              <BoardSvg state={form.diagramData} showLegend className="w-full rounded-xl border border-line" />
              <button type="button" onClick={() => setForm((p) => ({ ...p, diagram: "", diagramData: null }))} aria-label="Remove diagram" className="absolute top-1.5 right-1.5 w-9 h-9 rounded-full bg-ink-900/90 border border-line flex items-center justify-center"><X className="w-3.5 h-3.5 text-zinc-300" /></button>
            </div>
          ) : null}
          {form.diagram && !form.diagramData && !form.diagramImage && (
            <div className="relative">
              <img src={form.diagram} alt="Drill diagram" className="w-full rounded-xl border border-line" />
              <button type="button" onClick={() => setForm((p) => ({ ...p, diagram: "", diagramData: null }))} aria-label="Remove diagram" className="absolute top-1.5 right-1.5 w-9 h-9 rounded-full bg-ink-900/90 border border-line flex items-center justify-center"><X className="w-3.5 h-3.5 text-zinc-300" /></button>
            </div>
          )}
          {uploading && <div className="flex items-center gap-2 px-1" role="status"><SkelLine w={96} h={8} /><span className="text-xs font-semibold text-zinc-400">Uploading…</span></div>}
          {boardOpen && <TacticsBoard initial={form.diagramData} title={form.name || "Diagram"} onSave={saveBoard} onClose={() => setBoardOpen(false)} />}

          <div className="flex gap-2 pt-1">
            <button onClick={cancel} className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Cancel</button>
            <button onClick={save} disabled={uploading || !form.name.trim()} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white disabled:opacity-40 bg-brand hover:bg-brand-deep">{editingId ? "Save changes" : "Add drill"}</button>
          </div>
        </div></div>
      )}


      {/* Category pills */}
      <div className="overflow-x-auto px-5">
        <div className="flex gap-2 w-max">
          {["All", ...cats].map((c) => (
            <button key={c} onClick={() => { setCat(c); setTag("All"); }} className={`press min-h-10 px-4 rounded-full text-xs font-semibold whitespace-nowrap ${cat === c ? "bg-brand text-white border border-brand" : "bg-ink-800 text-zinc-300 border border-line"}`}>{c}</button>
          ))}
        </div>
      </div>

      {/* Tag pills (only when the active category has tags) */}
      {tags.length > 1 && (
        <div className="overflow-x-auto px-5">
          <div className="flex gap-1.5 w-max">
            {tags.map((t) => (
              <button key={t} onClick={() => setTag(t)} className={`press min-h-9 px-3 rounded-full text-xs font-semibold whitespace-nowrap flex items-center gap-1 ${tag === t ? "bg-ink-600 text-white border border-line-strong" : "bg-ink-800 text-zinc-300 border border-line"}`}>{t !== "All" && <Tag className="w-3 h-3" />}{t}</button>
            ))}
          </div>
        </div>
      )}

      <div className="px-5">
        <h3 className="font-display text-[22px] text-white mb-3 flex items-center gap-2"><span className="w-1.5 h-5 bg-brand-bright -skew-x-12" aria-hidden="true" />{cat}{tag !== "All" ? ` · ${tag}` : ""}</h3>
        {isLoading(drills) ? (
          <div className="grid grid-cols-2 gap-3" role="status" aria-label="Loading drills">{[0, 1, 2, 3].map((i) => <div key={i} className="rounded-2xl bg-ink-850 border border-line p-3 space-y-2.5"><div className="skel h-24 rounded-xl" /><SkelLine w="80%" /><SkelLine w="50%" h={10} /></div>)}</div>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-zinc-400 rounded-2xl bg-ink-850 border border-line px-4 py-6 text-center">{isAdmin ? "No drills here yet. Tap New drill to add one." : "Nothing here yet."}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filtered.map((d) => {
              const Icon = DRILL_CAT_ICON[d.cat] || Target;
              return (
                <div key={d.id} className="bg-ink-850 rounded-2xl border border-line relative overflow-hidden flex flex-col">
                  <div className="h-0.5 w-full flex-shrink-0 bg-brand-bright" />
                  <button onClick={() => setModal(d)} className="press text-left w-full flex-1 flex flex-col hover:bg-ink-800">
                    <div className="px-3 pt-3">
                      <DrillDiagram d={d} icon={Icon} className="w-full h-24" />
                    </div>
                    <div className="p-3 pt-2.5 flex-1">
                      <h4 className="font-semibold text-[15px] text-white leading-tight">{d.title || d.name}</h4>
                      {(d.dur || d.players || d.setup?.teams || d.setup?.grid) && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs font-medium text-zinc-400 tabular-nums">
                          {d.dur && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{d.dur}</span>}
                          {d.players && <span className="inline-flex items-center gap-0.5"><Users className="w-3 h-3" />{d.players}</span>}
                          {d.setup?.grid && <span className="inline-flex items-center gap-0.5"><SquareDashed className="w-3 h-3" />{d.setup.grid}</span>}
                          {d.setup?.teams && <span className="inline-flex items-center gap-0.5"><Swords className="w-3 h-3" />{d.setup.teams}</span>}
                          {d.diagramData?.animation?.steps?.length ? <span className="inline-flex items-center gap-0.5 text-brand-text"><Play className="w-3 h-3 fill-current" />Animated</span> : null}
                        </div>
                      )}
                      {d.tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {d.tags.slice(0, 3).map((t) => <span key={t} className="text-xs font-medium text-zinc-300 bg-ink-800 border border-line rounded-full px-2 py-0.5">{t}</span>)}
                        </div>
                      )}
                    </div>
                  </button>
                  {isAdmin && (
                    <div className="flex border-t border-line">
                      <button onClick={(e) => { e.stopPropagation(); startEdit(d); }} aria-label={`Edit ${d.title || d.name}`} className="press flex-1 h-11 flex items-center justify-center text-zinc-400 hover:text-white"><Pencil className="w-4 h-4" /></button>
                      <button onClick={(e) => { e.stopPropagation(); duplicateDrill(d); }} aria-label={`Duplicate ${d.title || d.name} as a progression`} className="press flex-1 h-11 flex items-center justify-center text-zinc-400 hover:text-white border-x border-line"><Copy className="w-4 h-4" /></button>
                      <button onClick={(e) => { e.stopPropagation(); del(d.id); }} aria-label={`Delete ${d.title || d.name}`} className="press flex-1 h-11 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {modal && <DrillModal item={modal} onClose={() => setModal(null)} />}
    </div>
  );
};

// Small reusable drill thumbnail (diagram or category-icon tile, Brophy watermark).
export const DrillThumb = ({ d, className = "w-10 h-10" }) => {
  const Icon = DRILL_CAT_ICON[d.cat] || Target;
  return (
    <div className={`${className} relative rounded-lg overflow-hidden bg-ink-900 border border-line flex-shrink-0`}>
      <img src="/brand/logo.png" alt="" aria-hidden="true" className="absolute inset-0 m-auto w-3/4 max-h-full object-contain pointer-events-none" style={{ opacity: 0.2 }} />
      {d.diagramImage
        ? <img src={d.diagramImage} alt="" className="relative w-full h-full object-cover" loading="lazy" />
        : d.diagramData
        ? <BoardSvg state={d.diagramData} className="relative w-full h-full" />
        : d.diagram
          ? <img src={d.diagram} alt="" className="relative w-full h-full object-cover" loading="lazy" />
          : <div className="relative w-full h-full flex items-center justify-center"><Icon className="w-4 h-4 text-zinc-300" /></div>}
    </div>
  );
};

export const DrillPickRow = ({ d, onPick }) => (
  <li>
    <button onClick={() => onPick(d)} className="w-full min-h-[56px] bg-ink-850 rounded-2xl p-2.5 border border-line flex items-center gap-3 hover:bg-ink-800 press text-left">
      <DrillThumb d={d} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-white leading-tight truncate">{d.name || d.title || "Drill"}</div>
        <div className="text-xs text-zinc-400 mt-0.5 truncate">{d.cat}{d.dur ? ` · ${d.dur}` : ""}</div>
      </div>
      <Plus className="w-4 h-4 text-zinc-400 flex-shrink-0" />
    </button>
  </li>
);

// Pick a drill to drop into a practice (mirrors the gym ExercisePicker).
export const DrillPicker = ({ drills, onPick, onClose }) => {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const pickable = useMemo(() => drills.filter((d) => (d.kind || "drill") === "drill"), [drills]);
  const cats = useMemo(() => [...new Set(pickable.map((d) => d.cat).filter(Boolean))], [pickable]);
  const hits = q ? drills.filter((d) => (d.kind || "drill") === "drill" && ((d.name || d.title || "").toLowerCase().includes(q) || (d.tags || []).some((t) => String(t).toLowerCase().includes(q)))) : null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 animate-fade-in flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-ink-900 border border-line rounded-t-3xl sm:rounded-3xl animate-sheet-up w-full max-w-md max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-ink-900 border-b border-line px-5 py-3 flex items-center justify-between z-10">
          <h3 className="font-display text-[22px] text-white">Add a drill</h3>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center"><span className="w-8 h-8 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center"><X className="w-4 h-4" /></span></button>
        </div>
        <div className="p-5 space-y-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search drills…" aria-label="Search drills" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          {drills.length === 0 && <p className="text-sm text-zinc-400 text-center py-6">No drills yet — add some in the Drills tab first.</p>}
          {hits ? (
            <ul className="space-y-2">{hits.map((d) => <DrillPickRow key={d.id} d={d} onPick={onPick} />)}{hits.length === 0 && <p className="text-sm text-zinc-400 text-center py-4">No matches.</p>}</ul>
          ) : (
            cats.map((c) => (
              <div key={c}>
                <h4 className="text-[13px] font-semibold text-zinc-400 mb-2 mt-3">{c}</h4>
                <ul className="space-y-2">{pickable.filter((d) => d.cat === c).map((d) => <DrillPickRow key={d.id} d={d} onPick={onPick} />)}</ul>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// Session phases for a timed-block practice (the 90-min high-school template).
export const SESSION_PHASES = ["Warm-Up & Rondo", "Technical", "Tactical / Positional", "Scrimmage", "Cool-Down & Debrief"];
export const SESSION_TEMPLATES = [
  { name: "Full session — 90 min", targetMin: 90, blocks: [
    { phase: "Warm-Up & Rondo", name: "Warm-Up & Rondo", dur: "12" },
    { phase: "Technical", name: "Dribbling & 1v1", dur: "12" },
    { phase: "Technical", name: "Passing & Combination", dur: "12" },
    { phase: "Technical", name: "Shooting & Crossing", dur: "12" },
    { phase: "Tactical / Positional", name: "Positional Play", dur: "12" },
    { phase: "Scrimmage", name: "Scrimmage", dur: "20" },
    { phase: "Cool-Down & Debrief", name: "Cool-Down & Debrief", dur: "10" },
  ]},
  { name: "Short session — 60 min", targetMin: 60, blocks: [
    { phase: "Warm-Up & Rondo", name: "Warm-Up & Rondo", dur: "10" },
    { phase: "Technical", name: "Technical Work", dur: "10" },
    { phase: "Tactical / Positional", name: "Tactical Work", dur: "10" },
    { phase: "Scrimmage", name: "Scrimmage", dur: "20" },
    { phase: "Cool-Down & Debrief", name: "Cool-Down & Debrief", dur: "10" },
  ]},
];
export function parseBlockMin(dur) { const n = parseInt(String(dur || ""), 10); return Number.isFinite(n) ? n : 0; }

// On/off switch used by the publish and shared-curriculum rows.
const Switch = ({ on, onToggle, label }) => (
  <button type="button" role="switch" aria-checked={on} onClick={onToggle} aria-label={label} className={`flex-shrink-0 w-12 h-7 rounded-full transition-colors relative border ${on ? "bg-brand border-brand" : "bg-ink-600 border-line-strong"}`}>
    <span className={`absolute top-0.5 w-[22px] h-[22px] rounded-full bg-white transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
  </button>
);
// A settings row: label + hint on the left, a switch on the right.
const SwitchRow = ({ label, hint, on, onToggle }) => (
  <div className="flex items-center justify-between gap-3 bg-ink-850 rounded-2xl px-4 py-3 border border-line">
    <span className="text-[15px] font-semibold text-white">{label}<span className="block text-[13px] font-normal text-zinc-400 mt-0.5">{hint}</span></span>
    <Switch on={on} onToggle={onToggle} label={label} />
  </div>
);

export const PracticeCard = ({ practice, onOpen }) => {
  const count = practice.blocks?.length || 0;
  const min = (practice.blocks || []).reduce((s, b) => s + parseBlockMin(b.dur), 0);
  return (
    <button onClick={onOpen} className="press w-full bg-ink-850 hover:bg-ink-800 rounded-2xl p-4 border border-line flex items-center justify-between gap-3 text-left">
      <div className="min-w-0">
        <div className="font-display text-[22px] text-white truncate">{practice.name || "Untitled practice"}</div>
        <div className="text-[13px] text-zinc-400 mt-1 truncate">{count} drill{count === 1 ? "" : "s"}{practice.desc ? ` · ${practice.desc}` : ""}</div>
        {planPublished(practice) && <span className="inline-block mt-2 text-xs font-semibold px-2 py-0.5 rounded-full bg-brand/20 text-brand-text">Published</span>}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {min > 0 && <span className="text-right"><span className="block font-display text-[32px] text-white tabular-nums">{min}</span><span className="block text-xs text-zinc-400 -mt-0.5">min</span></span>}
        <ChevronRight className="w-4 h-4 text-zinc-400" />
      </div>
    </button>
  );
};

// Build/view a single practice — an ordered list of drill blocks. Mirrors the
// gym WorkoutDetail (debounced autosave, reorder, add via picker).
export const PracticeDetail = ({ practice, drills, canEdit, onSave, onDelete, onBack, catOptions = [] }) => {
  const [name, setName] = useState(practice.name || "");
  const [desc, setDesc] = useState(practice.desc || "");
  const [cat, setCat] = useState(practice.cat || "");
  const [blocks, setBlocks] = useState(practice.blocks || []);
  const [published, setPublished] = useState(planPublished(practice));
  const [targetMin, setTargetMin] = useState(practice.targetMin || 90);
  const [dirty, setDirty] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [picker, setPicker] = useState(false);
  const [pickForBlock, setPickForBlock] = useState(null);
  const [viewDrill, setViewDrill] = useState(null);
  const [printOpen, setPrintOpen] = useState(false);
  const totalMin = blocks.reduce((s, b) => s + parseBlockMin(b.dur), 0);
  // What prints: the practice as it looks right now, including any
  // unsaved edits still in the editor.
  const currentPractice = { ...practice, name, desc, cat, blocks, published, targetMin };
  const teamName = practice.teamId ? getTeam(practice.teamId).name : "";

  useEffect(() => {
    if (!dirty || !canEdit) return;
    // A failed save shows an error and stays "unsaved" (the next edit or
    // Back retries) instead of silently dropping the change.
    const t = setTimeout(() => {
      setDirty(false);
      Promise.resolve(onSave({ name, desc, cat, blocks, published, targetMin })).then(() => setSaveErr(""), (e) => { setSaveErr("Not saved — check your connection, then edit again to retry."); reportError("Couldn't save the practice")(e); });
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, desc, cat, blocks, published, targetMin, dirty]);

  // Leaving the screen any other way (a tab, the team switcher) inside the
  // autosave delay must not drop the last edit: save it on the way out.
  const pending = useRef(null);
  useEffect(() => { pending.current = dirty && canEdit ? () => onSave({ name, desc, cat, blocks, published, targetMin }) : null; });
  useEffect(() => () => { if (pending.current) Promise.resolve(pending.current()).catch(() => {}); }, []);

  const handleBack = () => { if (dirty && canEdit) Promise.resolve(onSave({ name, desc, cat, blocks, published, targetMin })).catch(reportError("Couldn't save the practice")); onBack(); };
  const setBlock = (i, field, value) => { setBlocks(blocks.map((b, j) => (j === i ? { ...b, [field]: value } : b))); setDirty(true); };
  const removeBlock = (i) => { setBlocks(blocks.filter((_, j) => j !== i)); setDirty(true); };
  const moveBlock = (i, dir) => { const j = i + dir; if (j < 0 || j >= blocks.length) return; const n = [...blocks]; [n[i], n[j]] = [n[j], n[i]]; setBlocks(n); setDirty(true); };
  const addBlock = (d) => { setBlocks([...blocks, { drillId: d.id, name: d.name, cat: d.cat || "", dur: d.dur || "", phase: "", notes: "" }]); setDirty(true); setPicker(false); };
  // Fill a template row with a drill from the library.
  const fillBlock = (i, d) => { setBlocks(blocks.map((b, j) => (j === i ? { ...b, drillId: d.id, name: d.name, cat: d.cat || "", dur: b.dur || d.dur || "" } : b))); setDirty(true); setPickForBlock(null); };
  // Drop a timed-block template in as the session skeleton; each row gets a drill.
  const applyTemplate = (t) => { setBlocks(t.blocks.map((b) => ({ ...b, drillId: "", notes: "" }))); setTargetMin(t.targetMin); setDirty(true); };
  const confirmDelete = async () => { if (!confirm(`Delete "${practice.name}"? This can't be undone.`)) return; try { await onDelete(); } catch (e) { toast("Couldn't delete — " + e.message); } };
  const drillById = (id) => drills.find((d) => d.id === id);

  return (
    <div className="px-5 pb-4 space-y-4">
      <button onClick={handleBack} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Back</button>

      {canEdit ? (
        <>
          <input value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} placeholder="Practice name" aria-label="Practice name" className="w-full font-display text-[32px] text-white placeholder:text-zinc-600 bg-transparent focus:outline-none border-b border-line focus:border-brand-bright pb-1" />
          <input value={desc} onChange={(e) => { setDesc(e.target.value); setDirty(true); }} placeholder="Short description (optional)" aria-label="Short description" className="w-full text-[15px] text-zinc-300 placeholder:text-zinc-500 bg-transparent focus:outline-none" />
          <input list="practice-cats" value={cat} onChange={(e) => { setCat(e.target.value); setDirty(true); }} placeholder="Category (e.g. Technical, Game Prep)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
          <datalist id="practice-cats">{catOptions.map((c) => <option key={c} value={c} />)}</datalist>
        </>
      ) : (
        <div className="space-y-2"><h2 className="font-display text-[32px] text-white">{name || "Untitled"}</h2>{cat && <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-brand/20 text-brand-text">{cat}</span>}{desc && <p className="text-[15px] text-zinc-300">{desc}</p>}</div>
      )}

      {/* Timeline total — running minutes vs the session target. */}
      <div className="bg-ink-850 rounded-2xl px-4 py-3.5 border border-line">
        <div className="flex items-end justify-between gap-3">
          <span className="text-[13px] font-semibold text-zinc-400 pb-1">Session total</span>
          <span className="flex items-baseline gap-1.5 tabular-nums">
            <span className={`font-display text-[44px] ${totalMin > targetMin ? "text-red-400" : "text-white"}`}>{totalMin}</span>
            <span className="font-display text-[22px] text-zinc-400">/ {targetMin}</span>
            <span className="text-[13px] text-zinc-400">min</span>
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-ink-700 overflow-hidden mt-2.5">
          <div className={`h-full rounded-full transition-all ${totalMin > targetMin ? "bg-red-500" : "bg-brand-bright"}`} style={{ width: `${Math.min(100, (totalMin / Math.max(1, targetMin)) * 100)}%` }} />
        </div>
        {totalMin > targetMin && <p className="text-[13px] font-semibold text-red-400 mt-2">Over the planned length by {totalMin - targetMin} min — trim a block.</p>}
        {canEdit && (
          <label className="flex items-center gap-2 mt-3 text-[13px] text-zinc-400">
            Target length
            <input type="number" min={10} max={240} value={targetMin} onChange={(e) => { setTargetMin(Number(e.target.value) || 90); setDirty(true); }} className="w-20 h-11 tabular-nums bg-ink-800 text-white border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 text-sm text-center" /> min
          </label>
        )}
      </div>

      {blocks.length === 0 ? (
        canEdit ? (
          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-zinc-400">Start from a template</p>
            {SESSION_TEMPLATES.map((t) => (
              <button key={t.name} onClick={() => applyTemplate(t)} className="press w-full bg-ink-850 hover:bg-ink-800 rounded-2xl p-4 border border-line text-left">
                <div className="flex items-center justify-between gap-2"><span className="text-[15px] font-semibold text-white">{t.name}</span><span className="font-display text-[22px] text-white tabular-nums">{t.targetMin}'</span></div>
                <div className="text-[13px] text-zinc-400 mt-1 leading-snug">{t.blocks.map((b) => `${b.name} ${b.dur}'`).join(" · ")}</div>
              </button>
            ))}
            <p className="text-[13px] text-zinc-400 text-center pt-1">Or add drills below and build it block by block.</p>
          </div>
        ) : (
          <p className="text-sm text-zinc-400 text-center py-6 rounded-2xl bg-ink-850 border border-line">No drills in this plan yet.</p>
        )
      ) : (
        <ul className="space-y-2">
          {blocks.map((b, i) => {
            const d = drillById(b.drillId);
            return (
              <li key={i} className="bg-ink-850 rounded-2xl p-3 border border-line">
                <div className="flex items-center gap-2.5">
                  <span className="flex-shrink-0 w-6 font-display text-[22px] text-brand-text tabular-nums text-center">{i + 1}</span>
                  {d ? <DrillThumb d={d} className="w-11 h-11" /> : <button onClick={() => canEdit && setPickForBlock(i)} className="press w-11 h-11 rounded-lg bg-ink-800 border border-dashed border-line-strong flex items-center justify-center flex-shrink-0" aria-label="Pick a drill"><Plus className="w-4 h-4 text-zinc-300" /></button>}
                  <button onClick={() => d && setViewDrill(d)} className="flex-1 min-w-0 min-h-11 text-left">
                    <div className="font-semibold text-[15px] text-white leading-tight truncate">{b.name || "Pick a drill"}</div>
                    <div className="text-[13px] text-zinc-400 truncate">{b.phase ? `${b.phase} · ` : ""}{b.cat}{b.dur && canEdit ? ` · ${b.dur} min` : ""}{!d && b.drillId ? " · (drill deleted)" : ""}</div>
                  </button>
                  {!canEdit && b.dur ? <span className="flex-shrink-0 text-right"><span className="font-display text-[26px] text-white tabular-nums">{b.dur}</span><span className="text-xs text-zinc-400 ml-0.5">min</span></span> : null}
                  {canEdit && (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={() => moveBlock(i, -1)} disabled={i === 0} aria-label={`Move ${b.name || "block"} up`} className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-zinc-300 disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
                      <button onClick={() => moveBlock(i, 1)} disabled={i === blocks.length - 1} aria-label={`Move ${b.name || "block"} down`} className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-zinc-300 disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
                      <button onClick={() => removeBlock(i)} aria-label={`Remove ${b.name || "block"}`} className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
                {canEdit ? (
                  <div className="grid grid-cols-3 gap-2 mt-2.5">
                    <label className="flex items-center gap-1 text-[13px] text-zinc-400">
                      <input type="number" min={0} value={b.dur || ""} onChange={(e) => setBlock(i, "dur", e.target.value)} placeholder="Min" aria-label="Minutes" className="w-full min-w-0 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" /> min
                    </label>
                    <select value={b.phase || ""} onChange={(e) => setBlock(i, "phase", e.target.value)} aria-label="Phase" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm">
                      <option value="">Phase…</option>
                      {SESSION_PHASES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <input value={b.notes || ""} onChange={(e) => setBlock(i, "notes", e.target.value)} placeholder="Notes (optional)" aria-label="Notes" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
                  </div>
                ) : (b.notes ? <div className="text-[13px] text-zinc-300 mt-2 pl-[90px]">{b.notes}</div> : null)}
              </li>
            );
          })}
        </ul>
      )}

      {/* Export / share: a printable PDF of every block in order. */}
      {canEdit && <button onClick={() => setPicker(true)} className="w-full min-h-12 press rounded-xl text-[15px] font-semibold flex items-center justify-center gap-1.5 bg-brand hover:bg-brand-deep text-white"><Plus className="w-4 h-4" /> Add drill</button>}

      <button onClick={() => setPrintOpen(true)} className="w-full min-h-11 press rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-ink-800 border border-line text-white"><Printer className="w-4 h-4 text-zinc-400" /> Export / Share PDF</button>

      {canEdit && (
        <>
          <SwitchRow label="Published to players" hint="Off = only coaches see this plan" on={published} onToggle={() => { setPublished(!published); setDirty(true); }} />
          <button onClick={confirmDelete} className="w-full min-h-11 press text-sm font-medium text-red-400 hover:text-red-300">Delete practice</button>
        </>
      )}
      {dirty && canEdit && <p className="text-xs text-zinc-400 text-center">Saving…</p>}
      {!dirty && saveErr && <p className="text-xs text-red-400 font-semibold text-center">{saveErr}</p>}
      {picker && <DrillPicker drills={drills} onPick={addBlock} onClose={() => setPicker(false)} />}
      {pickForBlock !== null && <DrillPicker drills={drills} onPick={(d) => fillBlock(pickForBlock, d)} onClose={() => setPickForBlock(null)} />}
      {viewDrill && <DrillModal item={viewDrill} onClose={() => setViewDrill(null)} />}
      {printOpen && <PracticePrintSheet practice={currentPractice} drills={drills} teamName={teamName} onClose={() => setPrintOpen(false)} />}
    </div>
  );
};

export const PracticesView = ({ practices, drills, canEdit, add, update, del, initialOpenId = null, hideCreate = false }) => {
  const [openId, setOpenId] = useState(initialOpenId);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [cat, setCat] = useState("All");
  const [printAllOpen, setPrintAllOpen] = useState(false);
  const teamName = practices.length > 0 && practices[0].teamId ? getTeam(practices[0].teamId).name : "";
  const catOptions = useMemo(() => [...new Set(practices.map((p) => p.cat).filter(Boolean))].sort(), [practices]);
  const cats = ["All", ...catOptions];
  const open = practices.find((p) => p.id === openId);
  if (open) return <PracticeDetail key={open.id} practice={open} drills={drills} canEdit={canEdit} catOptions={catOptions} onSave={(d) => update(open.id, d)} onDelete={async () => { await del(open.id); setOpenId(null); }} onBack={() => setOpenId(null)} />;
  const create = async () => {
    if (!newName.trim()) return;
    try { const ref = await add(newName); setNewName(""); setCreating(false); if (ref?.id) setOpenId(ref.id); }
    catch (e) { toast("Couldn't create — " + (e.message || "check rules.")); }
  };
  const filtered = cat === "All" ? practices : practices.filter((p) => (p.cat || "") === cat);
  return (
    <div className="px-5 space-y-3">
      {canEdit && !hideCreate ? (
        creating ? (
          <div className="bg-ink-850 rounded-2xl p-3 border border-line space-y-2 animate-rise-in">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Practice name (e.g. Tuesday Session)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <div className="flex gap-2">
              <button onClick={() => { setCreating(false); setNewName(""); }} className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Cancel</button>
              <button onClick={create} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Create</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setCreating(true)} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-1.5 bg-brand hover:bg-brand-deep"><Plus className="w-4 h-4" /> New practice</button>
        )
      ) : (!canEdit && practices.length === 0 && <ReadOnlyHint label="Your coach hasn't published a practice yet" />)}

      {cats.length > 1 && (
        <div className="overflow-x-auto -mx-5 px-5">
          <div className="flex gap-2 w-max">
            {cats.map((c) => (
              <button key={c} onClick={() => setCat(c)} className={`press min-h-10 px-4 rounded-full text-xs font-semibold whitespace-nowrap ${cat === c ? "bg-brand text-white border border-brand" : "bg-ink-800 text-zinc-300 border border-line"}`}>{c}</button>
            ))}
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <button onClick={() => setPrintAllOpen(true)} className="w-full min-h-11 press rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-ink-800 border border-line text-white"><Printer className="w-4 h-4 text-zinc-400" /> Export all practices</button>
      )}

      {isLoading(practices) ? <SkelList rows={3} avatar={false} value /> : filtered.length === 0 ? (
        <p className="text-sm text-zinc-400 text-center py-6 rounded-2xl bg-ink-850 border border-line">No practices{cat !== "All" ? ` in ${cat}` : ""} yet.{canEdit && !hideCreate ? " Tap New practice to build one." : ""}</p>
      ) : (
        <ul className="space-y-2">{filtered.map((p) => <li key={p.id}><PracticeCard practice={p} onOpen={() => setOpenId(p.id)} /></li>)}</ul>
      )}
      {printAllOpen && <PracticesPrintSheet practices={filtered} drills={drills} teamName={teamName} onClose={() => setPrintAllOpen(false)} />}
    </div>
  );
};

// Pick a practice for a program day.
export const PracticePicker = ({ practices, onPick, onClose }) => (
  <div className="fixed inset-0 z-50 bg-black/70 animate-fade-in flex items-end sm:items-center justify-center" onClick={onClose}>
    <div className="bg-ink-900 border border-line rounded-t-3xl sm:rounded-3xl animate-sheet-up w-full max-w-md max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <div className="sticky top-0 bg-ink-900 border-b border-line px-5 py-3 flex items-center justify-between z-10">
        <h3 className="font-display text-[22px] text-white">Pick a practice</h3>
        <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center"><span className="w-8 h-8 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center"><X className="w-4 h-4" /></span></button>
      </div>
      <div className="p-5 space-y-2">
        {practices.length === 0 && <p className="text-sm text-zinc-400 text-center py-6">No practices yet — build one in the Practices tab first.</p>}
        {practices.map((p) => (
          <button key={p.id} onClick={() => onPick(p)} className="w-full min-h-[56px] bg-ink-850 rounded-2xl p-3 border border-line flex items-center justify-between gap-2 hover:bg-ink-800 press text-left">
            <div className="min-w-0"><div className="text-[15px] font-semibold text-white truncate">{p.name}</div><div className="text-[13px] text-zinc-400">{p.blocks?.length || 0} drills</div></div>
            <Plus className="w-4 h-4 text-zinc-400 flex-shrink-0" />
          </button>
        ))}
      </div>
    </div>
  </div>
);

export const ProgramCard = ({ program, onOpen, onCopy }) => (
  <div className="w-full bg-ink-850 rounded-2xl border border-line flex items-center gap-1 pr-2">
    <button onClick={onOpen} className="press flex-1 min-w-0 p-4 flex items-center justify-between gap-3 text-left">
      <div className="min-w-0">
        <div className="font-display text-[22px] text-white truncate">{program.name || "Untitled program"}</div>
        <div className="text-[13px] text-zinc-400 mt-1 truncate">{program.days?.length || 0} day{(program.days?.length || 0) === 1 ? "" : "s"}{program.desc ? ` · ${program.desc}` : ""}{program.createdByName ? ` · ${program.createdByName}` : ""}{program.fromTeam ? ` · ${program.fromTeam}` : ""}</div>
      </div>
      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 flex-shrink-0">
        {program.shared && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">Shared</span>}
        {program.published && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand/20 text-brand-text">Published</span>}
      </div>
      <ChevronRight className="w-4 h-4 text-zinc-400 flex-shrink-0" />
    </button>
    {onCopy && <button onClick={onCopy} title={program.fromTeam ? "Copy to my team" : "Copy this program"} aria-label={program.fromTeam ? "Copy program to my team" : "Copy program"} className="press w-11 h-11 rounded-full bg-ink-800 border border-line flex items-center justify-center flex-shrink-0"><Copy className="w-4 h-4 text-zinc-400" /></button>}
  </div>
);

// One day of a program: tap it to open that day's training session.
const sessionSummary = (p) => {
  const blocks = p?.blocks || [];
  const min = blocks.reduce((t, b) => t + parseBlockMin(b.dur), 0);
  return { count: blocks.length, min, names: blocks.slice(0, 3).map((b) => b.name).filter(Boolean).join(" · ") + (blocks.length > 3 ? ` +${blocks.length - 3} more` : "") };
};
const DaySession = ({ p, missing, loading, onOpen }) => {
  if (!p) {
    if (loading) return <div className="rounded-xl border border-line bg-ink-800 px-3 py-3 space-y-2" role="status" aria-label="Loading session"><SkelLine w="55%" h={14} /><SkelLine w="35%" h={10} /></div>;
    return <div className="text-[13px] text-zinc-400 py-1">{missing ? "This day's session was deleted." : "Rest day — no session."}</div>;
  }
  const s = sessionSummary(p);
  return (
    <button onClick={onOpen} className="press w-full text-left rounded-xl border border-line bg-ink-800 hover:bg-ink-700 px-3 py-3 flex items-center gap-3">
      <span className="flex-1 min-w-0">
        <span className="block font-display text-[20px] text-white truncate">{p.name || "Training session"}</span>
        <span className="block text-[13px] text-zinc-400 mt-0.5">{s.count} drill{s.count === 1 ? "" : "s"}</span>
        {s.names && <span className="block text-[13px] text-zinc-400 truncate">{s.names}</span>}
      </span>
      {s.min ? <span className="flex-shrink-0 text-right"><span className="block font-display text-[28px] text-white tabular-nums">{s.min}</span><span className="block text-xs text-zinc-400 -mt-0.5">min</span></span> : null}
      <ChevronRight className="w-4 h-4 flex-shrink-0 text-zinc-400" aria-label="Open" />
    </button>
  );
};

// Build/view a program — an ordered sequence of days, each pointing to a practice.
export const ProgramDetail = ({ program, practices, drills = [], updatePractice, deletePractice, canEdit, onSave, onDelete, onBack, onAssign, user }) => {
  const [name, setName] = useState(program.name || "");
  const [desc, setDesc] = useState(program.desc || "");
  const [days, setDays] = useState(program.days || []);
  const [published, setPublished] = useState(!!program.published);
  const [shared, setShared] = useState(!!program.shared);
  const [dirty, setDirty] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [pickFor, setPickFor] = useState(null); // index of day choosing a practice
  const [sessionId, setSessionId] = useState(null); // the day's session being viewed

  useEffect(() => {
    if (!dirty || !canEdit) return;
    // A failed save shows an error and stays "unsaved" (the next edit or
    // Back retries) instead of silently dropping the change.
    const t = setTimeout(() => {
      setDirty(false);
      Promise.resolve(onSave({ name, desc, days, published, shared })).then(() => setSaveErr(""), (e) => { setSaveErr("Not saved — check your connection, then edit again to retry."); reportError("Couldn't save the program")(e); });
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, desc, days, published, shared, dirty]);

  // Leaving the screen any other way (a tab, the team switcher) inside the
  // autosave delay must not drop the last edit: save it on the way out.
  const pending = useRef(null);
  useEffect(() => { pending.current = dirty && canEdit ? () => onSave({ name, desc, days, published, shared }) : null; });
  useEffect(() => () => { if (pending.current) Promise.resolve(pending.current()).catch(() => {}); }, []);

  const handleBack = () => { if (dirty && canEdit) Promise.resolve(onSave({ name, desc, days, published, shared })).catch(reportError("Couldn't save the program")); onBack(); };
  const addDay = () => { setDays([...days, { label: `Day ${days.length + 1}`, practiceId: "", note: "" }]); setDirty(true); };
  const setDay = (i, field, value) => { setDays(days.map((d, j) => (j === i ? { ...d, [field]: value } : d))); setDirty(true); };
  const removeDay = (i) => { setDays(days.filter((_, j) => j !== i)); setDirty(true); };
  const moveDay = (i, dir) => { const j = i + dir; if (j < 0 || j >= days.length) return; const n = [...days]; [n[i], n[j]] = [n[j], n[i]]; setDays(n); setDirty(true); };
  const confirmDelete = async () => { if (!confirm(`Delete "${program.name}"?`)) return; try { await onDelete(); } catch (e) { toast("Couldn't delete — " + e.message); } };
  const practiceById = (id) => practices.find((p) => p.id === id);

  const session = sessionId ? practiceById(sessionId) : null;
  if (session) {
    return <PracticeDetail key={session.id} practice={session} drills={drills} canEdit={canEdit && Boolean(updatePractice)} onSave={(d) => updatePractice(session.id, d)} onDelete={async () => { await deletePractice(session.id); setSessionId(null); }} onBack={() => setSessionId(null)} />;
  }

  return (
    <div className="px-5 pb-4 space-y-4">
      <button onClick={handleBack} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Back</button>

      {canEdit ? (
        <>
          <input value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} placeholder="Program name (e.g. Preseason Week 1)" aria-label="Program name" className="w-full font-display text-[32px] text-white placeholder:text-zinc-600 bg-transparent focus:outline-none border-b border-line focus:border-brand-bright pb-1" />
          <input value={desc} onChange={(e) => { setDesc(e.target.value); setDirty(true); }} placeholder="Short description (optional)" aria-label="Short description" className="w-full text-[15px] text-zinc-300 placeholder:text-zinc-500 bg-transparent focus:outline-none" />
        </>
      ) : (
        <div className="space-y-1"><h2 className="font-display text-[32px] text-white">{name || "Untitled"}</h2>{desc && <p className="text-[15px] text-zinc-300">{desc}</p>}</div>
      )}

      {days.length === 0 ? (
        <p className="text-sm text-zinc-400 text-center py-6 rounded-2xl bg-ink-850 border border-line">No days yet.{canEdit ? " Add one below." : ""}</p>
      ) : (
        <ul className="space-y-2">
          {days.map((day, i) => {
            const p = practiceById(day.practiceId);
            return (
              <li key={i} className="bg-ink-850 rounded-2xl p-3 border border-line space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex-shrink-0 w-6 font-display text-[22px] text-brand-text tabular-nums text-center">{i + 1}</span>
                  {canEdit
                    ? <input value={day.label || ""} onChange={(e) => setDay(i, "label", e.target.value)} placeholder={`Day ${i + 1}`} aria-label={`Day ${i + 1} name`} className="flex-1 min-w-0 min-h-11 text-[15px] font-semibold text-white placeholder:text-zinc-500 bg-transparent focus:outline-none border-b border-transparent focus:border-brand-bright" />
                    : <span className="flex-1 min-w-0 text-[15px] font-semibold text-white truncate">{day.label || `Day ${i + 1}`}</span>}
                  {canEdit && (
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button onClick={() => moveDay(i, -1)} disabled={i === 0} aria-label="Move day up" className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-zinc-300 disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
                      <button onClick={() => moveDay(i, 1)} disabled={i === days.length - 1} aria-label="Move day down" className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-zinc-300 disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
                      <button onClick={() => removeDay(i)} aria-label="Remove day" className="press w-9 h-11 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <DaySession p={p} missing={Boolean(day.practiceId)} loading={isLoading(practices)} onOpen={() => setSessionId(p.id)} />
                  {day.note && !canEdit && <div className="text-[13px] text-zinc-400">{day.note}</div>}
                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <button onClick={() => setPickFor(i)} className="press min-h-[44px] text-sm font-semibold px-3 rounded-xl border border-line bg-ink-800 text-white flex-shrink-0">{p ? "Change session" : "Pick session"}</button>
                      <input value={day.note || ""} onChange={(e) => setDay(i, "note", e.target.value)} placeholder="Note (optional)" aria-label={`Day ${i + 1} note`} className="flex-1 min-w-0 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <>
          <button onClick={addDay} className="w-full min-h-11 press rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-ink-800 border border-line text-white"><Plus className="w-4 h-4" /> Add day</button>
          <button onClick={() => onAssign({ ...program, name, days })} className="w-full min-h-12 press rounded-xl text-[15px] font-semibold flex items-center justify-center gap-1.5 text-white bg-brand hover:bg-brand-deep"><CalendarIcon className="w-4 h-4" /> Assign to calendar</button>
          {user?.isOrgAdmin && (
            <SwitchRow label="Shared curriculum" hint="Coaches of every team see it and can copy it to their team" on={shared} onToggle={() => { setShared(!shared); setDirty(true); }} />
          )}
          <SwitchRow label="Published to players" hint="Turns every practice plan in this program on or off for players" on={published} onToggle={() => { setPublished(!published); setDirty(true); }} />
          <button onClick={confirmDelete} className="w-full min-h-11 press text-sm font-medium text-red-400 hover:text-red-300">Delete program</button>
        </>
      )}
      {dirty && canEdit && <p className="text-xs text-zinc-400 text-center">Saving…</p>}
      {!dirty && saveErr && <p className="text-xs text-red-400 font-semibold text-center">{saveErr}</p>}
      {pickFor !== null && <PracticePicker practices={practices} onPick={(p) => { setDay(pickFor, "practiceId", p.id); setPickFor(null); }} onClose={() => setPickFor(null)} />}
    </div>
  );
};

// Read-only look at another team's shared program before copying it: each
// day, its practice plan and the drills in it.
const SharedProgramPreview = ({ program, loadPlans, drills = [], onCopy, onBack }) => {
  const [plans, setPlans] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve(loadPlans?.((program.days || []).map((d) => d.practiceId)) || []).then((p) => live && setPlans(p), () => live && setPlans([]));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program.id]);
  const days = program.days || [];
  const session = sessionId && (plans || []).find((x) => x.id === sessionId);
  if (session) return <PracticeDetail key={session.id} practice={session} drills={drills} canEdit={false} onBack={() => setSessionId(null)} />;
  return (
    <div className="px-5 pb-4 space-y-4">
      <button onClick={onBack} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Back</button>
      <div>
        <h2 className="font-display text-[32px] text-white">{program.name || "Untitled program"}</h2>
        <p className="text-[13px] text-zinc-400 mt-1">Shared by {program.createdByName || "a coach"} · {program.fromTeam}</p>
        {program.desc && <p className="text-[15px] text-zinc-300 mt-1.5">{program.desc}</p>}
      </div>
      <button onClick={onCopy} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-1.5 bg-brand hover:bg-brand-deep"><Copy className="w-4 h-4" /> Copy to my team</button>
      {days.length === 0 ? <p className="text-sm text-zinc-400 text-center py-6 rounded-2xl bg-ink-850 border border-line">No days in this program yet.</p> : (
        <ul className="space-y-2">
          {days.map((day, i) => {
            const p = (plans || []).find((x) => x.id === day.practiceId);
            return (
              <li key={i} className="bg-ink-850 rounded-2xl p-3 border border-line">
                <div className="flex items-center gap-2.5">
                  <span className="flex-shrink-0 w-6 font-display text-[22px] text-brand-text tabular-nums text-center">{i + 1}</span>
                  <span className="flex-1 min-w-0 text-[15px] font-semibold text-white truncate">{day.label || `Day ${i + 1}`}</span>
                </div>
                <div className="mt-2.5 space-y-2">
                  <DaySession p={p} missing={Boolean(day.practiceId) && plans !== null} loading={plans === null && Boolean(day.practiceId)} onOpen={() => setSessionId(p.id)} />
                  {day.note && <div className="text-[13px] text-zinc-400">{day.note}</div>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export const ProgramsView = ({ programs, otherTeams = [], loadPlans, practices, drills = [], updatePractice, deletePractice, canEdit, add, update, del, onAssign, onCopy, user, startCreating = false }) => {
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(startCreating);
  const [newName, setNewName] = useState("");
  const open = programs.find((p) => p.id === openId);
  // Shared curriculum = this team's shared programs + the ones other teams'
  // coaches shared (those are copy-only: "Copy to my team").
  const foreign = canEdit ? otherTeams.map((p) => ({ ...p, fromTeam: getTeam(p.teamId).shortName })) : [];
  const sharedPrograms = [...programs.filter((p) => p.shared), ...foreign];
  const [previewId, setPreviewId] = useState(null);
  const preview = foreign.find((p) => p.id === previewId);
  if (preview) return <SharedProgramPreview key={preview.id} program={preview} loadPlans={loadPlans} drills={drills} onCopy={() => onCopy?.(preview)} onBack={() => setPreviewId(null)} />;
  const myPrograms = programs.filter((p) => !p.shared);
  if (open) return <ProgramDetail key={open.id} program={open} practices={practices} drills={drills} updatePractice={updatePractice} deletePractice={deletePractice} canEdit={canEdit} onSave={(d) => update(open.id, d)} onDelete={async () => { await del(open.id); setOpenId(null); }} onBack={() => setOpenId(null)} onAssign={onAssign} user={user} />;
  const create = async () => {
    if (!newName.trim()) return;
    try { const ref = await add(newName); setNewName(""); setCreating(false); if (ref?.id) setOpenId(ref.id); }
    catch (e) { toast("Couldn't create — " + (e.message || "check rules.")); }
  };
  return (
    <div className="px-5 space-y-3">
      {canEdit ? (
        creating ? (
          <div className="bg-ink-850 rounded-2xl p-3 border border-line space-y-2 animate-rise-in">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Program name (e.g. Preseason Week 1)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <div className="flex gap-2">
              <button onClick={() => { setCreating(false); setNewName(""); }} className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Cancel</button>
              <button onClick={create} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Create</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setCreating(true)} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-1.5 bg-brand hover:bg-brand-deep"><Plus className="w-4 h-4" /> New program</button>
        )
      ) : (programs.length === 0 && <ReadOnlyHint label="Your coach hasn't published a program yet" />)}

      {isLoading(programs) ? <SkelList rows={3} avatar={false} /> : programs.length + foreign.length === 0 ? (
        canEdit ? (
          <div className="rounded-2xl bg-ink-850 border border-line px-4 py-6 text-center">
            <Goal className="w-6 h-6 mx-auto mb-2 text-zinc-400" />
            <p className="text-sm text-zinc-400">Sequence your practices into a program, then assign dates to drop them on the calendar.</p>
          </div>
        ) : null
      ) : (
        <div className="space-y-5">
          {sharedPrograms.length > 0 && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Shared curriculum</h4>
              <ul className="space-y-2">{sharedPrograms.map((p) => <li key={p.id}><ProgramCard program={p} onOpen={() => (p.fromTeam ? setPreviewId(p.id) : setOpenId(p.id))} onCopy={canEdit ? () => onCopy?.(p) : undefined} /></li>)}</ul>
            </div>
          )}
          {myPrograms.length > 0 && (
            <div>
              <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">My programs</h4>
              <ul className="space-y-2">{myPrograms.map((p) => <li key={p.id}><ProgramCard program={p} onOpen={() => setOpenId(p.id)} onCopy={canEdit ? () => onCopy?.(p) : undefined} /></li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// Session templates — a timed-block skeleton the coach fills with drills.
// (The 90-min default follows the high-school timed-block model; the 60-min
// variant is the same shape, compressed.)
export const PRACTICE_STARTERS = SESSION_TEMPLATES.map((t) => ({
  name: t.name, cat: "Session", targetMin: t.targetMin, blocks: t.blocks,
  desc: t.blocks.map((b) => `${b.name} ${b.dur}'`).join(" · "),
  icon: t.targetMin === 90 ? Target : Clock, color: "#ff5a66",
}));

// One section row on the Practice home: title + a Create / Library split.
export const SectionBanner = ({ icon: Icon, title, count, onCreate, onLibrary }) => (
  <div className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
    <div className="flex items-center gap-3 px-4 pt-4 pb-3">
      <Icon className="w-5 h-5 text-zinc-400 flex-shrink-0" />
      <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2"><div className="font-display text-[26px] text-white">{title}</div><div className="text-[13px] text-zinc-400 tabular-nums">{count}</div></div>
    </div>
    <div className="grid grid-cols-2 gap-2 px-3 pb-3">
      <button onClick={onCreate} className="press min-h-11 rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white flex items-center justify-center gap-1.5 hover:bg-ink-700"><Plus className="w-4 h-4 text-brand-text" /> Create</button>
      <button onClick={onLibrary} className="press min-h-11 rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white flex items-center justify-center gap-1.5 hover:bg-ink-700"><Layers className="w-4 h-4 text-zinc-400" /> Library</button>
    </div>
  </div>
);

// "Create practice" entry: blank, a built-in starter, or a copy of an existing one.
export const NewPracticeChooser = ({ practices, onCreate }) => (
  <div className="px-5 pb-4 space-y-4">
    <div>
      <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Start from a template</h4>
      <div className="grid grid-cols-2 gap-2">
        {PRACTICE_STARTERS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.name} onClick={() => onCreate({ name: t.name, cat: t.cat, desc: t.desc, blocks: (t.blocks || []).map((b) => ({ ...b, drillId: "", notes: "" })), targetMin: t.targetMin || 90 })} className="press bg-ink-850 rounded-2xl p-3 border border-line flex flex-col gap-2 text-left hover:bg-ink-800">
              <div className="flex items-center justify-between w-full"><Icon className="w-5 h-5 text-zinc-400" /><span className="font-display text-[28px] text-white tabular-nums">{t.targetMin}'</span></div>
              <div className="min-w-0"><div className="font-semibold text-sm text-white truncate">{t.name}</div><div className="text-xs text-zinc-400 line-clamp-2 leading-snug mt-0.5">{t.desc}</div></div>
            </button>
          );
        })}
        <button onClick={() => onCreate({ name: "New practice" })} className="press rounded-2xl p-3 text-white flex flex-col gap-2 text-left bg-ink-850 border border-dashed border-line-strong hover:bg-ink-800">
          <Plus className="w-5 h-5 text-brand-text" />
          <div className="min-w-0"><div className="font-semibold text-sm">Blank</div><div className="text-xs text-zinc-400 leading-snug mt-0.5">Start from scratch</div></div>
        </button>
      </div>
    </div>
    {practices.length > 0 && (
      <div>
        <h4 className="text-[13px] font-semibold text-zinc-400 mb-2">Copy from library</h4>
        <div className="space-y-2">
          {practices.map((p) => (
            <button key={p.id} onClick={() => onCreate({ name: `${p.name} (copy)`, cat: p.cat || "", desc: p.desc || "", blocks: p.blocks || [] })} className="press w-full min-h-[56px] bg-ink-850 rounded-2xl p-3 border border-line flex items-center justify-between gap-2 text-left hover:bg-ink-800">
              <div className="min-w-0"><div className="text-[15px] font-semibold text-white truncate">{p.name}</div><div className="text-[13px] text-zinc-400">{p.blocks?.length || 0} drills{p.cat ? ` · ${p.cat}` : ""}</div></div>
              <Copy className="w-4 h-4 text-zinc-400 flex-shrink-0" />
            </button>
          ))}
        </div>
      </div>
    )}
  </div>
);

// Assign a program onto the calendar — the coach picks the DATE and TIME for
// each day (no fixed drop time), so other coaches can see what is scheduled
// and what they need to run.
export const AssignProgramModal = ({ program, practices, importEvents, onClose }) => {
  const todayStr = teamDateKey();
  const [days, setDays] = useState(() =>
    (program.days || []).map((d, i) => {
      // Calendar-day arithmetic on the date string (UTC noon avoids any
      // timezone rollover), so day N is exactly N days after today.
      const [y, m, dd] = todayStr.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, dd + i, 12));
      return { date: dt.toISOString().slice(0, 10), start: "15:00", end: "17:00" };
    })
  );
  const [busy, setBusy] = useState(false);
  const setDay = (i, field, value) => setDays(days.map((d, j) => (j === i ? { ...d, [field]: value } : d)));
  const practiceById = (id) => practices.find((p) => p.id === id);
  const confirmAssign = async () => {
    // Rest days (no session picked) stay off the calendar.
    const rows = program.days.map((day, i) => {
      if (!day.practiceId) return null;
      const practice = practiceById(day.practiceId);
      return {
        title: `${program.name}: ${day.label || `Day ${i + 1}`}${practice ? ` — ${practice.name}` : ""}`,
        date: days[i]?.date || todayStr,
        start: days[i]?.start || "15:00", end: days[i]?.end || "17:00",
        location: "", type: "Practice",
        programId: program.id, practiceId: day.practiceId,
      };
    }).filter(Boolean);
    if (!rows.length) { toast("This program has no sessions to schedule yet."); return; }
    if (rows.some((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r.date))) { toast("Pick a date for every session."); return; }
    if (rows.some((r) => r.end && r.start && r.end <= r.start)) { toast("Each session has to end after it starts."); return; }
    setBusy(true);
    try { await importEvents(rows, { notify: false }); toast(`Added ${rows.length} session${rows.length === 1 ? "" : "s"} to the calendar.`); onClose(); }
    catch (e) { toast("Couldn't assign — " + (e.message || "check rules.")); }
    finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/70 animate-fade-in flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-ink-900 border border-line rounded-t-3xl sm:rounded-3xl animate-sheet-up w-full max-w-md max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-ink-900 border-b border-line px-5 py-3 flex items-center justify-between z-10">
          <h3 className="font-display text-[22px] text-white">Assign “{program.name}”</h3>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center"><span className="w-8 h-8 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center"><X className="w-4 h-4" /></span></button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-[13px] text-zinc-400 leading-snug">Pick a date and time for each day. Other coaches will see these sessions on the calendar with the practice attached.</p>
          {program.days.map((day, i) => {
            const p = practiceById(day.practiceId);
            return (
              <div key={i} className="bg-ink-850 rounded-2xl p-3 border border-line space-y-2">
                <div className="text-sm font-semibold text-white">{day.label || `Day ${i + 1}`}{p ? ` — ${p.name}` : " — Rest day (not added to the calendar)"}</div>
                <div className={p ? "grid grid-cols-3 gap-2" : "hidden"}>
                  <input type="date" value={days[i]?.date || ""} onChange={(e) => setDay(i, "date", e.target.value)} aria-label="Date" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
                  <input type="time" value={days[i]?.start || ""} onChange={(e) => setDay(i, "start", e.target.value)} aria-label="Start time" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
                  <input type="time" value={days[i]?.end || ""} onChange={(e) => setDay(i, "end", e.target.value)} aria-label="End time" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm" />
                </div>
              </div>
            );
          })}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Cancel</button>
            <button onClick={confirmAssign} disabled={busy} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white disabled:opacity-40 bg-brand hover:bg-brand-deep">{busy ? "Adding…" : `Add ${program.days.filter((d) => d.practiceId).length} session${program.days.filter((d) => d.practiceId).length === 1 ? "" : "s"}`}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// openPlanId: open straight to that practice plan (Coach Hub Today).
export const PracticePage = ({ openPlanId = null, user, drills, addDrill, updateDrill, deleteDrill, practices, addPractice, updatePractice, deletePractice, programs, sharedPrograms = [], copyProgram: copyProgramTo, loadPlans, addProgram, updateProgram, deleteProgram, importEvents, events = [] }) => {
  const isAdmin = user.role === "admin";
  const [nav, setNav] = useState(() => (openPlanId ? { section: "practices", mode: "library", openId: openPlanId } : { section: "home", mode: null, openId: null }));
  const [assignTarget, setAssignTarget] = useState(null);
  const go = (section, mode, openId = null) => setNav({ section, mode, openId });
  const home = () => setNav({ section: "home", mode: null, openId: null });

  // Today's session is whichever assigned-program event lands on today.
  const today = teamDateKey();
  const todayEvent = events.find((e) => e.date === today && e.practiceId);
  const todayPractice = todayEvent && practices.find((p) => p.id === todayEvent.practiceId);

  // Assign a program: open the per-day date/time picker (no fixed drop time).
  const openAssign = (program) => {
    if (!program.days?.length) { toast("Add some days to the program first."); return; }
    setAssignTarget(program);
  };
  // Copy a shared program to make it your own.
  const copyProgram = async (program) => {
    if (program.fromTeam && !confirm(`Copy "${program.name}" from ${program.fromTeam} to your team? Its practice plans come with it.`)) return;
    try {
      await copyProgramTo(program);
      toast(program.fromTeam ? "Copied to your team — it's under My programs." : "Copied — open it to make it yours.");
    } catch (e) { toast("Couldn't copy — " + (e.message || "check rules.")); }
  };

  const createPracticeFrom = async (data) => {
    try { const ref = await addPractice(data); if (ref?.id) go("practices", "library", ref.id); }
    catch (e) { toast("Couldn't create — " + (e.message || "check rules.")); }
  };

  // ── Home: today's session + the three section banners ──
  if (nav.section === "home") {
    return (
      <div className="pt-4 pb-4 space-y-5">
        <div className="px-5">
          <h3 className="text-[13px] font-semibold text-zinc-400 mb-2">Today</h3>
          {todayPractice ? (
            <button onClick={() => go("practices", "library", todayPractice.id)} className="press relative overflow-hidden w-full text-left rounded-2xl p-4 border border-line bg-gradient-to-br from-brand-deep via-ink-900 to-ink-900">
              <span className="absolute -right-6 top-0 h-full w-16 bg-brand-bright/20 -skew-x-12" aria-hidden="true" />
              <span className="absolute right-6 top-0 h-full w-1.5 bg-brand-bright -skew-x-12" aria-hidden="true" />
              <div className="relative text-[13px] font-semibold text-brand-text tabular-nums">{todayEvent?.start ? formatHourTime(todayEvent.start) : "Today's session"}</div>
              <div className="relative font-display text-[32px] text-white mt-1 pr-10">{todayPractice.name}</div>
              <div className="relative text-[13px] text-zinc-300 mt-1.5">{todayPractice.blocks?.length || 0} drill{(todayPractice.blocks?.length || 0) === 1 ? "" : "s"}{(todayPractice.blocks || []).reduce((s, b) => s + parseBlockMin(b.dur), 0) > 0 ? ` · ${(todayPractice.blocks || []).reduce((s, b) => s + parseBlockMin(b.dur), 0)} min` : ""}{todayPractice.cat ? ` · ${todayPractice.cat}` : ""}</div>
            </button>
          ) : (
            <div className="rounded-2xl p-4 border border-line bg-ink-850">
              <p className="text-[15px] text-white font-semibold">No practice scheduled today.</p>
              <p className="text-[13px] text-zinc-400 mt-1">Assign a program to drop sessions onto the calendar.</p>
            </div>
          )}
        </div>
        <div className="px-5 space-y-3">
          <SectionBanner icon={Target} title="Drills" count={`${drills.length} drill${drills.length === 1 ? "" : "s"}`} onCreate={() => go("drills", "create")} onLibrary={() => go("drills", "library")} />
          <SectionBanner icon={Layers} title="Practices" count={`${practices.length} practice${practices.length === 1 ? "" : "s"}`} onCreate={() => go("practices", "create")} onLibrary={() => go("practices", "library")} />
          <SectionBanner icon={Goal} title="Programs" count={`${programs.length} program${programs.length === 1 ? "" : "s"}`} onCreate={() => go("programs", "create")} onLibrary={() => go("programs", "library")} />
        </div>
      </div>
    );
  }
  // (Assign modal is rendered below, after the section screen.)

  // ── Section screens (back to home + the chosen view) ──
  const sectionTitle = { drills: "Drills", practices: "Practices", programs: "Programs" }[nav.section];
  return (
    <div className="pt-3 pb-4">
      <div className="px-5 pb-4">
        <button onClick={home} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Practice</button>
        <h2 className="font-display text-[34px] text-white flex items-center gap-2.5"><span className="w-2 h-7 bg-brand-bright -skew-x-12" aria-hidden="true" />{sectionTitle}{nav.mode === "create" ? <span className="text-zinc-400"> · New</span> : null}</h2>
      </div>
      {nav.section === "drills" && <DrillsPage user={user} drills={drills} addDrill={addDrill} updateDrill={updateDrill} deleteDrill={deleteDrill} startCreating={nav.mode === "create"} />}
      {nav.section === "practices" && nav.mode === "create" && <NewPracticeChooser practices={practices} onCreate={createPracticeFrom} />}
      {nav.section === "practices" && nav.mode === "library" && <PracticesView practices={practices} drills={drills} canEdit={isAdmin} add={addPractice} update={updatePractice} del={deletePractice} initialOpenId={nav.openId} />}
      {nav.section === "programs" && <ProgramsView user={user} programs={programs} otherTeams={sharedPrograms} loadPlans={loadPlans} practices={practices} drills={drills} updatePractice={updatePractice} deletePractice={deletePractice} canEdit={isAdmin} add={addProgram} update={updateProgram} del={deleteProgram} onAssign={openAssign} onCopy={copyProgram} startCreating={nav.mode === "create"} />}
      {assignTarget && <AssignProgramModal program={assignTarget} practices={practices} importEvents={importEvents} onClose={() => setAssignTarget(null)} />}
    </div>
  );
};
