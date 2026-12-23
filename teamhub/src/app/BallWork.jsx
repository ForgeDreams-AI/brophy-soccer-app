// Train → Ball work: drills a player can do on their own to improve their
// touch. Two sources, both labelled: built-in solo drills (data/touchDrills)
// and drills a coach picked from the team's library (useSkillDrills).
// Coaches see the same page with add / remove controls.
import { useMemo, useState } from "react";
import { ChevronRight, Play, Plus, Search, Timer, Trash2 } from "lucide-react";
import { TOUCH_DRILLS, TOUCH_GROUPS, quickSession } from "../data/touchDrills";
import { FieldMode, Sheet } from "./CoachHubViews";

const card = "rounded-[19px] border border-white/[0.08]";
const cardBg = { background: "linear-gradient(180deg, #202025 0%, #141417 100%)" };
const eyebrow = "text-[12px] font-bold tracking-[0.14em] uppercase";
const btn = "press min-h-[44px] rounded-xl px-4 text-[15px] font-semibold flex items-center justify-center gap-2";
const input = "w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl px-3 py-2.5 text-[16px] focus:outline-none focus:ring-2 focus:ring-brand-bright";
const list = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).trim()).filter(Boolean);
const playersLabel = (d) => (d?.players ? (/^\d/.test(String(d.players)) ? `${d.players} players` : String(d.players)) : "");
// Fewest players first: a drill for 1–2 players suits solo work.
const minPlayers = (d) => { const m = String(d?.players || "").match(/\d+/); return m ? Number(m[0]) : 99; };
const minutesOf = (d) => Math.max(1, parseInt(String(d?.dur || ""), 10) || 5);

function Bullets({ title, items }) {
  if (!items.length) return null;
  return (
    <div>
      <p className={`${eyebrow} text-[#FF727B]`}>{title}</p>
      <ul className="mt-1 space-y-1 text-[15px] text-zinc-200 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

function Row({ title, sub, onClick, right = null }) {
  return (
    <div className={`${card} flex items-center`} style={cardBg}>
      <button onClick={onClick} className="press flex-1 min-w-0 min-h-[64px] px-[15px] py-3 flex items-center gap-3 text-left">
        <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white break-words">{title}</span>{sub && <span className="block text-[13px] text-zinc-400 break-words">{sub}</span>}</span>
        <ChevronRight className="w-5 h-5 text-zinc-300 flex-shrink-0" aria-hidden="true" />
      </button>
      {right}
    </div>
  );
}

export default function BallWorkPage({ isCoach = false, drills = [], picks = [], addPick, updatePick, removePick }) {
  const [group, setGroup] = useState("all");
  const [open, setOpen] = useState(null); // { kind: "built" | "lib", drill, pick? }
  const [timer, setTimer] = useState(null); // rows for FieldMode
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const byId = useMemo(() => new Map(drills.map((d) => [d.id, d])), [drills]);
  const pickList = Array.isArray(picks) ? picks : [];
  const coachDrills = pickList.map((p) => ({ pick: p, drill: byId.get(p.drillId) })).filter((x) => x.drill);
  const quick = quickSession();
  const quickMin = quick.reduce((n, d) => n + d.min, 0);
  const shown = TOUCH_DRILLS.filter((d) => group === "all" || d.group === group);
  const fail = (what) => () => setMsg(`Couldn't ${what}. Check your connection and try again.`);

  return (
    <div className="px-[18px] pb-6 space-y-[10px]">
      <div className={`${card} p-[15px]`} style={cardBg}>
        <p className={`${eyebrow} text-zinc-300`}>Quick session · {quickMin} min · ball{quick.some((d) => d.gear.includes("Wall")) ? ", wall" : ""}, cones</p>
        <p className="text-[16px] text-white mt-1">{quick.map((d) => d.name).join(" → ")}</p>
        <button onClick={() => setTimer(quick.map((d) => ({ name: d.name, min: d.min })))} className={`${btn} bg-brand text-white w-full mt-3`}><Play className="w-5 h-5" aria-hidden="true" />Start session</button>
      </div>

      {(coachDrills.length > 0 || isCoach) && (
        <section className="space-y-[10px] pt-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-[23px] text-white">From your coaches</h3>
            {isCoach && <button onClick={() => setAdding(true)} className={`${btn} bg-ink-700 text-white`}><Plus className="w-4 h-4" aria-hidden="true" />Add drill</button>}
          </div>
          {isCoach && <p className="text-[13px] text-zinc-400">Players on this squad see these. Pick drills from the library that work with one or two players.</p>}
          {coachDrills.length === 0 && <p className="text-[14px] text-zinc-400">None picked yet.</p>}
          {coachDrills.map(({ pick, drill }) => (
            <Row key={pick.id} title={drill.title || drill.name} sub={[pick.note, drill.cat, drill.dur ? `${drill.dur} min` : ""].filter(Boolean).join(" · ")}
              onClick={() => setOpen({ kind: "lib", drill, pick })}
              right={isCoach ? <button onClick={() => { if (window.confirm(`Remove "${drill.name}" from players' ball work?`)) removePick(drill.id).catch(fail("remove it")); }} aria-label={`Remove ${drill.name}`} className="press w-11 h-11 mr-2 rounded-xl flex items-center justify-center text-zinc-300"><Trash2 className="w-4 h-4" /></button> : null} />
          ))}
        </section>
      )}

      <section className="space-y-[10px] pt-2">
        <h3 className="font-display text-[23px] text-white">On your own</h3>
        <div className="flex gap-2 overflow-x-auto -mx-[18px] px-[18px] pb-1" role="group" aria-label="Drill type">
          {[{ id: "all", label: "All" }, ...TOUCH_GROUPS].map((g) => (
            <button key={g.id} onClick={() => setGroup(g.id)} aria-pressed={group === g.id} className={`press min-h-[44px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap ${group === g.id ? "bg-brand text-white" : "bg-ink-800 text-zinc-300 border border-line"}`}>{g.label}</button>
          ))}
        </div>
        {shown.map((d) => <Row key={d.id} title={d.name} sub={`${d.min} min · ${d.gear.join(", ")}`} onClick={() => setOpen({ kind: "built", drill: d })} />)}
      </section>
      {msg && <p className="text-[14px] text-zinc-200" role="status">{msg}</p>}

      {open?.kind === "built" && (
        <Sheet title={open.drill.name} onClose={() => setOpen(null)}>
          <p className="text-[14px] text-zinc-300">{open.drill.min} min · {open.drill.gear.join(", ")}</p>
          <Bullets title="How" items={open.drill.steps} />
          <Bullets title="Focus on" items={open.drill.cues} />
          {open.drill.harder && <div><p className={`${eyebrow} text-[#FF727B]`}>Make it harder</p><p className="text-[15px] text-zinc-200 mt-1">{open.drill.harder}</p></div>}
          <button onClick={() => { setTimer([{ name: open.drill.name, min: open.drill.min }]); setOpen(null); }} className={`${btn} bg-brand text-white w-full`}><Timer className="w-5 h-5" aria-hidden="true" />Start {open.drill.min}-min timer</button>
        </Sheet>
      )}
      {open?.kind === "lib" && (
        <LibrarySheet drill={open.drill} pick={open.pick} isCoach={isCoach} onClose={() => setOpen(null)}
          onTimer={() => { setTimer([{ name: open.drill.name, min: minutesOf(open.drill) }]); setOpen(null); }}
          onNote={(note) => updatePick(open.drill.id, note).then(() => setMsg("Note saved."), fail("save the note"))} />
      )}
      {adding && (
        <AddFromLibrary drills={drills} picked={new Set(pickList.map((p) => p.drillId))} onClose={() => setAdding(false)}
          onAdd={(d, note) => addPick(d.id, note).then(() => { setAdding(false); setMsg(`Added "${d.name}". Players can see it now.`); }, fail("add it"))} />
      )}
      {timer && <FieldMode rows={timer} onClose={() => setTimer(null)} />}
    </div>
  );
}

function LibrarySheet({ drill: d, pick, isCoach, onClose, onTimer, onNote }) {
  const [note, setNote] = useState(pick?.note || "");
  const setup = d.setup || {};
  const setupLine = [setup.lengthYd && setup.widthYd ? `${setup.lengthYd} × ${setup.widthYd} yd` : setup.grid, playersLabel(d), d.equipment].filter(Boolean).join(" · ");
  return (
    <Sheet title={d.title || d.name} onClose={onClose}>
      {pick?.note && !isCoach && <p className="text-[15px] text-white rounded-xl bg-brand/20 border border-brand/40 px-3 py-2">Coach: {pick.note}</p>}
      {setupLine && <p className="text-[14px] text-zinc-300">{setupLine}</p>}
      {d.diagramImage && <img src={d.diagramImage} alt={`Diagram for ${d.name}`} className="w-full rounded-xl border border-line bg-white" />}
      {!d.diagramImage && d.diagram && <img src={d.diagram} alt={`Diagram for ${d.name}`} className="w-full rounded-xl border border-line bg-white" />}
      <Bullets title="How" items={list(d.howTo)} />
      <Bullets title="Focus on" items={list(d.cues)} />
      <Bullets title="Goals" items={list(d.objectives)} />
      {(d.info || d.desc) && <p className="text-[15px] text-zinc-200 whitespace-pre-line">{d.info || d.desc}</p>}
      {d.videoUrl && /^https:\/\//i.test(d.videoUrl) && <a href={d.videoUrl} target="_blank" rel="noreferrer" className={`${btn} bg-ink-700 text-white`}>Watch the video</a>}
      <button onClick={onTimer} className={`${btn} bg-brand text-white w-full`}><Timer className="w-5 h-5" aria-hidden="true" />Start {minutesOf(d)}-min timer</button>
      {isCoach && (
        <div className="space-y-2 pt-2 border-t border-line">
          <label className="block text-[13px] text-zinc-400">Note for players (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Weak foot only, 3 rounds" className={`${input} mt-1`} /></label>
          <button onClick={() => onNote(note.trim())} disabled={note.trim() === (pick?.note || "")} className={`${btn} bg-ink-700 text-white disabled:opacity-40`}>Save note</button>
        </div>
      )}
    </Sheet>
  );
}

function AddFromLibrary({ drills, picked, onClose, onAdd }) {
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState(null);
  const [note, setNote] = useState("");
  const s = q.trim().toLowerCase();
  const matches = drills
    .filter((d) => (d.kind || "drill") === "drill" && d.name && d.cat !== "Full Practices" && !picked.has(d.id))
    .filter((d) => !s || [d.name, d.title, d.cat, (d.tags || []).join(" ")].join(" ").toLowerCase().includes(s))
    .sort((a, b) => (minPlayers(a) <= 2 ? 0 : 1) - (minPlayers(b) <= 2 ? 0 : 1) || (a.cat === "Technique Drills" ? 0 : 1) - (b.cat === "Technique Drills" ? 0 : 1) || String(a.name).localeCompare(String(b.name)))
    .slice(0, 40);
  if (chosen) {
    return (
      <Sheet title="Add for players" onClose={onClose}>
        <p className="text-[16px] font-semibold text-white">{chosen.name}</p>
        <p className="text-[13px] text-zinc-400">{[chosen.cat, playersLabel(chosen)].filter(Boolean).join(" · ")}</p>
        <label className="block text-[13px] text-zinc-400">Note for players (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Weak foot only, 3 rounds" className={`${input} mt-1`} /></label>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setChosen(null)} className={`${btn} bg-ink-700 text-white`}>Back</button>
          <button onClick={() => onAdd(chosen, note.trim())} className={`${btn} bg-brand text-white`}>Add</button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Add from the library" onClose={onClose}>
      <label className="relative block"><span className="sr-only">Search drills</span><Search className="w-5 h-5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search drills" className={`${input} pl-10`} /></label>
      <p className="text-[13px] text-zinc-400">Drills for 1–2 players first, then technique drills. Check the drill works with one or two players before adding it.</p>
      {matches.length === 0 ? <p className="text-[14px] text-zinc-400">No drills match.</p> : (
        <ul className="divide-y divide-white/[0.06]">
          {matches.map((d) => (
            <li key={d.id}><button onClick={() => setChosen(d)} className="press w-full min-h-[56px] py-2 flex items-center gap-3 text-left">
              <span className="flex-1 min-w-0"><span className="block text-[15px] font-semibold text-white break-words">{d.name}</span><span className="block text-[13px] text-zinc-400">{[d.cat, playersLabel(d)].filter(Boolean).join(" · ")}</span></span>
              <Plus className="w-5 h-5 text-zinc-300" aria-hidden="true" />
            </button></li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
