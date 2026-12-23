// Player Hub (v2.2): the athlete side's Home extras, Performance tab, player
// profile (the jersey button) and Team room resources. Every number comes
// from data the app already stores; nothing here is sample data.
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronRight, Crosshair, Dumbbell, Flag, PlayCircle, Settings, Shield, Target, Users, X } from "lucide-react";
import { LatestGameCard } from "../components/GameStats";
import { PitchCard } from "../components/PitchCard";
import { useMyGames } from "../hooks/useMyGames";
import { usePlan } from "./AthletePlan";
import { athleteKey } from "../lib/athleteDay";
import { durationMin, keptGoal, liftsThisWeek, myAppearances, nextEvent, POSITION_NAMES, STAT_GROUPS, trend, windowTotals } from "../lib/playerHub";
import { getTeam } from "../data/teams";
import { formatHourTime } from "./shared";
import { useMyDevItems } from "../data/useCoachDev";
import { DevItemList } from "./CoachHubViews";

const card = "rounded-[19px] border border-white/[0.08] p-[15px]";
const cardBg = { background: "linear-gradient(180deg, #202025 0%, #141417 100%)" };
const eyebrowCls = "text-[12px] font-bold tracking-[0.14em] uppercase text-brand-text";

export const PageTitle = ({ eyebrow, title }) => (
  <div>
    {eyebrow && <p className={eyebrowCls}>{eyebrow}</p>}
    <h2 className="font-display text-[40px] leading-none text-white mt-1.5">{title}</h2>
  </div>
);

export const SectionTitle = ({ children }) => <h3 className="font-display text-[23px] text-white">{children}</h3>;

const Row = ({ icon: Icon, title, sub, onClick }) => (
  <button onClick={onClick} className={`press w-full ${card} flex items-center gap-3 text-left min-h-[64px]`} style={cardBg}>
    <Icon className="w-[22px] h-[22px] text-brand-text flex-shrink-0" aria-hidden="true" />
    <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white truncate">{title}</span>{sub && <span className="block text-[13px] text-zinc-400 truncate mt-0.5">{sub}</span>}</span>
    <ChevronRight className="w-5 h-5 text-zinc-300 flex-shrink-0" aria-hidden="true" />
  </button>
);

// Tile with a big number, unit and short bars (last five games).
const Tile = ({ label, icon: Icon, value, unit, sub, bars = null, onClick }) => {
  const Tag = onClick ? "button" : "div";
  const max = bars ? Math.max(1, ...bars.map((b) => b.value)) : 1;
  return (
    <Tag onClick={onClick} className={`${onClick ? "press" : ""} ${card} text-left flex flex-col gap-2 min-h-[128px]`} style={cardBg}>
      <span className="flex items-center justify-between text-[12px] font-bold tracking-[0.12em] uppercase text-zinc-300">{label}{Icon && <Icon className="w-[18px] h-[18px] text-brand-text" aria-hidden="true" />}</span>
      <span className="font-display text-[40px] leading-none text-white">{value ?? "—"}{unit && <span className="font-sans not-italic font-medium normal-case text-[14px] text-zinc-300 ml-1.5">{unit}</span>}</span>
      {bars && bars.length > 0 && (
        <span className="mt-auto h-8 flex items-end gap-1.5" aria-hidden="true">
          {bars.map((b, i) => <span key={b.gameId} className={`flex-1 rounded-[4px] ${i === bars.length - 1 ? "bg-[#FF515C]" : "bg-zinc-600"}`} style={{ height: `${Math.max(12, (100 * b.value) / max)}%` }} />)}
        </span>
      )}
      {sub && <span className="text-[13px] text-zinc-300 mt-auto">{sub}</span>}
    </Tag>
  );
};

// The player's pinned focus notes and goal from Athlete OS (their own words,
// stored on this device). Coach-written development plans aren't stored in
// the app yet, so the focus is the player's own.
function useMyFocus(uid) {
  const [plan] = usePlan(athleteKey(uid || "") + ":plan");
  const pinned = (plan?.notes || []).filter((n) => n.pin && n.title);
  return { pinned, goal: plan?.name ? { name: plan.name, date: plan.date || "" } : null, weekly: Number(plan?.weekly) || 0 };
}

export function MyFocusCard({ uid, onOpen }) {
  const { pinned } = useMyFocus(uid);
  if (!pinned.length) return null;
  return (
    <button onClick={onOpen} className={`press w-full ${card} text-left`} style={cardBg}>
      <span className="flex items-center justify-between"><span className={eyebrowCls}>My focus</span><Crosshair className="w-5 h-5 text-white" aria-hidden="true" /></span>
      <span className="block font-display text-[23px] text-white mt-2 break-words">{pinned[0].title}</span>
      {pinned[0].body && <span className="block text-[14px] text-zinc-300 mt-1 break-words">{pinned[0].body}</span>}
      <span className="block text-[12px] text-zinc-500 mt-2">Your pinned cue · Train → Athlete OS</span>
    </button>
  );
}

// Home's "Up next": next event that hasn't ended (cancelled ones never).
export function UpNextCard({ events = [], todayKey, nowHM, onOpen }) {
  const ev = nextEvent(events, todayKey, nowHM);
  if (!ev) {
    return <PitchCard eyebrow="Up next" title="Nothing scheduled" sub="No upcoming practices or games yet." action="Open schedule" onAction={onOpen} />;
  }
  const day = ev.date === todayKey ? "" : new Date(`${ev.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const when = [day, ev.start ? formatHourTime(ev.start) : ""].filter(Boolean).join(" · ");
  const mins = durationMin(ev.start, ev.end);
  const sub = [ev.location, mins ? `${mins} min` : "", ev.type && !String(ev.title || "").toLowerCase().includes(ev.type.toLowerCase()) ? ev.type : ""].filter(Boolean).join(" · ");
  return <PitchCard eyebrow={`Up next${when ? ` / ${when}` : ""}`} title={ev.title || ev.type || "Session"} sub={sub} action={`${ev.type === "Game" ? "Game" : ev.type === "Practice" ? "Practice" : "Event"} details`} onAction={onOpen} />;
}

// My week on Home: lifts logged this week (against the player's own weekly
// goal when set) and the last match's minutes.
export function MyWeek({ user, activeTeamId, lifts = [], todayKey, onOpenTrain, onOpenPerformance }) {
  const { games, events, loading } = useMyGames(user, activeTeamId);
  const apps = useMemo(() => myAppearances(games, events, user?.uid), [games, events, user?.uid]);
  const { weekly } = useMyFocus(user?.uid);
  const count = lifts.loading ? null : liftsThisWeek(lifts, todayKey);
  const last = apps[0];
  return (
    <section className="space-y-2.5">
      <SectionTitle>My week</SectionTitle>
      <div className="grid grid-cols-2 gap-2.5">
        <button onClick={onOpenTrain} className={`press ${card} text-left flex flex-col gap-2 min-h-[128px]`} style={cardBg}>
          <span className="flex items-center justify-between text-[12px] font-bold tracking-[0.12em] uppercase text-zinc-300">Training<Dumbbell className="w-[18px] h-[18px] text-brand-text" aria-hidden="true" /></span>
          <span className="font-display text-[40px] leading-none text-white">{count ?? "—"}{weekly ? ` / ${weekly}` : ""}<span className="font-sans not-italic font-medium normal-case text-[14px] text-zinc-300 ml-1.5">lifts</span></span>
          {weekly > 0 && count != null && <span className="rounded h-2 bg-white/15" aria-hidden="true"><span className="block h-full rounded bg-[#FF515C]" style={{ width: `${Math.min(100, (100 * count) / weekly)}%` }} /></span>}
          <span className="text-[13px] text-zinc-300 mt-auto">This week{weekly ? "" : " · set a goal in Athlete OS"}</span>
        </button>
        <button onClick={onOpenPerformance} className={`press ${card} text-left flex flex-col gap-2 min-h-[128px]`} style={cardBg}>
          <span className="flex items-center justify-between text-[12px] font-bold tracking-[0.12em] uppercase text-zinc-300">Last match<Flag className="w-[18px] h-[18px] text-brand-text" aria-hidden="true" /></span>
          <span className="font-display text-[40px] leading-none text-white">{loading ? "—" : last ? last.line.minutes : "—"}<span className="font-sans not-italic font-medium normal-case text-[14px] text-zinc-300 ml-1.5">minutes</span></span>
          <span className="text-[13px] text-zinc-300 mt-auto">{loading ? "Loading…" : last ? `vs ${last.game.opponent || "Opponent"} · report →` : "No matches yet"}</span>
        </button>
      </div>
    </section>
  );
}

// ─── Performance tab ───────────────────────────────────────────────────────
export function PlayerPerformancePage({ user, activeTeamId, allUsers, positionsByUid, isStatKeeper, statKeepers, lineups, onOpenProfile, onOpenFilm, onOpenFocus }) {
  const { games, events, loading } = useMyGames(user, activeTeamId);
  const apps = useMemo(() => myAppearances(games, events, user?.uid), [games, events, user?.uid]);
  const last5 = windowTotals(apps, 0, 5);
  const season = windowTotals(apps, 0, apps.length);
  const { pinned, goal } = useMyFocus(user?.uid);
  return (
    <div className="px-[18px] pt-5 pb-6 space-y-[10px]">
      <PageTitle eyebrow="Player development" title="Performance" />
      <div className="pt-2"><LatestGameCard mode="hero" user={user} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} isStatKeeper={isStatKeeper} statKeepers={statKeepers} lineups={lineups} /></div>
      <Row icon={Users} title="Player profile" sub="Last five vs previous five, every stat" onClick={onOpenProfile} />

      <div className="pt-4"><SectionTitle>Last five matches</SectionTitle></div>
      {loading ? <p className="text-[14px] text-zinc-400">Loading…</p> : apps.length === 0 ? (
        <p className="text-[14px] text-zinc-400">Your stats show up here once you've played in a finished game.</p>
      ) : (
        <>
          <p className="text-[13px] text-zinc-400">{last5.games} {last5.games === 1 ? "game" : "games"} · {last5.minutes} minutes</p>
          <div className="grid grid-cols-2 gap-[10px]">
            <Tile label="Key passes" icon={Target} value={last5.key_pass} bars={trend(apps, "key_pass")} />
            <Tile label="Recoveries" icon={Shield} value={last5.won} bars={trend(apps, "won")} />
          </div>
          <div className="pt-4"><SectionTitle>Season</SectionTitle></div>
          <div className={`${card} grid grid-cols-4 gap-2 text-center`} style={cardBg}>
            {[["Games", season.games], ["Minutes", season.minutes], ["Goals", season.goal], ["Assists", season.assist]].map(([l, v]) => (
              <div key={l}><div className="font-display text-[28px] text-white leading-none">{v}</div><div className="text-[12px] text-zinc-400 mt-1">{l}</div></div>
            ))}
          </div>
        </>
      )}

      <div className="pt-4"><SectionTitle>Individual plan</SectionTitle></div>
      {pinned.length > 0 || goal ? (
        <button onClick={onOpenFocus} className={`press w-full ${card} text-left`} style={cardBg}>
          <span className="flex items-center justify-between"><span className={eyebrowCls}>My focus</span><Crosshair className="w-5 h-5 text-white" aria-hidden="true" /></span>
          {pinned[0] && <span className="block font-display text-[23px] text-white mt-2 break-words">{pinned[0].title}</span>}
          {goal && <span className="block text-[14px] text-zinc-300 mt-1 break-words">Goal: {goal.name}{goal.date ? ` · by ${goal.date}` : ""}</span>}
          <span className="block text-[12px] text-zinc-500 mt-2">Set by you in Train → Athlete OS</span>
        </button>
      ) : (
        <button onClick={onOpenFocus} className={`press w-full ${card} text-left`} style={cardBg}>
          <span className="block text-[15px] font-semibold text-white">No focus set yet</span>
          <span className="block text-[13px] text-zinc-400 mt-1">Pin a focus cue or set a goal in Train → Athlete OS.</span>
        </button>
      )}
      <Row icon={PlayCircle} title="Film room" sub="Game film and clips from your coaches" onClick={onOpenFilm} />
    </div>
  );
}

// ─── Player profile (jersey button) ────────────────────────────────────────
export function PlayerProfileSheet({ user, activeTeamId, positionsByUid = {}, jersey = "", onClose, onOpenSettings }) {
  const { games, events, loading } = useMyGames(user, activeTeamId);
  const apps = useMemo(() => myAppearances(games, events, user?.uid), [games, events, user?.uid]);
  const [win, setWin] = useState(0); // 0 = last five, 5 = previous five
  const t = windowTotals(apps, win, 5);
  const keeper = keptGoal(apps.slice(win, win + 5)) || positionsByUid[user.uid] === "GK";
  const { pinned, goal } = useMyFocus(user?.uid);
  const pos = positionsByUid[user.uid] || "";
  const coachPlanRaw = useMyDevItems(user?.uid, activeTeamId);
  const coachPlan = Array.isArray(coachPlanRaw) ? coachPlanRaw : [];
  const team = getTeam(activeTeamId);
  const closeRef = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Player profile" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border border-white/[0.08] bg-ink-850 p-5 space-y-4"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[33px] text-white">Player profile</h2>
          <button ref={closeRef} onClick={onClose} aria-label="Close" className="press w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-white"><X className="w-6 h-6" /></button>
        </div>
        <PitchCard eyebrow={[team.shortName || team.name, jersey ? `#${jersey}` : "", pos].filter(Boolean).join(" • ")} title={(user.name || "Player").split(" ")[0]} sub={[POSITION_NAMES[pos], user.name].filter(Boolean).join(" · ")} />
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Window">
          {[[0, "Last 5"], [5, "Previous 5"]].map(([v, l]) => (
            <button key={v} onClick={() => setWin(v)} aria-pressed={win === v} className={`press min-h-[48px] rounded-xl text-[15px] font-semibold ${win === v ? "bg-brand text-white" : "bg-ink-700 text-zinc-200"}`}>{l}</button>
          ))}
        </div>
        {loading ? <p className="text-[14px] text-zinc-400">Loading…</p> : t.games === 0 ? (
          <p className="text-[14px] text-zinc-400">{win === 0 ? "No finished games with you in them yet." : "No earlier games to compare yet."}</p>
        ) : (
          <>
            <p className="text-[14px] text-zinc-300"><span className="font-semibold text-white">{t.games} {t.games === 1 ? "game" : "games"}</span> · {t.minutes} minutes{t.games < 5 ? " · fewer than five so far" : ""}</p>
            {keeper && (
              <div className="rounded-xl bg-ink-800 border border-line p-3">
                <p className={eyebrowCls}>Goalkeeping</p>
                <p className="text-[15px] text-white mt-1"><span className="font-semibold tabular-nums">{t.save}</span> saves</p>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {STAT_GROUPS.map((g) => (
                <div key={g.id} className="min-w-0">
                  <dt className="text-[13px] font-bold text-zinc-300">{g.label}</dt>
                  {g.stats.map(([k, label]) => (
                    <dd key={k} className="flex justify-between gap-2 text-[14px] text-zinc-200"><span className="truncate">{label}</span><span className="font-semibold text-white tabular-nums">{t[k]}</span></dd>
                  ))}
                </div>
              ))}
            </dl>
            <p className="text-[12px] text-zinc-500">Counts from the stat keeper's taps. No 0–100 ratings until the coaches approve how they're scored.</p>
          </>
        )}
        <div className="space-y-2">
          <h3 className="font-display text-[23px] text-white">Development goal</h3>
          {pinned[0] || goal ? (
            <>
              {pinned[0] && <p className="text-[15px] font-semibold text-white break-words">{pinned[0].title}</p>}
              {goal && <p className="text-[14px] text-zinc-300 break-words">{goal.name}{goal.date ? ` · by ${goal.date}` : ""}</p>}
              <p className="text-[12px] text-zinc-500">Set by you in Train → Athlete OS.</p>
            </>
          ) : <p className="text-[14px] text-zinc-400">Pin a focus cue or set a goal in Train → Athlete OS.</p>}
        </div>
        {coachPlan.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-display text-[23px] text-white">From your coaches</h3>
            <DevItemList items={coachPlan} />
          </div>
        )}
        <button onClick={onOpenSettings} className="press w-full min-h-[48px] rounded-xl bg-[#F7F7FA] text-ink-950 px-4 flex items-center justify-between text-[15px] font-semibold">
          Settings &amp; sign out<Settings className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

// ─── Team room: resources under the chats ──────────────────────────────────
export function TeamResources({ videos = 0, documents = 0, onOpen }) {
  return (
    <div className="px-4 pt-7 pb-6 space-y-[10px]">
      <SectionTitle>Resources</SectionTitle>
      <Row icon={BookOpen} title="Playbook & documents" sub={documents ? `${documents} ${documents === 1 ? "file" : "files"} · playbooks, forms, scouting` : "Playbooks, forms and scouting"} onClick={() => onOpen("library")} />
      <Row icon={PlayCircle} title="Film room" sub={videos ? `${videos} ${videos === 1 ? "video" : "videos"} · film and clips` : "Film and clips from your coaches"} onClick={() => onOpen("videos")} />
    </div>
  );
}
