// ─── Coach Center → Intelligence ───────────────────────────────────────────
// Coach-only analytics over finished games. Everything shown here comes from
// the pure modules in lib/intelligence (tested on fixtures); this file only
// loads data, picks a game and lays the numbers out. Every number can be
// tapped to see its definition, its top and bottom, and the taps behind it.
// Nothing here writes to games or gameEvents: corrections go to the
// coach-only gameReviews overlay and never change the original taps.
import { useMemo, useState } from "react";
import { where } from "firebase/firestore";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Info, Play, RotateCcw } from "lucide-react";
import { db } from "../firebase";
import { useCollection, isLoading } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { BTN_SECONDARY, Sheet } from "../app/shared";
import { SkelList } from "./Skeleton";
import { shortName } from "./game/common";
import { shareOrDownload } from "../lib/gameExport";
import { prepareGame, sampleLabelMs, clockText, coverageText } from "../lib/intelligence/confidence";
import { formulaFor, teamMetrics } from "../lib/intelligence/teamMetrics";
import { playerMetrics } from "../lib/intelligence/playerMetrics";
import { passingNetwork } from "../lib/intelligence/passingNetwork";
import { seasonAnalysis } from "../lib/intelligence/seasonAnalysis";
import { matchDiagnosis } from "../lib/intelligence/matchDiagnosis";
import { validateGame, VALIDATION_CODES } from "../lib/intelligence/dataValidation";
import { seasonExportFile } from "../lib/intelligence/seasonExport";
import { pilotRatings } from "../lib/intelligence/playerRatings";
import { CATEGORY_LABEL, ROLE_LABEL } from "../lib/intelligence/ratingConfig";
import { ACTION_LABEL as EVENT_LABEL, applyAliases } from "../lib/gameStats";
import { groupByPosition, notJoinedPlayers, sheetAliases } from "../data/rosterPositions";

const TABS = [
  { id: "match", label: "Match" },
  { id: "players", label: "Players" },
  { id: "passing", label: "Passing" },
  { id: "season", label: "Season" },
  { id: "data", label: "Data" },
];
const CARD = "rounded-2xl bg-ink-850 border border-line";
const fmt = (v, unit) => {
  if (v == null || !Number.isFinite(v)) return "—";
  if (unit === "pct") return `${Math.round(v)}%`;
  if (unit === "rate") return (Math.round(v * 100) / 100).toString();
  return String(Math.round(v * 10) / 10);
};
const mins = (ms) => (ms == null ? "—" : `${Math.round(ms / 60000)}′`);

export default function IntelligencePage({ activeTeamId, allUsers = [], positionsByUid, isCoach = false, onOpenTracker }) {
  const gamesRaw = useCollection(activeTeamId && isCoach ? "games" : null, where("teamId", "==", activeTeamId));
  const eventsRaw = useCollection(activeTeamId && isCoach ? "gameEvents" : null, where("teamId", "==", activeTeamId));
  // Coach-only overlay; the rules refuse this read for anyone else.
  const reviewsRaw = useCollection(activeTeamId && isCoach ? "gameReviews" : null, where("teamId", "==", activeTeamId));
  const [tab, setTab] = useState("match");
  const [gameId, setGameId] = useState(null);
  const [explain, setExplain] = useState(null);
  const [playerUid, setPlayerUid] = useState(null);

  const loading = isLoading(gamesRaw) || isLoading(eventsRaw) || isLoading(reviewsRaw);
  // Same position groups and sheet-player aliases as Game Stats, so a
  // player's numbers and role match what the coach sees there.
  const roster = useMemo(() => {
    const team = allUsers.filter((u) => (u.role || "player") === "player" && (u.teamIds || []).includes(activeTeamId));
    const { groups: joined, notJoined } = groupByPosition(team, activeTeamId, positionsByUid || {});
    const extra = notJoinedPlayers(notJoined);
    const groupOf = {};
    for (const [g, list] of Object.entries(joined)) for (const p of [...list, ...(extra[g] || [])]) groupOf[p.id] = g;
    return { groupOf, alias: sheetAliases(joined) };
  }, [allUsers, activeTeamId, positionsByUid]);
  const data = useMemo(() => {
    if (loading) return null;
    const { games: gamesA, events: eventsA } = applyAliases(gamesRaw, eventsRaw, roster.alias);
    const byGame = {};
    for (const e of eventsA) (byGame[e.gameId] ||= []).push(e);
    const reviews = Object.fromEntries(reviewsRaw.map((r) => [r.gameId || r.id, r]));
    const prepared = [...gamesA]
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.id).localeCompare(String(a.id)))
      .map((g) => ({ ...prepareGame(g, byGame[g.id] || [], reviews[g.id] || null), raw: byGame[g.id] || [], review: reviews[g.id] || null }));
    const finals = prepared.filter((p) => p.norm.meta.final);
    return { prepared, finals, byGame, reviews, groupOf: roster.groupOf };
  }, [loading, gamesRaw, eventsRaw, reviewsRaw, roster]);

  const userById = useMemo(() => Object.fromEntries(allUsers.map((u) => [u.id, u])), [allUsers]);
  const fullName = (uid, game) => userById[uid]?.name || game?.roster?.[uid]?.name || null;
  // "Franco C." like the tracker; tables are narrow on a phone.
  const nameOf = (uid, game) => { const n = fullName(uid, game); return n ? shortName(n) : uid ? "Former player" : "No player recorded"; };

  if (!isCoach) return <div className="p-4 text-zinc-400">Intelligence is for coaches only.</div>;
  if (loading) return <div className="p-4"><SkelList rows={5} /></div>;
  if (!data.finals.length) {
    return (
      <div className="p-4 space-y-3">
        <div className={`${CARD} p-5`}>
          <p className="font-display text-xl text-white">No finished games yet</p>
          <p className="text-zinc-400 text-sm mt-1">Intelligence reads finished games. Track a game and tap End game, and it appears here.</p>
        </div>
        <button className={BTN_SECONDARY} onClick={onOpenTracker}><Play className="w-4 h-4" /> Open the live tracker</button>
      </div>
    );
  }
  const current = data.finals.find((p) => p.norm.game.id === gameId) || data.finals[0];
  const ctx = { data, current, nameOf, setExplain, setGameId, setPlayerUid, onOpenTracker, activeTeamId };

  return (
    <div className="pb-8">
      <div className="px-4 pt-1 pb-3 flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl text-white">Intelligence</h1>
        <button onClick={onOpenTracker} className="press min-h-11 px-3 rounded-xl bg-ink-800 border border-line text-sm font-semibold text-zinc-200 flex items-center gap-1.5"><Play className="w-4 h-4" /> Live tracker</button>
      </div>
      <div role="tablist" className="px-4 flex gap-1.5 overflow-x-auto no-scrollbar">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`press min-h-10 px-4 rounded-full text-sm font-semibold whitespace-nowrap border ${tab === t.id ? "bg-brand border-brand text-white" : "bg-ink-850 border-line text-zinc-300"}`}>{t.label}</button>
        ))}
      </div>
      <div className="px-4 pt-4 space-y-4">
        {tab === "match" && <MatchView {...ctx} />}
        {tab === "players" && <PlayersView {...ctx} />}
        {tab === "passing" && <PassingView {...ctx} />}
        {tab === "season" && <SeasonView {...ctx} />}
        {tab === "data" && <DataView {...ctx} />}
      </div>
      {explain && <ExplainSheet {...explain} nameOf={nameOf} onClose={() => setExplain(null)} />}
      {playerUid && <PlayerSheet uid={playerUid} data={data} nameOf={nameOf} setExplain={setExplain} onClose={() => setPlayerUid(null)} />}
    </div>
  );
}

// ── Shared bits ────────────────────────────────────────────────────────────
function GamePicker({ data, current, setGameId }) {
  const i = data.finals.indexOf(current);
  const g = current.norm.game;
  const s = current.norm.events;
  const us = s.filter((e) => e.type === "goal").length; const them = s.filter((e) => e.type === "opp_goal").length;
  return (
    <div className={`${CARD} p-2 flex items-center gap-2`}>
      <button aria-label="Older game" disabled={i >= data.finals.length - 1} onClick={() => setGameId(data.finals[i + 1].norm.game.id)} className="press w-11 h-11 rounded-xl flex items-center justify-center text-zinc-300 disabled:opacity-30"><ChevronLeft className="w-5 h-5" /></button>
      <div className="flex-1 min-w-0 text-center">
        <p className="text-white font-semibold truncate">{g.homeAway === "away" ? "at " : "vs "}{g.opponent || "Opponent"}</p>
        <p className="text-zinc-400 text-xs">{g.date} · <span className="font-display text-base text-white tabular-nums">{us}–{them}</span></p>
      </div>
      <button aria-label="Newer game" disabled={i <= 0} onClick={() => setGameId(data.finals[i - 1].norm.game.id)} className="press w-11 h-11 rounded-xl flex items-center justify-center text-zinc-300 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
    </div>
  );
}

// One tappable number. `m` is a metric from teamMetrics (or the same shape).
function Stat({ m, setExplain, game, sub }) {
  if (!m) return null;
  return (
    <button onClick={() => setExplain({ m, game })} className={`${CARD} press p-3 text-left min-h-[76px] flex flex-col justify-between`}>
      <span className="text-[12px] leading-tight text-zinc-400">{m.label}</span>
      <span className={`font-display text-2xl tabular-nums ${m.available ? "text-white" : "text-zinc-500"}`}>{m.available ? fmt(m.value, m.unit) : "—"}</span>
      {(sub || (m.num != null && m.den != null && m.unit === "pct" && m.key !== "possession")) && <span className="text-[11px] text-zinc-500 tabular-nums">{sub || `${m.num} of ${m.den}`}</span>}
    </button>
  );
}

function ExplainSheet({ m, game, nameOf, onClose }) {
  const f = formulaFor(m.formula || m.key) || {};
  const ids = new Set(m.eventIds || []);
  const events = game ? game.events.filter((e) => ids.has(e.id)) : [];
  return (
    <Sheet title={m.label} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="font-display text-3xl text-white">{m.available ? fmt(m.value, m.unit) : "Not available"}</p>
        {f.def && <p className="text-zinc-300">{f.def}</p>}
        {(m.num != null || f.num) && m.key !== "possession" && (
          <div className="rounded-xl bg-ink-800 border border-line p-3 grid grid-cols-2 gap-2">
            <div><p className="text-zinc-500 text-xs">Top ({f.num || "numerator"})</p><p className="text-white tabular-nums">{m.num ?? "—"}</p></div>
            <div><p className="text-zinc-500 text-xs">Bottom ({f.den || "denominator"})</p><p className="text-white tabular-nums">{m.den ?? "—"}</p></div>
          </div>
        )}
        {m.note && <p className="text-amber-300/90 flex gap-2"><Info className="w-4 h-4 mt-0.5 flex-shrink-0" />{m.note}</p>}
        {m.baselineGames != null && <p className="text-zinc-400">Based on {m.baselineGames} game{m.baselineGames === 1 ? "" : "s"}.</p>}
        {events.length > 0 && (
          <div>
            <p className="text-zinc-400 text-xs mb-1">{events.length} tap{events.length === 1 ? "" : "s"} behind this number</p>
            <ul className="rounded-xl bg-ink-800 border border-line divide-y divide-line max-h-72 overflow-y-auto">
              {events.map((e) => (
                <li key={e.id} className="px-3 py-2 flex gap-3">
                  <span className="text-zinc-500 tabular-nums w-12">{clockText(e.ms) || "—"}</span>
                  <span className="text-white flex-1">{EVENT_LABEL[e.type] || e.type}{e.uid ? ` · ${nameOf(e.uid, game.game)}` : ""}{e.toUid ? ` → ${nameOf(e.toUid, game.game)}` : ""}</span>
                  {e.src === "inferred" && <span className="text-[11px] text-zinc-500">inferred</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-zinc-500">Formula version {f.v || 1}</p>
      </div>
    </Sheet>
  );
}

// ── Match ──────────────────────────────────────────────────────────────────
function MatchView({ data, current, nameOf, setExplain, setGameId }) {
  const { norm, lineup } = current;
  const t = useMemo(() => teamMetrics(norm, lineup), [norm, lineup]);
  const prior = useMemo(() => data.finals.filter((p) => String(p.norm.game.date || "") < String(norm.game.date || "") || (p.norm.game.date === norm.game.date && p !== current && data.finals.indexOf(p) > data.finals.indexOf(current))).map((p) => p.norm), [data, current, norm]);
  const d = useMemo(() => matchDiagnosis(norm, lineup, prior), [norm, lineup, prior]);
  const M = t.metrics;
  const S = (k, sub) => <Stat m={M[k]} setExplain={setExplain} game={norm} sub={sub} />;
  const cov = norm.meta.coverage;
  return (
    <>
      <GamePicker data={data} current={current} setGameId={setGameId} />
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="px-2 py-1 rounded-full bg-ink-800 border border-line text-zinc-300">Shot spots: {coverageText(cov.spots.mapped, cov.spots.total)}</span>
        <span className="px-2 py-1 rounded-full bg-ink-800 border border-line text-zinc-300">Clock: {norm.meta.endKnown ? "ran" : "never ran"}</span>
        {norm.meta.reviewed && <span className="px-2 py-1 rounded-full bg-ink-800 border border-line text-zinc-300">Coach-reviewed</span>}
        {!norm.meta.extendedTracking && <span className="px-2 py-1 rounded-full bg-ink-800 border border-line text-zinc-400">Before detailed tracking</span>}
      </div>

      <Section title="Shots">
        <div className="grid grid-cols-3 gap-2">{S("shots")}{S("shotsOnTarget")}{S("oppShots")}</div>
        <div className="grid grid-cols-4 gap-2 mt-2">{S("shotsGoal")}{S("shotsSaved")}{S("shotsOff")}{S("shotsBlocked")}</div>
      </Section>
      <Section title="On the ball">
        <div className="grid grid-cols-3 gap-2">{S("possession")}{S("recoveries")}{S("losses")}</div>
        <div className="grid grid-cols-3 gap-2 mt-2">{S("possessions")}{S("chainShotRate")}{S("retention")}</div>
      </Section>

      <Section title="What stood out" sub={d.baselineNote || `Compared with the previous ${d.baselineGames} finished games (this game left out)`}>
        {d.observations.length === 0 && <p className="text-zinc-400 text-sm">{d.baselineNote ? "Comparisons start after 3 finished games." : "Nothing moved far enough from the team's usual numbers to call out."}</p>}
        {d.observations.map((o, i) => (
          <button key={i} onClick={() => setExplain({ m: { key: o.evidence.metric, label: o.text, value: o.evidence.value, unit: o.evidence.den != null ? "pct" : "count", available: true, num: o.evidence.num, den: o.evidence.den, eventIds: o.evidence.eventIds, note: `Usual: ${fmt(o.evidence.baseline, o.evidence.den != null ? "pct" : "count")} over ${o.evidence.baselineGames} games. Threshold for calling it out: ${o.evidence.threshold}.`, formula: o.evidence.metric }, game: norm })}
            className={`${CARD} press w-full text-left p-3 flex gap-3`}>
            <span className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${o.kind === "strength" ? "bg-emerald-400" : "bg-amber-400"}`} />
            <span className="text-sm text-zinc-100">{o.text}</span>
          </button>
        ))}
      </Section>

      {d.filmQuestions.length > 0 && (
        <Section title="Worth reviewing on film" sub={d.clockNote || "Match clock times, from the tracker"}>
          <ul className={`${CARD} divide-y divide-line`}>
            {d.filmQuestions.map((q, i) => (
              <li key={i} className="p-3 flex gap-3 text-sm"><span className="text-brand-text font-semibold tabular-nums w-12 flex-shrink-0">{q.clock || "—"}</span><span className="text-zinc-200">{q.text}</span></li>
            ))}
          </ul>
        </Section>
      )}
      <RatingsSection norm={norm} lineup={lineup} prior={prior} groupOf={data.groupOf} nameOf={(u) => nameOf(u, norm.game)} setExplain={setExplain} />
      <PlayerTable norms={[current]} data={data} nameOf={(u) => nameOf(u, norm.game)} title="Players this game" setPlayerUid={null} single />
    </>
  );
}

// Current rating next to the pilot position rating. The pilot is
// experimental: it is shown to coaches only, never replaces the current
// rating, and its bands are not shown until they are calibrated.
function RatingsSection({ norm, lineup, prior, groupOf, nameOf, setExplain }) {
  const [open, setOpen] = useState(null);
  const ratings = useMemo(() => pilotRatings(norm, lineup, { groupOf, priorNorms: prior }), [norm, lineup, groupOf, prior]);
  const rows = Object.values(ratings).filter((r) => r.minutes > 0).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  if (!rows.length) return null;
  return (
    <Section title="Ratings: current and pilot" sub="Pilot = experimental position rating (coach-only, not yet validated). The current rating is unchanged.">
      <ul className={`${CARD} divide-y divide-line`}>
        {rows.map((r) => {
          const isOpen = open === r.uid;
          return (
            <li key={r.uid}>
              <button onClick={() => setOpen(isOpen ? null : r.uid)} className="press w-full p-3 flex items-center gap-3 text-left">
                <span className="flex-1 min-w-0"><span className="block text-white truncate">{nameOf(r.uid)}</span><span className="text-[11px] text-zinc-500">{r.roles.map((x) => ROLE_LABEL[x.role] || x.role).join(" / ") || "No position"} · {Math.round(r.minutes)}′ · {r.confidence.level} confidence</span></span>
                <span className="text-right w-14"><span className="block text-[10px] text-zinc-500">Current</span><span className="font-display text-lg text-zinc-200 tabular-nums">{r.legacy?.rating != null ? r.legacy.rating.toFixed(1) : "—"}</span></span>
                <span className="text-right w-14"><span className="block text-[10px] text-zinc-500">Pilot</span><span className="font-display text-lg text-white tabular-nums">{r.display != null ? r.display.toFixed(1) : "—"}</span></span>
              </button>
              {isOpen && (
                <div className="px-3 pb-3 space-y-2 text-sm">
                  {r.reason && <p className="text-amber-300/90">{r.reason}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(r.categories).map(([k, c]) => (
                      <button key={k} onClick={() => setExplain({ m: { key: k, label: `${nameOf(r.uid)} · ${CATEGORY_LABEL[k] || c.label}`, value: c.score, unit: "rate", available: c.supported, eventIds: c.eventIds || [], note: [c.reason, ...(c.notes || []), r.effectiveWeights?.[k] != null ? `Weight in this rating: ${Math.round(r.effectiveWeights[k] * 100)}%` : null].filter(Boolean).join(" · "), formula: "pilotRating" }, game: norm })}
                        className="press rounded-xl bg-ink-800 border border-line p-2 text-left">
                        <span className="block text-[11px] text-zinc-400">{CATEGORY_LABEL[k] || c.label}</span>
                        <span className={`font-display text-lg tabular-nums ${c.supported ? "text-white" : "text-zinc-500"}`}>{c.supported && c.score != null ? c.score.toFixed(1) : "—"}</span>
                      </button>
                    ))}
                  </div>
                  {r.warnings.length > 0 && <ul className="text-[12px] text-zinc-400 list-disc pl-5">{r.warnings.map((w) => <li key={w.code}>{w.text || w.code}</li>)}</ul>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Section({ title, sub, children }) {
  return (
    <section className="space-y-2">
      <div><h2 className="text-white font-semibold">{title}</h2>{sub && <p className="text-[12px] text-zinc-500">{sub}</p>}</div>
      {children}
    </section>
  );
}

// ── Players ────────────────────────────────────────────────────────────────
const PLAYER_COLS = [
  ["passes", "Pass"], ["received", "Rec"], ["recoveries", "Won"], ["losses", "Lost"], ["keyPasses", "KP"], ["shots", "Sh"], ["goals", "G"],
];
function PlayerTable({ norms, nameOf, title, setPlayerUid, single = false }) {
  const pm = useMemo(() => playerMetrics(norms.map((p) => p.norm), norms.map((p) => p.lineup)), [norms]);
  const rows = Object.values(pm.players).filter((p) => p.minutesMs > 0 || PLAYER_COLS.some(([k]) => p.stats[k]?.total)).sort((a, b) => b.minutesMs - a.minutesMs);
  return (
    <Section title={title} sub={single ? "Totals for this game. Passes are inferred from taps." : "Season totals, finished games only. Tap a player for history and per-80 rates."}>
      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-zinc-500 text-[11px] text-left"><th className="p-2 pl-3 font-medium">Player</th><th className="p-2 font-medium text-right">Min</th>{PLAYER_COLS.map(([, l]) => <th key={l} className="p-2 font-medium text-right">{l}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((p) => (
              <tr key={p.uid} onClick={setPlayerUid ? () => setPlayerUid(p.uid) : undefined} className={setPlayerUid ? "cursor-pointer hover:bg-ink-800" : ""}>
                <td className="p-2 pl-3 text-white whitespace-nowrap max-w-[9rem] truncate">{nameOf(p.uid)}</td>
                <td className="p-2 text-right text-zinc-300">{Math.round(p.minutesMs / 60000)}</td>
                {PLAYER_COLS.map(([k]) => <td key={k} className="p-2 text-right text-zinc-200">{p.stats[k]?.total ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function PlayersView({ data, nameOf, setPlayerUid }) {
  const pm = useMemo(() => playerMetrics(data.finals.map((p) => p.norm), data.finals.map((p) => p.lineup)), [data]);
  const lead = (key, label) => {
    const list = pm.leaders(key, { limit: 3 });
    return (
      <div className={`${CARD} p-3`} key={key}>
        <p className="text-zinc-400 text-xs mb-1">{label} per 80</p>
        {list.length === 0 ? <p className="text-zinc-500 text-sm">No one with {pm.minMinutes}+ minutes yet</p> : list.map((l) => (
          <button key={l.uid} onClick={() => setPlayerUid(l.uid)} className="press w-full flex justify-between py-1 text-sm"><span className="text-white truncate">{nameOf(l.uid)}</span><span className="text-zinc-300 tabular-nums">{fmt(l.per80, "rate")}</span></button>
        ))}
      </div>
    );
  };
  return (
    <>
      <p className="text-[12px] text-zinc-500">Leaders only include players with at least {pm.minMinutes} minutes, so a single cameo can't top a list.</p>
      <div className="grid grid-cols-2 gap-2">
        {lead("recoveries", "Recoveries")}{lead("keyPasses", "Key passes")}{lead("shots", "Shots")}{lead("received", "Passes received")}
      </div>
      <PlayerTable norms={data.finals} nameOf={(u) => nameOf(u)} title="Every player" setPlayerUid={setPlayerUid} />
    </>
  );
}

function PlayerSheet({ uid, data, nameOf, onClose }) {
  const pm = useMemo(() => playerMetrics(data.finals.map((p) => p.norm), data.finals.map((p) => p.lineup)), [data]);
  const p = pm.players[uid];
  const cmp = pm.compareWindows(uid, 3);
  const keys = ["goals", "shots", "keyPasses", "passes", "received", "recoveries", "losses"];
  if (!p) return null;
  return (
    <Sheet title={nameOf(uid)} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-zinc-400">{sampleLabelMs(p.minutesMs, p.games).text}</p>
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full tabular-nums">
            <thead><tr className="text-zinc-500 text-[11px] text-left"><th className="p-2 pl-3 font-medium">Stat</th><th className="p-2 font-medium text-right">Total</th><th className="p-2 font-medium text-right">Per 80</th><th className="p-2 font-medium text-right">Last 3</th><th className="p-2 font-medium text-right">Prev 3</th></tr></thead>
            <tbody className="divide-y divide-line">
              {keys.map((k) => (
                <tr key={k}><td className="p-2 pl-3 text-zinc-200">{p.stats[k]?.label}</td><td className="p-2 text-right text-white">{p.stats[k]?.total ?? "—"}</td><td className="p-2 text-right text-zinc-300">{fmt(p.stats[k]?.per80, "rate")}</td><td className="p-2 text-right text-zinc-300">{fmt(cmp.recent.stats[k]?.per80, "rate")}</td><td className="p-2 text-right text-zinc-300">{fmt(cmp.previous.stats[k]?.per80, "rate")}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-zinc-500">Last 3: {cmp.recent.appearances} app., {mins(cmp.recent.minutesMs)} · Previous 3: {cmp.previous.appearances} app., {mins(cmp.previous.minutesMs)}. Per-80 columns are per 80 minutes played.{cmp.notes.length ? ` ${cmp.notes.join(". ")}.` : ""}</p>
        <div>
          <p className="text-white font-semibold mb-1">Game by game</p>
          <ul className={`${CARD} divide-y divide-line`}>
            {p.history.map((h) => (
              <li key={h.gameId} className="p-3 flex justify-between gap-2"><span className="text-zinc-200 truncate">{h.date} · {h.opponent}</span><span className="text-zinc-400 tabular-nums whitespace-nowrap">{mins(h.minutesMs)} · {h.counts.passes} pass · {h.counts.shots} sh</span></li>
            ))}
          </ul>
        </div>
      </div>
    </Sheet>
  );
}

// ── Passing ────────────────────────────────────────────────────────────────
function PassingView({ data, current, nameOf, setGameId }) {
  const [scope, setScope] = useState("game");
  const net = useMemo(() => {
    const set = scope === "game" ? [current] : data.finals;
    return passingNetwork(set.map((p) => p.norm), set.map((p) => p.lineup));
  }, [scope, current, data]);
  const top = net.edges.slice().sort((a, b) => b.count - a.count).slice(0, 40);
  const g = scope === "game" ? current.norm.game : null;
  return (
    <>
      <div className="flex gap-1.5">
        {[["game", "This game"], ["season", "Season"]].map(([k, l]) => <button key={k} onClick={() => setScope(k)} className={`press min-h-10 px-4 rounded-full text-sm font-semibold border ${scope === k ? "bg-ink-700 border-line-strong text-white" : "bg-ink-850 border-line text-zinc-400"}`}>{l}</button>)}
      </div>
      {scope === "game" && <GamePicker data={data} current={current} setGameId={setGameId} />}
      <p className="text-[12px] text-zinc-500">{net.caveat} {net.totals.passes} passes · {Math.round((net.totals.inferredShare || 0) * 100)}% inferred from taps.{net.issues.unknownRecipient.length ? ` ${net.issues.unknownRecipient.length} with no receiver left out.` : ""}</p>
      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-zinc-500 text-[11px] text-left"><th className="p-2 pl-3 font-medium">From</th><th className="p-2 font-medium">To</th><th className="p-2 font-medium text-right">Passes</th><th className="p-2 font-medium text-right">Together</th><th className="p-2 font-medium text-right">→ shot</th></tr></thead>
          <tbody className="divide-y divide-line">
            {top.map((e) => (
              <tr key={`${e.from}>${e.to}`}>
                <td className="p-2 pl-3 text-white whitespace-nowrap max-w-[7rem] truncate">{nameOf(e.from, g)}</td>
                <td className="p-2 text-zinc-200 whitespace-nowrap max-w-[7rem] truncate">{nameOf(e.to, g)}</td>
                <td className="p-2 text-right text-white">{e.count}{e.inferredCount === e.count ? <span className="text-zinc-500">*</span> : null}</td>
                <td className="p-2 text-right text-zinc-400">{e.sharedMs ? mins(e.sharedMs) : "—"}</td>
                <td className="p-2 text-right text-zinc-300">{e.shotChainCount || 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!top.length && <p className="p-4 text-zinc-400 text-sm">No passes recorded.</p>}
      </div>
      <p className="text-[11px] text-zinc-500">* every pass on this link was inferred from consecutive taps. "Together" = minutes both were on the field. "→ shot" = possessions with this pass that ended in a shot.</p>
    </>
  );
}

// ── Season ─────────────────────────────────────────────────────────────────
const SEASON_ROWS = [
  ["shotDiffPerGame", "Shot difference per game", "rate"], ["onTargetPct", "Shots on target", "pct"], ["blockedShare", "Shots blocked", "pct"],
  ["shotsPerPossession", "Shots per possession", "rate"], ["keyPassesPerGame", "Key passes per game", "rate"], ["bigChancesPerGame", "Big chances per game", "rate"],
  ["turnoverRate", "Losses per possession", "rate"], ["possessionPct", "Possession", "pct"],
];
function SeasonView({ data }) {
  const s = useMemo(() => seasonAnalysis(data.finals.map((p) => p.norm), data.finals.map((p) => p.lineup), { window: 5 }), [data]);
  const rec = (w) => `${w.record.w ?? w.record.W ?? 0}-${w.record.d ?? w.record.D ?? 0}-${w.record.l ?? w.record.L ?? 0}`;
  return (
    <>
      <p className="text-[12px] text-zinc-500">Latest {s.recent.games} finished games against the {s.previous.games} before them. The small number under each value is how many games it rests on.{s.notes.length ? ` ${s.notes.join(". ")}.` : ""}</p>
      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-zinc-500 text-[11px] text-left"><th className="p-2 pl-3 font-medium"></th><th className="p-2 font-medium text-right">Latest</th><th className="p-2 font-medium text-right">Previous</th></tr></thead>
          <tbody className="divide-y divide-line">
            <tr><td className="p-2 pl-3 text-zinc-200">Record (W-D-L)</td><td className="p-2 text-right text-white">{rec(s.recent)}</td><td className="p-2 text-right text-zinc-300">{s.previous.games ? rec(s.previous) : "—"}</td></tr>
            <tr><td className="p-2 pl-3 text-zinc-200">Goals for–against</td><td className="p-2 text-right text-white">{s.recent.record.goalsFor}–{s.recent.record.goalsAgainst}</td><td className="p-2 text-right text-zinc-300">{s.previous.games ? `${s.previous.record.goalsFor}–${s.previous.record.goalsAgainst}` : "—"}</td></tr>
            {SEASON_ROWS.map(([k, l, unit]) => {
              const c = s.compare[k];
              return (
                <tr key={k}><td className="p-2 pl-3 text-zinc-200">{l}</td>
                  <td className="p-2 text-right text-white">{fmt(c?.recent, unit)}<span className="block text-[10px] text-zinc-500">{c?.recentGames ?? 0} g</span></td>
                  <td className="p-2 text-right text-zinc-300">{fmt(c?.previous, unit)}<span className="block text-[10px] text-zinc-500">{c?.previousGames ?? 0} g</span></td></tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Data quality ───────────────────────────────────────────────────────────
function DataView({ data, nameOf, activeTeamId, onOpenTracker }) {
  const [busy, setBusy] = useState(false);
  const games = data.prepared;
  const checks = useMemo(() => games.map((p) => ({ p, v: validateGame(p.norm, p.lineup) })), [games]);
  const [open, setOpen] = useState(null);

  const exportSeason = async () => {
    setBusy(true);
    try {
      const playerById = {};
      for (const p of games) for (const [uid, r] of Object.entries(p.norm.game.roster || {})) playerById[uid] = { name: r?.name || nameOf(uid) };
      const file = seasonExportFile({ team: { id: activeTeamId }, games: games.map((p) => p.norm.game), eventsByGame: data.byGame, reviews: data.reviews, playerById, exportedAt: new Date().toISOString() });
      await shareOrDownload(file.filename, file.json, file.type);
    } catch (err) { toast("Export failed — " + (err?.message || "")); } finally { setBusy(false); }
  };
  const setExcluded = async (p, eventId, reason) => {
    const g = p.norm.game; const r = p.review || {};
    const excluded = { ...(r.excluded || {}) };
    if (reason) excluded[eventId] = reason; else delete excluded[eventId];
    try {
      await setDoc(doc(db, "gameReviews", g.id), { gameId: g.id, teamId: g.teamId, excluded, corrections: r.corrections || {}, added: r.added || [], updatedAt: serverTimestamp() }, { merge: true });
      toast(reason ? "Left out of the stats. The original tap is kept." : "Put back into the stats.");
    } catch (err) { toast("Couldn't save — " + (err?.message || "")); }
  };

  return (
    <>
      <button className={`${BTN_SECONDARY} w-full`} disabled={busy} onClick={exportSeason}><Download className="w-4 h-4" /> {busy ? "Preparing…" : "Export entire season"}</button>
      <p className="text-[12px] text-zinc-500">Checks flag problems; they never delete anything. Leaving a tap out only affects Intelligence and exports, and can be undone. To fix a game itself, open it in the <button onClick={onOpenTracker} className="underline text-zinc-300">live tracker</button>.</p>
      <ul className="space-y-2">
        {checks.map(({ p, v }) => {
          const g = p.norm.game; const isOpen = open === g.id;
          const excludedIds = Object.keys(p.review?.excluded || {});
          return (
            <li key={g.id} className={CARD}>
              <button onClick={() => setOpen(isOpen ? null : g.id)} className="press w-full p-3 flex items-center gap-3 text-left">
                <span className="flex-1 min-w-0"><span className="block text-white truncate">{g.date} · {g.opponent || "Opponent"}</span><span className="text-[12px] text-zinc-500">{p.norm.meta.final ? "Finished" : "Not finished"} · {p.norm.events.length} taps{excludedIds.length ? ` · ${excludedIds.length} left out` : ""}</span></span>
                {v.counts.error > 0 && <span className="text-[12px] px-2 py-1 rounded-full bg-red-500/15 text-red-300">{v.counts.error} error{v.counts.error === 1 ? "" : "s"}</span>}
                {v.counts.warning > 0 && <span className="text-[12px] px-2 py-1 rounded-full bg-amber-500/15 text-amber-300">{v.counts.warning}</span>}
                {v.counts.error + v.counts.warning === 0 && <span className="text-[12px] text-emerald-300">OK</span>}
              </button>
              {isOpen && (
                <ul className="border-t border-line divide-y divide-line">
                  {v.issues.length === 0 && <li className="p-3 text-sm text-zinc-400">No problems found.</li>}
                  {v.issues.map((iss, i) => (
                    <li key={i} className="p-3 text-sm flex gap-2">
                      <AlertTriangle className={`w-4 h-4 mt-0.5 flex-shrink-0 ${iss.severity === "error" ? "text-red-400" : iss.severity === "warning" ? "text-amber-400" : "text-zinc-500"}`} />
                      <span className="flex-1"><span className="text-zinc-100">{iss.message}</span><span className="block text-[11px] text-zinc-500">{VALIDATION_CODES[iss.code]?.title || iss.code}{iss.ms != null ? ` · ${clockText(iss.ms)}` : ""}</span>
                        {iss.eventIds?.length === 1 && !p.review?.excluded?.[iss.eventIds[0]] && <button onClick={() => setExcluded(p, iss.eventIds[0], iss.code)} className="mt-1 text-[12px] underline text-zinc-300">Leave this tap out</button>}
                      </span>
                    </li>
                  ))}
                  {excludedIds.map((id) => (
                    <li key={id} className="p-3 text-sm flex items-center gap-2"><span className="flex-1 text-zinc-400">Tap left out ({p.review.excluded[id]})</span><button onClick={() => setExcluded(p, id, null)} className="press min-h-9 px-3 rounded-lg bg-ink-800 border border-line text-zinc-200 flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" /> Put back</button></li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
