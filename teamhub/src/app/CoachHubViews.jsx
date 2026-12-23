// Coach Hub (v2.3) screens inside the Practice, Match and Insights tabs:
// the session timeline + field mode, the line-up check, the Insights
// summary, player files with development items, and film notes. All
// numbers come from the app's canonical helpers (gameStats, coachHub,
// playerHub); all writes go through useCoachDev / existing handlers.
import { useEffect, useMemo, useRef, useState } from "react";
import { where } from "firebase/firestore";
import { useCollection } from "../hooks/useCollection";
import { AlertTriangle, ChevronLeft, ChevronRight, Eye, Minus, NotebookPen, Pause, Play, Plus, SkipBack, SkipForward, Timer, Trash2, UserRound, X } from "lucide-react";
import { blockTimeline, compareWindows, finishedRows, INSIGHT_METRICS, nextGame, nextPractice, validateLineup } from "../lib/coachHub";
import { useMyGames } from "../hooks/useMyGames";
import { CoachSection } from "./CoachHub";
import { score as gameScore, teamTotals } from "../lib/gameStats";
import { myAppearances, POSITION_NAMES, STAT_GROUPS, windowTotals } from "../lib/playerHub";
import { DEV_STATUSES, DEV_STATUS_LABEL } from "../data/useCoachDev";
import { formatHourTime } from "./shared";

const card = "rounded-[19px] border border-white/[0.08]";
const cardBg = { background: "linear-gradient(180deg, #202025 0%, #141417 100%)" };
const eyebrow = "text-[12px] font-bold tracking-[0.14em] uppercase";
const btn = "press min-h-[44px] rounded-xl px-4 text-[15px] font-semibold flex items-center justify-center gap-2";
const input = "w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl px-3 py-2.5 text-[16px] focus:outline-none focus:ring-2 focus:ring-brand-bright";
const H3 = ({ children }) => <h3 className="font-display text-[23px] text-white">{children}</h3>;

// Accessible bottom sheet with focus restore and Escape to close.
export function Sheet({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`w-full ${wide ? "max-w-2xl" : "max-w-md"} max-h-[92dvh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border border-white/[0.08] bg-ink-850 p-5 space-y-4`}
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[30px] text-white leading-none">{title}</h2>
          <button ref={ref} onClick={onClose} aria-label="Close" className="press w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-white"><X className="w-6 h-6" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ─── Practice: session timeline, block detail, field mode ─────────────────
const BAR = ["bg-zinc-400", "bg-[#FF515C]", "bg-[#d2232f]", "bg-[#a3121d]", "bg-zinc-500"];

export function PracticeSession({ ev, plan, drills = [], onSaveBlocks, onOpenPlan, onAttendance, rsvpConfirmed = null }) {
  const [blocks, setBlocks] = useState(plan.blocks || []);
  const [open, setOpen] = useState(null); // block index
  const [field, setField] = useState(false);
  const [saving, setSaving] = useState("");
  const saved = JSON.stringify(plan.blocks || []);
  const dirty = JSON.stringify(blocks) !== saved;
  const tl = blockTimeline(ev?.start || "", blocks, ev?.end || "");
  const drillOf = (b) => drills.find((d) => d.id === b.drillId) || null;
  // Prompt before leaving with unsaved duration changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const setDur = (i, d) => setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, dur: String(Math.max(1, Math.min(120, d))) } : b)));
  const save = () => {
    setSaving("Saving…");
    Promise.resolve(onSaveBlocks(blocks)).then(() => setSaving("Saved to the plan."), () => setSaving("Not saved. Check your connection and try again."));
  };
  return (
    <section className="space-y-[10px]">
      <div className={`${card} p-[15px]`} style={cardBg}>
        <div className="flex items-start justify-between">
          <span className={`${eyebrow} text-zinc-300 min-w-0`}>{ev?.start ? `${formatHourTime(ev.start)} start` : "No start time"}{ev?.location ? ` · ${ev.location}` : ""}</span>
          <span className="text-[15px] font-semibold text-white tabular-nums whitespace-nowrap flex-shrink-0 pl-2">{tl.total} min</span>
        </div>
        <h3 className="font-display text-[26px] text-white mt-2 break-words">{plan.name || "Practice plan"}</h3>
        {tl.total > 0 && (
          <div className="mt-2 flex gap-1 h-2" role="img" aria-label={`Timeline: ${tl.rows.map((r) => `${r.name || "Block"} ${r.min} minutes`).join(", ")}`}>
            {tl.rows.map((r, i) => <span key={i} className={`rounded-full ${BAR[i % BAR.length]}`} style={{ flexGrow: r.min || 0.0001 }} />)}
          </div>
        )}
        {plan.desc && <p className="text-[14px] text-zinc-300 mt-2">{plan.desc}</p>}
        {tl.over > 0 && <p className="mt-2 text-[13px] font-semibold text-amber-300 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" aria-hidden="true" />Runs {tl.over} min past the {formatHourTime(ev.end)} end. The calendar isn't changed.</p>}
        <div className="grid grid-cols-2 gap-2 mt-3">
          <button onClick={() => setField(true)} disabled={!blocks.length} className={`${btn} bg-brand text-white disabled:opacity-40`}><Timer className="w-5 h-5 max-[359px]:hidden" aria-hidden="true" /><span className="whitespace-nowrap">Field mode</span></button>
          <button onClick={onOpenPlan} className={`${btn} bg-ink-700 text-white`}>Edit plan</button>
        </div>
      </div>
      {tl.rows.map((r, i) => (
        <button key={i} onClick={() => setOpen(i)} className={`press w-full ${card} p-[15px] flex items-center gap-3 text-left min-h-[64px]`} style={cardBg}>
          <span className="font-display text-[20px] text-[#FF515C] w-14 flex-shrink-0 tabular-nums">{r.at ? formatHourTime(r.at).replace(/ (AM|PM)$/, "") : `+${r.offset}`}</span>
          <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white truncate">{r.name || "Block"}</span><span className="block text-[13px] text-zinc-400">{r.min} minutes</span></span>
          <ChevronRight className="w-5 h-5 text-zinc-300" aria-hidden="true" />
        </button>
      ))}
      {onAttendance && <button onClick={onAttendance} className={`press w-full ${card} p-[15px] flex items-center justify-between text-left min-h-[56px]`} style={cardBg}><span className="text-[16px] font-semibold text-white">Attendance{rsvpConfirmed != null ? <span className="block text-[13px] font-normal text-zinc-400">{rsvpConfirmed} said they're coming · take attendance at practice</span> : null}</span><ChevronRight className="w-5 h-5 text-zinc-300" aria-hidden="true" /></button>}
      {dirty && (
        <div className="sticky bottom-2 z-10 rounded-2xl border border-brand/50 bg-ink-900 p-3 flex items-center gap-2" role="status">
          <span className="flex-1 text-[14px] text-white">Session is now {tl.total} min. Save to the plan?</span>
          <button onClick={() => { setBlocks(plan.blocks || []); setSaving(""); }} className={`${btn} bg-ink-700 text-white`}>Revert</button>
          <button onClick={save} className={`${btn} bg-brand text-white`}>Save</button>
        </div>
      )}
      {saving && !dirty && <p className="text-[13px] text-zinc-400" role="status">{saving}</p>}
      {open != null && blocks[open] && (
        <BlockSheet block={tl.rows[open]} drill={drillOf(blocks[open])} onClose={() => setOpen(null)} onDur={(d) => setDur(open, d)} />
      )}
      {field && <FieldMode rows={tl.rows} onClose={() => setField(false)} />}
    </section>
  );
}

function BlockSheet({ block, drill, onClose, onDur }) {
  const d = drill || {};
  const list = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).trim()).filter(Boolean);
  const setup = d.setup || {};
  const setupLine = [setup.lengthYd && setup.widthYd ? `${setup.lengthYd} × ${setup.widthYd} yd` : setup.grid, setup.teams, setup.cones != null ? `${setup.cones} cones` : "", setup.balls != null ? `${setup.balls} balls` : "", setup.goals != null ? `${setup.goals} goals` : ""].filter(Boolean).join(" · ");
  return (
    <Sheet title={block.name || "Block"} onClose={onClose}>
      <div className="flex items-center gap-3">
        <span className={`${eyebrow} text-zinc-300 flex-1`}>{block.at ? `${formatHourTime(block.at)} · ` : ""}Duration</span>
        <button onClick={() => onDur(block.min - 1)} aria-label="One minute less" className={`${btn} bg-ink-700 text-white w-11 px-0`}><Minus className="w-5 h-5" /></button>
        <span className="font-display text-[28px] text-white w-14 text-center tabular-nums" aria-live="polite">{block.min}</span>
        <button onClick={() => onDur(block.min + 1)} aria-label="One minute more" className={`${btn} bg-ink-700 text-white w-11 px-0`}><Plus className="w-5 h-5" /></button>
      </div>
      {!drill && <p className="text-[14px] text-zinc-400">{block.drillId ? "This drill was deleted from the library." : "No drill picked for this block."}</p>}
      {d.diagramImage && <img src={d.diagramImage} alt={`Diagram for ${block.name || "the drill"}`} className="w-full rounded-xl border border-line bg-white" />}
      {[["Coaching cues", list(d.cues)], ["Objectives", list(d.objectives)], ["How it works", list(d.howTo)]].map(([h, items]) => items.length ? (
        <div key={h}><p className={`${eyebrow} text-[#FF727B]`}>{h}</p><ul className="mt-1 space-y-1 text-[15px] text-zinc-200 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      ) : null)}
      {setupLine && <div><p className={`${eyebrow} text-[#FF727B]`}>Setup</p><p className="text-[15px] text-zinc-200 mt-1">{setupLine}</p></div>}
      {d.equipment && <div><p className={`${eyebrow} text-[#FF727B]`}>Equipment</p><p className="text-[15px] text-zinc-200 mt-1">{d.equipment}</p></div>}
      {(d.info || d.desc) && <div><p className={`${eyebrow} text-[#FF727B]`}>Progressions & constraints</p><p className="text-[15px] text-zinc-200 mt-1 whitespace-pre-line">{d.info || d.desc}</p></div>}
    </Sheet>
  );
}

// Field mode: one block at a time, a big countdown, pause, next, back.
export function FieldMode({ rows, onClose }) {
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(rows[0].min * 60);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [running]);
  const go = (n) => { const j = Math.max(0, Math.min(rows.length - 1, n)); setI(j); setLeft(rows[j].min * 60); };
  const r = rows[i];
  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
  return (
    <div className="fixed inset-0 z-[70] bg-ink-950 flex flex-col text-white" role="dialog" aria-modal="true" aria-label="Field mode" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
      <div className="flex items-center justify-between px-4 h-14">
        <span className={`${eyebrow} text-[#FF727B]`}>Block {i + 1} of {rows.length}</span>
        <button onClick={onClose} className={`${btn} bg-ink-800`}>Done</button>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
        <h2 className="font-display text-[40px] leading-none break-words">{r.name || "Block"}</h2>
        <p className="font-display text-[112px] leading-none mt-6 tabular-nums" aria-live="off">{mm}:{ss}</p>
        <p className="text-[16px] text-zinc-300 mt-2">{left === 0 ? "Time. Move to the next block." : `${r.min} min block`}</p>
        {rows[i + 1] && <p className="text-[15px] text-zinc-400 mt-6">Next: {rows[i + 1].name || "Block"} · {rows[i + 1].min} min</p>}
      </div>
      <div className="grid grid-cols-3 gap-3 px-4">
        <button onClick={() => go(i - 1)} disabled={i === 0} className={`${btn} bg-ink-800 min-h-[64px] disabled:opacity-30`} aria-label="Previous block"><SkipBack className="w-6 h-6" /></button>
        <button onClick={() => setRunning((v) => !v)} className={`${btn} bg-brand min-h-[64px] text-[18px]`}>{running ? <><Pause className="w-6 h-6" />Pause</> : <><Play className="w-6 h-6" />Start</>}</button>
        <button onClick={() => go(i + 1)} disabled={i === rows.length - 1} className={`${btn} bg-ink-800 min-h-[64px] disabled:opacity-30`} aria-label="Next block"><SkipForward className="w-6 h-6" /></button>
      </div>
    </div>
  );
}

// ─── Match: line-up check ─────────────────────────────────────────────────
export function LineupCheck({ lineup, nameOf, unavailable = [], onOpen }) {
  if (!lineup) return null;
  const problems = validateLineup(lineup.slots || [], { unavailable, nameOf });
  return (
    <button onClick={onOpen} className={`press w-full ${card} p-[15px] text-left`} style={cardBg}>
      <span className={`${eyebrow} ${problems.length ? "text-amber-300" : "text-emerald-300"}`}>{problems.length ? "Line-up needs attention" : "Line-up ready"}</span>
      <span className="block text-[16px] font-semibold text-white mt-1">{lineup.name || "Saved line-up"} · {lineup.formation}</span>
      {problems.length > 0 && <ul className="mt-1 text-[14px] text-zinc-300 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </button>
  );
}

// The next game's "can't make it" answers feed the line-up check.
export function MatchLineupCheck({ game, lineup, nameOf, onOpen }) {
  const rsvps = useCollection(game?.id && game.teamId ? "eventRsvps" : null, where("teamId", "==", game?.teamId || "-"), where("eventId", "==", game?.id || "-"));
  const out = Array.isArray(rsvps) ? rsvps.filter((r) => r.status === "out").map((r) => r.uid) : [];
  return <LineupCheck lineup={lineup} nameOf={nameOf} unavailable={out} onOpen={onOpen} />;
}

// ─── Insights summary ─────────────────────────────────────────────────────
const fmt = (m, v) => (v == null ? "—" : m.kind === "rate" ? `${(100 * v).toFixed(1)}%` : v.toFixed(1));

export function InsightsSummary({ games = [], events = [], loading = false }) {
  const [venue, setVenue] = useState("all");
  const [open, setOpen] = useState(null);
  const rows = useMemo(() => finishedRows(games, events, teamTotals, venue), [games, events, venue]);
  const cmp = useMemo(() => Object.fromEntries(INSIGHT_METRICS.map((m) => [m.id, compareWindows(rows, m, 5)])), [rows]);
  const any = cmp.onTargetPct;
  const opp = (list) => list.map((r) => `${r.game.homeAway === "away" ? "@" : "vs"} ${r.game.opponent || "Opponent"}`).join(", ");
  return (
    <section className="space-y-[10px]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <H3>Last five vs previous five</H3>
        <div className="flex gap-1" role="group" aria-label="Venue">
          {[["all", "All"], ["home", "Home"], ["away", "Away"]].map(([k, l]) => (
            <button key={k} onClick={() => setVenue(k)} aria-pressed={venue === k} className={`press min-h-[44px] px-3 rounded-full text-[14px] font-semibold ${venue === k ? "bg-brand text-white" : "bg-ink-800 text-zinc-300 border border-line"}`}>{l}</button>
          ))}
        </div>
      </div>
      {loading ? <p className="text-[14px] text-zinc-400">Loading…</p> : rows.length === 0 ? (
        <p className="text-[14px] text-zinc-400">No finished games{venue !== "all" ? ` ${venue === "home" ? "at home" : "away"}` : ""} yet.</p>
      ) : (
        <>
          <p className="text-[13px] text-zinc-400">Last {any.last.games} {any.last.games === 1 ? "game" : "games"}: {opp(any.last.rows)}.{any.prev.games ? ` Previous ${any.prev.games}: ${opp(any.prev.rows)}.` : " No earlier games to compare yet."}{any.last.games < 5 ? " Small sample." : ""}</p>
          <div className="grid grid-cols-2 gap-[10px]">
            {INSIGHT_METRICS.map((m) => {
              const c = cmp[m.id];
              return (
                <button key={m.id} onClick={() => setOpen(m)} className={`press ${card} p-[15px] text-left flex flex-col gap-1 min-h-[112px]`} style={cardBg} aria-label={`${m.label}: last ${c.last.games} ${fmt(m, c.last.value)}, previous ${c.prev.games} ${fmt(m, c.prev.value)}. Show how it's worked out`}>
                  <span className={`${eyebrow} text-zinc-300`}>{m.label}</span>
                  <span className="font-display text-[34px] leading-none text-white">{fmt(m, c.last.value)}</span>
                  <span className="text-[13px] text-zinc-400 mt-auto">Previous: {fmt(m, c.prev.value)}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-zinc-500">Rates are pooled (totals over the window), not an average of game percentages. Shots on target is accuracy; the per-game numbers are volume.</p>
        </>
      )}
      {open && (
        <Sheet title={open.label} onClose={() => setOpen(null)}>
          <p className="text-[14px] text-zinc-300">How it's worked out: {open.formula}.</p>
          {["last", "prev"].map((w) => {
            const c = cmp[open.id][w];
            return (
              <div key={w}>
                <p className={`${eyebrow} text-[#FF727B]`}>{w === "last" ? "Last five" : "Previous five"} · {c.games} {c.games === 1 ? "game" : "games"}</p>
                {c.games === 0 ? <p className="text-[14px] text-zinc-400 mt-1">No games.</p> : (
                  <>
                    <p className="text-[15px] text-white mt-1 tabular-nums">{open.kind === "rate" ? `${c.num} ÷ ${c.den} = ${fmt(open, c.value)}` : `${c.num} ÷ ${c.games} games = ${fmt(open, c.value)}`}</p>
                    <ul className="mt-1 text-[14px] text-zinc-300 space-y-0.5">
                      {c.rows.map((r) => <li key={r.game.id} className="flex justify-between gap-2"><span className="truncate">{r.game.date} {r.game.homeAway === "away" ? "@" : "vs"} {r.game.opponent || "Opponent"}</span><span className="tabular-nums">{open.kind === "rate" ? `${r.num} / ${r.den}` : r.num}</span></li>)}
                    </ul>
                  </>
                )}
              </div>
            );
          })}
        </Sheet>
      )}
    </section>
  );
}

// ─── Player files ─────────────────────────────────────────────────────────
export function PlayerFiles({ players = [], positionsByUid = {}, jerseyOf, onOpen }) {
  const [q, setQ] = useState("");
  const list = players
    .map((p) => ({ ...p, id: p.id || p.uid, jersey: jerseyOf(p) }))
    .filter((p) => { const s = q.trim().toLowerCase(); return !s || String(p.name || "").toLowerCase().includes(s) || String(p.jersey) === s.replace("#", "") || String(positionsByUid[p.id] || "").toLowerCase() === s; })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return (
    <section className="space-y-[10px]">
      <label className="block"><span className="sr-only">Search players</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, number or position" className={input} /></label>
      {list.length === 0 ? <p className="text-[14px] text-zinc-400">No players match.</p> : (
        <ul className={`${card} divide-y divide-white/[0.06] overflow-hidden`} style={cardBg}>
          {list.map((p) => (
            <li key={p.id}><button onClick={() => onOpen(p)} className="press w-full min-h-[56px] px-[15px] flex items-center gap-3 text-left">
              <span className="w-10 h-10 rounded-full bg-brand flex items-center justify-center font-display text-[17px] text-white flex-shrink-0">{p.jersey || p.initials || "?"}</span>
              <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white truncate">{p.name || p.email}</span><span className="block text-[13px] text-zinc-400">{POSITION_NAMES[positionsByUid[p.id]] || "No position set"}</span></span>
              <ChevronRight className="w-5 h-5 text-zinc-300" aria-hidden="true" />
            </button></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CoachPlayerFile({ player, positionsByUid = {}, jersey = "", games = [], events = [], dev, filmNotes = [], onClose }) {
  const uid = player.id || player.uid;
  const apps = useMemo(() => myAppearances(games, events, uid), [games, events, uid]);
  const last = windowTotals(apps, 0, 5), prev = windowTotals(apps, 5, 5);
  const items = dev.devItems.filter((d) => d.uid === uid).sort((a, b) => DEV_STATUSES.indexOf(a.status) - DEV_STATUSES.indexOf(b.status));
  const note = dev.devPrivate.find((n) => n.uid === uid) || null;
  const [noteText, setNoteText] = useState(note?.text || "");
  const [draft, setDraft] = useState({ title: "", detail: "", measure: "", due: "" });
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(null); // item to publish
  const [msg, setMsg] = useState("");
  const fail = (what) => () => setMsg(`Couldn't ${what}. Check your connection and try again.`);
  const add = () => {
    if (!draft.title.trim()) return;
    dev.addDevItem(uid, { ...draft, title: draft.title.trim() }).then(() => { setDraft({ title: "", detail: "", measure: "", due: "" }); setMsg("Saved as a draft. Players can't see drafts."); }, fail("save"));
  };
  const setStatus = (it, status) => dev.updateDevItem(it.id, { status }).then(() => setMsg(status === "published" ? `Published. ${player.name || "The player"} can now see it.` : `Marked ${DEV_STATUS_LABEL[status].toLowerCase()}.`), fail("update"));
  const mine = filmNotes.filter((f) => f.uid === uid);
  const published = items.filter((i) => i.status === "published");
  return (
    <Sheet title={player.name || "Player"} onClose={onClose} wide>
      <p className="text-[14px] text-zinc-300">{[jersey ? `#${jersey}` : "", POSITION_NAMES[positionsByUid[uid]] || ""].filter(Boolean).join(" · ") || "No number or position set"}</p>
      <div>
        <H3>Recent games</H3>
        {apps.length === 0 ? <p className="text-[14px] text-zinc-400 mt-1">No finished games with this player yet.</p> : (
          <>
            <p className="text-[13px] text-zinc-400 mt-1">Last {last.games} ({last.minutes} min) vs previous {prev.games} ({prev.minutes} min). Raw counts; no ratings.</p>
            <table className="w-full mt-2 text-[14px]">
              <thead><tr className="text-zinc-400 text-left"><th className="font-semibold py-1">Stat</th><th className="font-semibold text-right">Last {last.games}</th><th className="font-semibold text-right">Prev {prev.games}</th></tr></thead>
              <tbody>
                {STAT_GROUPS.flatMap((g) => g.stats).filter(([k]) => last[k] || prev[k]).map(([k, l]) => (
                  <tr key={k} className="border-t border-white/[0.06]"><td className="py-1 text-zinc-200">{l}</td><td className="text-right text-white tabular-nums">{last[k]}</td><td className="text-right text-zinc-300 tabular-nums">{prev[k]}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><H3>Development plan</H3><button onClick={() => setPreview(true)} className={`${btn} bg-ink-700 text-white`}><Eye className="w-4 h-4" aria-hidden="true" />Player view</button></div>
        {items.length === 0 && <p className="text-[14px] text-zinc-400">No items yet.</p>}
        {items.map((it) => (
          <div key={it.id} className="rounded-xl bg-ink-800 border border-line p-3 space-y-2">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-semibold text-white break-words">{it.title}</p>
                {it.detail && <p className="text-[14px] text-zinc-300 break-words">{it.detail}</p>}
                {(it.measure || it.due) && <p className="text-[13px] text-zinc-400">{[it.measure && `Measure: ${it.measure}`, it.due && `By ${it.due}`].filter(Boolean).join(" · ")}</p>}
              </div>
              <span className={`text-[12px] font-bold px-2 py-0.5 rounded-full ${it.status === "published" ? "bg-emerald-500/20 text-emerald-300" : it.status === "archived" ? "bg-ink-600 text-zinc-400" : "bg-amber-500/15 text-amber-300"}`}>{DEV_STATUS_LABEL[it.status] || it.status}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {it.status === "draft" && <button onClick={() => setStatus(it, "reviewed")} className={`${btn} bg-ink-700 text-white`}>Mark reviewed</button>}
              {(it.status === "draft" || it.status === "reviewed") && <button onClick={() => setConfirm(it)} className={`${btn} bg-brand text-white`}>Publish…</button>}
              {it.status === "published" && <button onClick={() => setStatus(it, "archived")} className={`${btn} bg-ink-700 text-white`}>Archive</button>}
              {it.status === "archived" && <button onClick={() => setStatus(it, "draft")} className={`${btn} bg-ink-700 text-white`}>Back to draft</button>}
              {it.status !== "published" && <button onClick={() => { if (window.confirm("Delete this item?")) dev.deleteDevItem(it.id).catch(fail("delete")); }} aria-label={`Delete ${it.title}`} className={`${btn} bg-ink-700 text-zinc-300 w-11 px-0`}><Trash2 className="w-4 h-4" /></button>}
            </div>
          </div>
        ))}
        <div className="rounded-xl border border-dashed border-line-strong p-3 space-y-2">
          <p className={`${eyebrow} text-zinc-300`}>New item (saved as a draft)</p>
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Focus, e.g. Scan before receiving" className={input} aria-label="Focus" />
          <textarea value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} placeholder="What it looks like (optional)" rows={2} className={input} aria-label="Detail" />
          <div className="grid grid-cols-2 gap-2">
            <input value={draft.measure} onChange={(e) => setDraft({ ...draft, measure: e.target.value })} placeholder="Measure, e.g. 3 key passes" className={input} aria-label="Measure" />
            <input type="date" value={draft.due} onChange={(e) => setDraft({ ...draft, due: e.target.value })} className={input} aria-label="Target date" />
          </div>
          <button onClick={add} disabled={!draft.title.trim()} className={`${btn} bg-brand text-white w-full disabled:opacity-40`}>Save draft</button>
        </div>
      </div>
      <div className="space-y-2">
        <H3>Private staff note</H3>
        <p className="text-[13px] text-zinc-400">Only coaches on this team can read this. It's never shown to the player.</p>
        <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={3} className={input} aria-label="Private staff note" />
        <button onClick={() => dev.savePrivateNote(uid, noteText, note?.id).then(() => setMsg("Note saved."), fail("save the note"))} disabled={noteText === (note?.text || "")} className={`${btn} bg-ink-700 text-white disabled:opacity-40`}>Save note</button>
      </div>
      {mine.length > 0 && (
        <div className="space-y-1">
          <H3>Film notes</H3>
          {mine.map((f) => <p key={f.id} className="text-[14px] text-zinc-200">{f.opponent || "Game"}{f.minute != null && f.minute !== "" ? ` · ${f.minute}'` : ""} · {f.topic}{f.cue ? ` — ${f.cue}` : ""}</p>)}
        </div>
      )}
      {msg && <p className="text-[14px] text-zinc-200" role="status">{msg}</p>}
      {confirm && (
        <Sheet title="Publish to player?" onClose={() => setConfirm(null)}>
          <p className="text-[15px] text-zinc-200">{player.name || "The player"} will see this on their profile. Staff notes stay private.</p>
          <div className="rounded-xl bg-ink-800 border border-line p-3"><p className="text-[15px] font-semibold text-white">{confirm.title}</p>{confirm.detail && <p className="text-[14px] text-zinc-300">{confirm.detail}</p>}</div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setConfirm(null)} className={`${btn} bg-ink-700 text-white`}>Cancel</button>
            <button onClick={() => { setStatus(confirm, "published"); setConfirm(null); }} className={`${btn} bg-brand text-white`}>Publish</button>
          </div>
        </Sheet>
      )}
      {preview && (
        <Sheet title="Player view" onClose={() => setPreview(false)}>
          <p className="text-[13px] text-zinc-400">What {player.name || "the player"} sees on their profile: published items only.</p>
          {published.length === 0 ? <p className="text-[14px] text-zinc-400">Nothing published yet.</p> : <DevItemList items={published} />}
        </Sheet>
      )}
    </Sheet>
  );
}

// Published items as players see them (also used on the player profile).
export const DevItemList = ({ items }) => (
  <ul className="space-y-2">
    {items.map((it) => (
      <li key={it.id} className="rounded-xl bg-ink-800 border border-line p-3">
        <p className="text-[15px] font-semibold text-white break-words">{it.title}</p>
        {it.detail && <p className="text-[14px] text-zinc-300 break-words">{it.detail}</p>}
        {(it.measure || it.due) && <p className="text-[13px] text-zinc-400">{[it.measure && `Measure: ${it.measure}`, it.due && `By ${it.due}`].filter(Boolean).join(" · ")}</p>}
      </li>
    ))}
  </ul>
);

// ─── Film notes ───────────────────────────────────────────────────────────
const isLink = (u) => /^https:\/\/\S+$/i.test(String(u || "").trim());
export function FilmNotes({ notes = [], games = [], players = [], dev, onBack }) {
  const finals = games.filter((g) => g.status === "final");
  const [f, setF] = useState({ gameId: finals[0]?.id || "", minute: "", uid: "", topic: "", cue: "", videoUrl: "" });
  const [msg, setMsg] = useState("");
  const nameOf = (u) => players.find((p) => (p.id || p.uid) === u)?.name || "";
  const add = () => {
    const g = finals.find((x) => x.id === f.gameId);
    const minute = f.minute === "" ? null : Math.max(0, Math.min(130, parseInt(f.minute, 10) || 0));
    dev.addFilmNote({ ...f, minute, opponent: g ? `${g.homeAway === "away" ? "@" : "vs"} ${g.opponent || "Opponent"}` : "", videoUrl: isLink(f.videoUrl) ? f.videoUrl.trim() : "" })
      .then(() => { setF({ ...f, minute: "", uid: "", topic: "", cue: "", videoUrl: "" }); setMsg("Film note saved."); }, () => setMsg("Couldn't save. Check your connection and try again."));
  };
  const sorted = [...notes].sort((a, b) => String(b.gameId).localeCompare(String(a.gameId)) || (a.minute ?? 0) - (b.minute ?? 0));
  return (
    <div className="px-[18px] pt-2 pb-6 space-y-[10px]">
      <button onClick={onBack} className="min-h-[44px] -ml-1 text-[15px] font-semibold text-zinc-300 flex items-center gap-1"><ChevronLeft className="w-5 h-5" />Insights</button>
      <h2 className="font-display text-[40px] leading-none text-white">Film notes</h2>
      <p className="text-[13px] text-zinc-400">Staff only. Add a video link only when it points at the right moment; otherwise the match minute is the review marker.</p>
      <div className={`${card} p-[15px] space-y-2`} style={cardBg}>
        <select value={f.gameId} onChange={(e) => setF({ ...f, gameId: e.target.value })} className={input} aria-label="Game">
          {finals.length === 0 && <option value="">No finished games</option>}
          {finals.map((g) => <option key={g.id} value={g.id}>{g.date} {g.homeAway === "away" ? "@" : "vs"} {g.opponent || "Opponent"}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input inputMode="numeric" value={f.minute} onChange={(e) => setF({ ...f, minute: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="Minute" className={input} aria-label="Match minute" />
          <select value={f.uid} onChange={(e) => setF({ ...f, uid: e.target.value })} className={input} aria-label="Player">
            <option value="">Whole team</option>
            {players.map((p) => <option key={p.id || p.uid} value={p.id || p.uid}>{p.name || p.email}</option>)}
          </select>
        </div>
        <input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder="Topic, e.g. Press trigger" className={input} aria-label="Topic" />
        <input value={f.cue} onChange={(e) => setF({ ...f, cue: e.target.value })} placeholder="Coaching cue" className={input} aria-label="Coaching cue" />
        <input value={f.videoUrl} onChange={(e) => setF({ ...f, videoUrl: e.target.value })} placeholder="Video link at that moment (optional, https)" className={input} aria-label="Video link" />
        {f.videoUrl && !isLink(f.videoUrl) && <p className="text-[13px] text-amber-300">Only full https links are saved.</p>}
        <button onClick={add} disabled={!f.gameId || !f.topic.trim()} className={`${btn} bg-brand text-white w-full disabled:opacity-40`}>Add note</button>
        {msg && <p className="text-[14px] text-zinc-200" role="status">{msg}</p>}
      </div>
      {sorted.length === 0 ? <p className="text-[14px] text-zinc-400">No film notes yet.</p> : sorted.map((n) => (
        <div key={n.id} className={`${card} p-[15px]`} style={cardBg}>
          <p className={`${eyebrow} text-[#FF727B]`}>{n.opponent || "Game"}{n.minute != null ? ` · ${n.minute}'` : ""}{n.uid ? ` · ${nameOf(n.uid)}` : " · Team"}</p>
          <p className="text-[16px] font-semibold text-white mt-1 break-words">{n.topic}</p>
          {n.cue && <p className="text-[14px] text-zinc-300 break-words">{n.cue}</p>}
          <div className="flex gap-2 mt-2">
            {isLink(n.videoUrl) && <a href={n.videoUrl} target="_blank" rel="noreferrer" className={`${btn} bg-ink-700 text-white`}>Open video</a>}
            <button onClick={() => { if (window.confirm("Delete this film note?")) dev.deleteFilmNote(n.id); }} aria-label="Delete film note" className={`${btn} bg-ink-700 text-zinc-300 w-11 px-0`}><Trash2 className="w-4 h-4" /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Tab bodies ───────────────────────────────────────────────────────────
// Practice tab: the next practice's session (timeline, block detail, field
// mode) above the tool list. Remounts per plan so edits never leak across
// plans or squads.
export function PracticeTabTop({ events, practices, drills, todayKey, nowHM, updatePractice, onOpenPlan, onAttachPlan }) {
  const ev = nextPractice(events, todayKey, nowHM);
  if (!ev) return null;
  const plan = ev.practiceId ? practices.find((p) => p.id === ev.practiceId) : null;
  const when = ev.date === todayKey ? "Today" : ev.date;
  if (!plan) {
    return (
      <div className={`${card} p-[15px]`} style={cardBg}>
        <span className={`${eyebrow} text-zinc-300`}>Next practice · {when}{ev.start ? ` · ${formatHourTime(ev.start)}` : ""}</span>
        <p className="text-[16px] text-white mt-1">No practice plan attached.</p>
        <button onClick={() => onAttachPlan(ev)} className={`${btn} bg-ink-700 text-white mt-2`}>Attach a plan</button>
      </div>
    );
  }
  return (
    <div className="space-y-[10px]">
      <p className={`${eyebrow} text-[#FF727B]`}>Next practice · {when}</p>
      <PracticeSession key={`${plan.id}:${ev.id}`} ev={ev} plan={plan} drills={drills} onSaveBlocks={(blocks) => updatePractice(plan.id, { blocks })} onOpenPlan={() => onOpenPlan(plan.id)} />
    </div>
  );
}

// Match tab: the newest saved line-up checked against the next game, and
// the last finished game with its report and exports one tap away.
export function MatchTabTop({ user, activeTeamId, events, todayKey, nowHM, lineups, nameOf, onOpenLineups, onOpenGame }) {
  const { games, events: gameEvents } = useMyGames(user, activeTeamId);
  const next = nextGame(events, todayKey, nowHM);
  const lineup = lineups[0] || null;
  const last = games.find((g) => g.status === "final") || null;
  const sc = last ? gameScore(gameEvents.filter((e) => e.gameId === last.id)) : null;
  return (
    <div className="space-y-[10px]">
      {next && <p className={`${eyebrow} text-[#FF727B]`}>Next game · {next.date === todayKey ? "Today" : next.date}{next.start ? ` · ${formatHourTime(next.start)}` : ""} · {next.title || "Game"}</p>}
      {lineup ? (next ? <MatchLineupCheck game={next} lineup={lineup} nameOf={nameOf} onOpen={onOpenLineups} /> : <LineupCheck lineup={lineup} nameOf={nameOf} onOpen={onOpenLineups} />) : null}
      {last && (
        <button onClick={() => onOpenGame(last.id)} className={`press w-full ${card} p-[15px] text-left`} style={cardBg}>
          <span className={`${eyebrow} text-zinc-300`}>Last result · {last.date}</span>
          <span className="block font-display text-[26px] text-white mt-1">{last.homeAway === "away" ? "@" : "vs"} {last.opponent || "Opponent"} {sc.us}–{sc.them}</span>
          <span className="block text-[14px] text-zinc-400">Check the data, then report, notes and exports. Nothing is sent until you choose.</span>
        </button>
      )}
    </div>
  );
}

// Insights tab: the last-five summary, player files and film notes.
// Mounted with key={activeTeamId}, so a squad switch clears any open
// private view.
export function InsightsTab({ user, activeTeamId, players, positionsByUid, jerseyOf, dev, sectionItems }) {
  const { games, events, loading } = useMyGames(user, activeTeamId);
  const [panel, setPanel] = useState(null); // "players" | "film"
  const [player, setPlayer] = useState(null);
  if (panel === "film") return <FilmNotes notes={dev.filmNotes} games={games} players={players} dev={dev} onBack={() => setPanel(null)} />;
  if (panel === "players") {
    return (
      <div className="px-[18px] pt-2 pb-6 space-y-[10px]">
        <button onClick={() => setPanel(null)} className="min-h-[44px] -ml-1 text-[15px] font-semibold text-zinc-300 flex items-center gap-1"><ChevronLeft className="w-5 h-5" />Insights</button>
        <h2 className="font-display text-[40px] leading-none text-white">Player files</h2>
        <p className="text-[13px] text-zinc-400">Development plans start as drafts. Players only see an item after you publish it; private notes never reach them.</p>
        <PlayerFiles players={players} positionsByUid={positionsByUid} jerseyOf={jerseyOf} onOpen={setPlayer} />
        {player && <CoachPlayerFile player={player} positionsByUid={positionsByUid} jersey={jerseyOf(player)} games={games} events={events} dev={dev} filmNotes={dev.filmNotes} onClose={() => setPlayer(null)} />}
      </div>
    );
  }
  const drafts = dev.devItems.filter((d) => d.status === "draft" || d.status === "reviewed").length;
  return (
    <CoachSection eyebrowText={sectionItems.eyebrow} title="Insights" items={[
      { id: "players", icon: UserRound, title: "Player files", sub: `${players.length} players${drafts ? ` · ${drafts} unpublished ${drafts === 1 ? "item" : "items"}` : ""}`, onClick: () => setPanel("players") },
      ...sectionItems.items,
      { id: "filmnotes", icon: NotebookPen, title: "Film notes", sub: dev.filmNotes.length ? `${dev.filmNotes.length} notes` : "Minute-by-minute review notes", onClick: () => setPanel("film") },
    ]} top={<div className="pb-2"><InsightsSummary games={games} events={events} loading={loading} /></div>} />
  );
}
