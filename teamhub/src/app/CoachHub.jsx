// Coach Hub (v2.3): the staff Today screen and the section pages for the
// Practice, Match, Insights and Team tabs. Everything opens the existing
// coaching tools; nothing here keeps its own copy of team data.
import { useMemo } from "react";
import { where } from "firebase/firestore";
import { CalendarDays, ChevronRight, ClipboardCheck, Flag, MessageCircle, Radio, UserPlus, Users } from "lucide-react";
import { PitchCard } from "../components/PitchCard";
import { useCollection, isLoading } from "../hooks/useCollection";
import { blockTimeline, coachPriority, nextGame, rsvpCounts } from "../lib/coachHub";
import { getTeamShortName } from "../data/teams";
import { formatHourTime } from "./shared";

const card = "rounded-[19px] border border-white/[0.08]";
const cardBg = { background: "linear-gradient(180deg, #202025 0%, #141417 100%)" };
const eyebrow = "text-[12px] font-bold tracking-[0.14em] uppercase";
const weekday = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

const Row = ({ icon: Icon, title, sub, onClick, badge = null }) => (
  <button onClick={onClick} className={`press w-full ${card} p-[15px] flex items-center gap-3 text-left min-h-[64px]`} style={cardBg}>
    <Icon className="w-[22px] h-[22px] text-[#FF515C] flex-shrink-0" aria-hidden="true" />
    <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white">{title}</span>{sub && <span className="block text-[13px] text-zinc-400 mt-0.5">{sub}</span>}</span>
    {badge}
    <ChevronRight className="w-5 h-5 text-zinc-300 flex-shrink-0" aria-hidden="true" />
  </button>
);

export const CoachTitle = ({ eyebrowText, title }) => (
  <div>
    <p className={`${eyebrow} text-[#FF727B]`}>{eyebrowText}</p>
    <h2 className="font-display text-[40px] leading-none text-white mt-1.5">{title}</h2>
  </div>
);

// RSVP counts for one event (players who've joined the app).
function useRsvp(ev, playerIds) {
  const rsvps = useCollection(ev?.id && ev.teamId ? "eventRsvps" : null, where("teamId", "==", ev?.teamId || "-"), where("eventId", "==", ev?.id || "-"));
  return useMemo(() => (isLoading(rsvps) ? null : rsvpCounts(playerIds, rsvps)), [rsvps, playerIds]);
}

// ─── Today ────────────────────────────────────────────────────────────────
// actions: { openTracker(gameId?), openGameDay(), openPlan(practiceId),
//            openPractice(), openCalendar(), openRoster(), openChat() }
export function CoachToday({ activeTeamId, todayKey, nowHM, events = [], liveGames = [], practices = [], players = [], rosterSize = 0, pendingInvites = 0, chatUnread = 0, actions }) {
  const loading = isLoading(events);
  const pr = loading ? { kind: "loading" } : coachPriority({ liveGames, events, todayKey, nowHM });
  const ev = pr.ev || null;
  const plan = ev?.practiceId ? practices.find((p) => p.id === ev.practiceId) || null : null;
  const timeline = plan ? blockTimeline(ev.start, plan.blocks || [], ev.end) : null;
  const playerIds = useMemo(() => players.map((p) => p.id || p.uid).filter(Boolean), [players]);
  const rsvp = useRsvp(ev, playerIds);
  const game = loading ? null : nextGame(events, todayKey, nowHM, pr.kind === "game" ? ev?.id : null);
  const squad = getTeamShortName(activeTeamId);

  let hero;
  if (pr.kind === "loading") hero = <div className={`${card} p-5 h-[188px] animate-pulse`} style={cardBg} aria-label="Loading" />;
  else if (pr.kind === "live") {
    const g = pr.game;
    hero = <PitchCard eyebrow="Live now" title={`${g.homeAway === "away" ? "@ " : "vs "}${g.opponent || "Opponent"}`} sub={g.createdByName ? `${g.createdByName} is tracking` : "Being tracked"} action="Resume tracking" onAction={() => actions.openTracker(g.id)} />;
  } else if (pr.kind === "none") {
    hero = <PitchCard eyebrow="Nothing scheduled" title="Plan the next session" sub="No upcoming practices, games or team events." action="Open calendar" onAction={actions.openCalendar} />;
  } else {
    const when = [ev.date === todayKey ? "Today" : weekday(ev.date), ev.start ? formatHourTime(ev.start) : "", ev.location || ""].filter(Boolean).join(" • ");
    const length = timeline?.total || (ev.start && ev.end ? blockTimeline(ev.start, [], ev.end).slot : null);
    const sub = [length ? `${length} min` : "", plan ? `${(plan.blocks || []).length} blocks` : "", rosterSize ? `${rosterSize} players` : ""].filter(Boolean).join(" · ");
    if (pr.kind === "game") {
      hero = (
        <PitchCard eyebrow={when} title={ev.title || "Game"} sub={sub} action={ev.date === todayKey ? "Review line-up" : "Game Day"} onAction={actions.openGameDay}>
          {ev.date === todayKey && <button onClick={() => actions.openTracker()} className="press mt-3 w-full min-h-[44px] rounded-xl bg-black/25 border border-white/20 text-white px-4 flex items-center justify-between text-[15px] font-semibold">Start tracking at kickoff<Radio className="w-5 h-5" aria-hidden="true" /></button>}
        </PitchCard>
      );
    } else {
      hero = (
        <PitchCard eyebrow={when} title={plan?.name || ev.title || "Practice"} sub={sub} action={plan ? "Open practice plan" : pr.kind === "practice" ? "Attach a practice plan" : "Open calendar"} onAction={plan ? () => actions.openPlan(plan.id) : pr.kind === "practice" ? actions.openPractice : actions.openCalendar}>
          {plan?.desc && <p className="text-[14px] text-white/85 mt-1 line-clamp-2">{plan.desc}</p>}
          {timeline?.over > 0 && <p className="text-[13px] font-semibold text-amber-200 mt-2">Plan runs {timeline.over} min past the {formatHourTime(ev.end)} end.</p>}
        </PitchCard>
      );
    }
  }

  // Real, current items only, most urgent first. Nothing here is invented.
  const checklist = [];
  if (liveGames.length && pr.kind !== "live") checklist.push({ icon: Radio, title: "Game being tracked", sub: `${liveGames.length} live now`, on: () => actions.openTracker(liveGames[0].id) });
  if (pr.kind === "practice" && !plan) checklist.push({ icon: ClipboardCheck, title: "No plan on this practice", sub: `${ev.title || "Practice"} · ${ev.date === todayKey ? "today" : weekday(ev.date)}`, on: actions.openPractice });
  if (plan && plan.published === false) checklist.push({ icon: ClipboardCheck, title: "Practice plan not published", sub: "Players can't see it yet", on: () => actions.openPlan(plan.id) });
  if (rsvp && rsvp.pending > 0 && ev) checklist.push({ icon: Users, title: `${rsvp.pending} haven't answered`, sub: `RSVP for ${ev.title || "the next event"}`, on: actions.openCalendar });
  if (chatUnread > 0) checklist.push({ icon: MessageCircle, title: `${chatUnread} unread ${chatUnread === 1 ? "message" : "messages"}`, sub: "Team chat", on: actions.openChat });
  if (pendingInvites > 0) checklist.push({ icon: UserPlus, title: `${pendingInvites} ${pendingInvites === 1 ? "invite" : "invites"} not accepted`, sub: "Roster & invites", on: actions.openRoster });

  return (
    <div className="px-[18px] pt-5 pb-2 space-y-[10px]">
      <CoachTitle eyebrowText={`${weekday(todayKey)} / ${squad}`} title="Coach Center" />
      <div className="pt-2">{hero}</div>
      {ev && (
        <div className="grid grid-cols-2 gap-[10px]">
          <button onClick={actions.openCalendar} className={`press ${card} p-[15px] text-left flex flex-col gap-1.5 min-h-[120px]`} style={cardBg} aria-label={rsvp ? `${rsvp.confirmed} of ${rsvp.total} confirmed, ${rsvp.pending} awaiting RSVP, ${rsvp.declined} can't make it` : "RSVP loading"}>
            <span className={`${eyebrow} text-zinc-300 flex items-center justify-between`}>Confirmed<Users className="w-[18px] h-[18px] text-[#FF515C]" aria-hidden="true" /></span>
            <span className="font-display text-[40px] leading-none text-white">{rsvp ? rsvp.confirmed : "—"}<span className="font-sans not-italic font-medium text-[15px] text-zinc-400 ml-1">/ {rsvp ? rsvp.total : "—"}</span></span>
            <span className="text-[13px] text-zinc-300 mt-auto">{rsvp ? `${rsvp.pending} awaiting · ${rsvp.declined} out` : "Loading…"}</span>
          </button>
          {game ? (
            <button onClick={actions.openGameDay} className={`press ${card} p-[15px] text-left flex flex-col gap-1.5 min-h-[120px]`} style={cardBg}>
              <span className={`${eyebrow} text-zinc-300 flex items-center justify-between`}>{game.date === todayKey ? "Today" : weekday(game.date)}{game.start ? ` • ${formatHourTime(game.start)}` : ""}<Flag className="w-[18px] h-[18px] text-[#FF515C]" aria-hidden="true" /></span>
              <span className="font-display text-[28px] leading-[1.05] text-white break-words">{(game.title || "Game").replace(/^game\s+(vs\.?|@)\s+/i, "")}</span>
              <span className="text-[13px] text-zinc-300 mt-auto truncate">{game.location || "Next game"}</span>
            </button>
          ) : (
            <button onClick={actions.openCalendar} className={`press ${card} p-[15px] text-left flex flex-col gap-1.5 min-h-[120px]`} style={cardBg}>
              <span className={`${eyebrow} text-zinc-300 flex items-center justify-between`}>Next game<Flag className="w-[18px] h-[18px] text-[#FF515C]" aria-hidden="true" /></span>
              <span className="text-[15px] text-zinc-300">None scheduled</span>
            </button>
          )}
        </div>
      )}
      <div className="pt-4"><h3 className="font-display text-[23px] text-white">Coach checklist</h3></div>
      {checklist.length === 0 ? (
        <p className="text-[14px] text-zinc-400">All caught up.</p>
      ) : checklist.map((c) => <Row key={c.title} icon={c.icon} title={c.title} sub={c.sub} onClick={c.on} />)}
      <Row icon={CalendarDays} title="Calendar" sub="Practices, games and events" onClick={actions.openCalendar} />
    </div>
  );
}

// ─── Section pages (Practice, Match, Insights, Team) ───────────────────────
// items: [{ id, icon, title, sub, onClick, badge? }]
export function CoachSection({ eyebrowText, title, items = [], children = null, top = null }) {
  return (
    <div className="px-[18px] pt-5 pb-6 space-y-[10px]">
      <CoachTitle eyebrowText={eyebrowText} title={title} />
      {top && <div className="pt-2">{top}</div>}
      <div className="pt-2 space-y-[10px]">
        {items.map((i) => <Row key={i.id} icon={i.icon} title={i.title} sub={i.sub} onClick={i.onClick} badge={i.badge || null} />)}
      </div>
      {children}
    </div>
  );
}

export const LiveDot = ({ n }) => (n > 0 ? <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-brand/30 text-[#FF727B] flex items-center gap-1.5 flex-shrink-0"><span className="w-1.5 h-1.5 rounded-full bg-brand-bright" aria-hidden="true" />{n} live</span> : null);
export const CountBadge = ({ n }) => (n > 0 ? <span className="text-[12px] font-bold text-white rounded-full px-1.5 min-w-[22px] h-[22px] flex items-center justify-center bg-brand-bright tabular-nums flex-shrink-0">{n > 99 ? "99+" : n}</span> : null);
