// ─── Live game stats (Coach Center → Game Stats) ──────────────────────────
// Built for one thumb on a phone at the side of the field:
//   tap each PLAYER as the ball moves (passing); DOUBLE-tap a player when
//   something happens → action grid (big buttons) → for shots, tap WHERE.
// Score, clock, possession toggle, subs and undo are always on screen.
// Every tap is its own `gameEvents` doc; score / possession % / minutes /
// season stats are all derived from those (lib/gameStats.js), so undo is
// "delete the last action's events" (lib/trackerActions.js groups them). Firestore's offline cache queues taps made
// with no signal and syncs them later.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { collection, doc, addDoc, setDoc, updateDoc, deleteDoc, deleteField, serverTimestamp, where, orderBy } from "firebase/firestore";
import { Play, Pause, Undo2, ArrowLeftRight, X, Plus, ChevronLeft, ChevronRight, Trash2, Flag, BarChart3, Users, FileDown, Send, Sheet as SheetIcon, Printer, Camera, Share2, CircleDot, Goal, Check, ArrowRight, RefreshCw, CircleOff } from "lucide-react";
import { db } from "../firebase";
import { renderStoryCard, renderStatWrap } from "./game/storyCard";
import { TRACKING_KEY } from "../lib/intro";
import { RED, HALF_MIN, nowMs, buzz, shortName, abbr, Face, Sheet, ByPosition } from "./game/common";
import { GamecastCard, SeasonCastCard, usePublicGameSync, useSeasonCast, shareGamecast, writePublicGame } from "./game/Gamecast";
import { posOfFrom, FormationSheet, FormationCard } from "./game/Formation";
import { useCollection, isLoading } from "../hooks/useCollection";
import { SkelLine, SkelList } from "./Skeleton";
import { toast } from "../lib/toast";
import { shareSheetPdf } from "../lib/sharePdf";
import { GameInsights, SeasonAnalytics, PlayerInsights } from "./GameAnalytics";
import { gameCsv, seasonCsv, scorers, reportText, shareOrDownload, fileSafe, gameTitle, resultLetter } from "../lib/gameExport";
import { teamDateKey } from "../lib/dates";
import { createTapTracker } from "../lib/tapGesture";
import { buildGameAnalysis } from "../lib/gameAnalysis";
import { drillsForWorkOn, practiceBlockFor } from "../lib/workOnDrills";
import { normalizeDrillDoc } from "../lib/drillDoc";
import { possessionByHalf, statSections, momentum, playerRatings, topRated, eventsForHalf, seasonRowAverages, shotQuality, dangerZones, topPerformers, opponentScoutingLine } from "../lib/gameAnalytics";
import { FORMATIONS, formationSlots, slotsFromLineup, assignStarters, slotTimeline, arrangementAt } from "../lib/formations";
import { groupByPosition, notJoinedPlayers, sheetAliases, jerseyFor } from "../data/rosterPositions";
import { newShareId } from "../lib/gamecast";
import { PitchCard } from "./PitchCard";
import { POSITION_NAMES } from "../lib/playerHub";
import { useMyGames } from "../hooks/useMyGames";
import {
  PLAYER_ACTIONS, ACTION_LABEL, isShot, clockMs, fmtClock, minuteOf,
  playerProfile, possessionTotals, switchPossession, isAbandoned, pausePossession, resumePossession, ballOwner, takeBall, lastPasserTo, score, onFieldNow, playerLines, teamTotals, seasonLines, record, applyAliases, trackerStatus, TRACKER_HEARTBEAT_MS,
  GOAL_HOW, periodName, shootoutScore, pensText, oppShotMarks, assistLinks,
} from "../lib/gameStats";
import { planAction, planUndo, nextSeq, stampEvent, TRACK_DETAIL_KEY, TYPE_OUTCOME } from "../lib/trackerActions";


// Attacking half of a pitch (goal at the top). Used to tap a shot location
// and to draw shot maps. x, y are 0..1 inside this half.
const SHOT_FILL = { goal: "#facc15", shot_on: "#fff", shot_blocked: "#f97316", shot_off: "rgba(255,255,255,.15)" };
const HalfPitch = ({ onTap, shots = [], className = "", onShotTap = null, selectedId = null }) => {
  const ref = useRef(null);
  const tap = (e) => {
    if (!onTap) return;
    const r = ref.current.getBoundingClientRect();
    onTap({ x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  return (
    <svg ref={ref} viewBox="0 0 100 70" className={`w-full rounded-2xl ${onTap ? "cursor-crosshair" : ""} ${className}`} style={{ background: "repeating-linear-gradient(180deg, #1d5a31 0 14%, #1a522d 14% 28%)", touchAction: "manipulation" }} onClick={tap}>
      <g fill="none" stroke="rgba(255,255,255,.7)" strokeWidth=".6">
        <rect x="2" y="2" width="96" height="66" />
        <rect x="22" y="2" width="56" height="20" />
        <rect x="38" y="2" width="24" height="7" />
        <path d="M40 22 A10 10 0 0 0 60 22" />
        <path d="M38 68 A12 12 0 0 1 62 68" />
        <rect x="44" y="0.4" width="12" height="1.6" fill="rgba(255,255,255,.85)" />
      </g>
      <circle cx="50" cy="15" r=".8" fill="rgba(255,255,255,.8)" />
      {shots.map((s, i) => {
        // Dot size follows the chance quality estimate for that spot.
        const q = shotQuality(s.x, s.y) || 0.1;
        const r = 1.2 + q * 3.2;
        const sel = selectedId != null && s.id === selectedId;
        return (
          <circle key={s.id || i} cx={2 + s.x * 96} cy={2 + s.y * 66} r={sel ? r + 0.9 : r}
            fill={SHOT_FILL[s.type] || SHOT_FILL.shot_off}
            stroke={sel ? "#e0202f" : s.type === "goal" ? "#854d0e" : "#fff"} strokeWidth={sel ? "1" : ".5"}
            style={onShotTap ? { cursor: "pointer" } : undefined}
            onClick={onShotTap ? (e) => { e.stopPropagation(); onShotTap(s); } : undefined} />
        );
      })}
    </svg>
  );
};

// How the goal came about: one tap only when it wasn't open play.
const HowChips = ({ value, onChange, own = false }) => (
  <div className="flex flex-wrap gap-1.5 justify-center mb-3">
    {[...GOAL_HOW, ...(own ? [["own", "Own goal"]] : [])].map(([id, label]) => (
      <button key={id} onClick={() => onChange(id)} className={`press h-11 px-4 rounded-full text-[14px] font-semibold border ${value === id ? "bg-brand border-transparent text-white" : "bg-ink-800 border-line text-zinc-200"}`}>{label}</button>
    ))}
  </div>
);

// Also used on the white printed report, hence the [#print-sheet_&] twins.
const ShotLegend = () => (
  <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[12px] text-zinc-400 mt-2.5 [#print-sheet_&]:text-slate-600">
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-yellow-400 border border-yellow-800" />Goal</span>
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-white border border-zinc-400" />On target</span>
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full border border-zinc-400 [#print-sheet_&]:border-slate-500" />Off target</span>
    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-orange-500 border border-orange-700" />Blocked</span>
  </div>
);

// Stat buttons at night: the goal is the brightest thing on screen (white),
// good things a green edge, cards their own color. Opponent things are light
// grey (the opponent's color on every stat bar).
const TONE = {
  goal: "bg-white text-ink-950 border border-white active:bg-zinc-200",
  good: "bg-emerald-500/15 text-emerald-200 border border-emerald-400/50 active:bg-emerald-500/25",
  bad: "bg-ink-800 text-zinc-100 border border-line active:bg-ink-700",
  plain: "bg-ink-800 text-zinc-100 border border-line-strong active:bg-ink-700",
  yellow: "bg-yellow-400/15 text-yellow-200 border border-yellow-400/70 active:bg-yellow-400/25",
  red: "bg-red-500/15 text-red-300 border border-red-500/60 active:bg-red-500/25",
};
const OPP_FILL = "bg-zinc-200 text-ink-950 border border-zinc-200 active:bg-zinc-300";

// Circle colour by line, so a player is found by colour + number.
const LINE_COLOR = { GK: "#b45309", DEF: "#1d4ed8", MID: "#047857", FWD: RED };
// ─── Live tracker (full screen) ────────────────────────────────────────────
// Possession is "tap who has the ball": tap one of our players (or the
// Opponent tile). Won / lost ball and completed passes are worked out from
// who had it before (lib/gameStats possessionEvents). Shots, goals etc. are
// one tap on the action bar for whoever has the ball.
// After picking who comes on: which spot does each one play? Defaults to
// the spot of the player they replaced, so one tap confirms. With several
// subs the spots are the ones just vacated; tapping a spot someone else has
// swaps the two. One sub can go anywhere (whoever is there shifts over).
function PlaceSubsSheet({ game, events, pairs, playerById, onConfirm, onClose }) {
  const slots = game.slots;
  const cur = useMemo(() => arrangementAt(slots, events, Infinity), [slots, events]);
  const defaults = useMemo(() => {
    const out = {};
    const used = new Set();
    const empties = slots.filter((sl) => !cur[sl.id]).map((sl) => sl.id);
    for (const pr of pairs) {
      let sid = slots.find((sl) => cur[sl.id] && cur[sl.id] === pr.outUid)?.id;
      if (!sid) sid = empties.find((id) => !used.has(id));
      if (sid) { out[pr.inUid] = sid; used.add(sid); }
    }
    return out;
  }, [slots, cur, pairs]);
  const [assign, setAssign] = useState(defaults);
  const single = pairs.length === 1;
  const options = single ? slots : slots.filter((sl) => Object.values(defaults).includes(sl.id));
  const nm = (uid) => shortName(playerById[uid]?.name) || "Player";
  const pick = (inUid, sid) => setAssign((a) => {
    const other = Object.keys(a).find((k) => k !== inUid && a[k] === sid);
    return { ...a, ...(other ? { [other]: a[inUid] } : {}), [inUid]: sid };
  });
  return (
    <Sheet title={single ? `Where does ${nm(pairs[0].inUid)} play?` : "Who plays where?"} onClose={onClose}>
      <p className="text-[13px] text-zinc-400 leading-snug mb-3">{single ? "Their replaced player's spot is picked. Tap another spot if they're playing somewhere else — whoever is there shifts over." : "Each sub starts in the spot of the player they replaced. Tap a different spot to switch."}</p>
      <div className="space-y-2.5">
        {pairs.map((pr) => (
          <div key={pr.inUid} className="rounded-2xl bg-ink-850 border border-line p-3">
            <div className="text-[15px] font-semibold text-white mb-2">{nm(pr.inUid)}{pr.outUid !== "__none__" && <span className="font-semibold text-zinc-400"> for {nm(pr.outUid)}</span>}</div>
            <div className="flex flex-wrap gap-1.5">
              {options.map((sl) => {
                const on = assign[pr.inUid] === sl.id;
                return (
                  <button key={sl.id} onClick={() => pick(pr.inUid, sl.id)} className={`press h-11 min-w-[48px] px-3.5 rounded-full text-[14px] font-semibold border ${on ? "bg-brand text-white border-transparent" : "bg-ink-800 border-line text-zinc-200"}`}>{sl.label}</button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <button onClick={() => onConfirm(assign)} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold">{single ? "Make the sub" : `Make ${pairs.length} subs`}</button>
    </Sheet>
  );
}

// True while the phone has no connection (taps are kept on the phone and
// sent when it's back).
function useOffline() {
  const [off, setOff] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOff(false); const no = () => setOff(true);
    window.addEventListener("online", on); window.addEventListener("offline", no);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", no); };
  }, []);
  return off;
}

export function LiveTracker({ game, events, players, playerById, gkIds = [], user, onClose }) {
  // While this tracker is open the team intro must not play over it (for
  // example when the phone comes back from the lock screen mid-game).
  useEffect(() => {
    try { localStorage.setItem(TRACKING_KEY, `${game.id}|${Date.now()}`); } catch { /* private mode */ }
    return () => { try { localStorage.removeItem(TRACKING_KEY); } catch { /* private mode */ } };
  }, [game.id]);
  const [now, setNow] = useState(nowMs);
  const [who, setWho] = useState(null);         // player whose full action sheet is open
  const [spotFor, setSpotFor] = useState(null); // { uid, type, passer } waiting for a shot location
  const [oppSpot, setOppSpot] = useState(null); // { type, how?, uid? } → tap where the opponent shot from
  const [endOpen, setEndOpen] = useState(false); // end of regulation / overtime: what next
  const [shootOpen, setShootOpen] = useState(false);
  const [assistFor, setAssistFor] = useState(null); // { scorer, passer } → pick assist
  const [subStep, setSubStep] = useState(null); // null | { out } (picking who comes on)
  const [massSub, setMassSub] = useState(null); // null | { off: [uid], on: [uid] } — several subs at once
  const [placeSubs, setPlaceSubs] = useState(null); // null | [{ outUid, inUid }] — picking each sub's spot
  const offline = useOffline();
  const [moreOpen, setMoreOpen] = useState(false);
  const [theirOpen, setTheirOpen] = useState(false); // their other stats sheet
  const [pickFor, setPickFor] = useState(false); // "More → stat for a player" picker
  const [startersOpen, setStartersOpen] = useState(false);
  const [formationOpen, setFormationOpen] = useState(false);
  // Detailed entry (spot sheet + assist picker after a shot), remembered on
  // this phone. Off = quick mode: a shot is one tap for the player on the ball.
  const [detail, setDetail] = useState(() => { try { return localStorage.getItem(TRACK_DETAIL_KEY) === "1"; } catch { return false; } });
  const toggleDetail = () => setDetail((d) => {
    try { localStorage.setItem(TRACK_DETAIL_KEY, d ? "0" : "1"); } catch { /* private mode */ }
    return !d;
  });
  // Event order within this tracker session, and the last record button
  // (the same shot twice within 350 ms = one). Kept in a closure, like the
  // tap tracker: only event handlers read it.
  const [trk] = useState(() => {
    let seq = 0; let guard = null;
    return { seq: () => seq, setSeq: (n) => { seq = n; }, guard: () => guard, setGuard: (g) => { guard = g; } };
  });
  const running = Boolean(game.clock?.running);

  // Tick the clock display; keep the screen awake while tracking.
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setNow(nowMs()), 1000);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    let lock = null;
    navigator.wakeLock?.request?.("screen").then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release?.().catch(() => {}); };
  }, []);

  const ms = clockMs(game.clock, now);
  const sc = score(events);
  const poss = possessionTotals(game.possession, now);
  const owner = ballOwner(game.possession);
  const onField = onFieldNow(game.starters || [], events);
  const onSet = new Set(onField);
  const bench = players.filter((p) => !onSet.has(p.id));
  // On-field tiles in position order (GK → DEF → MID → FWD → others).
  const posRank = {};
  const posRankGroup = {};
  ["GK", "DEF", "MID", "FWD", "NONE"].forEach((k, i) => (players.groups?.[k] || []).forEach((p) => { posRank[p.id] = i; posRankGroup[p.id] = k; }));
  const fieldPlayers = onField.map((u) => playerById[u] || { id: u, name: "Player", initials: "?" })
    .sort((a, b) => (posRank[a.id] ?? 9) - (posRank[b.id] ?? 9));
  const keeper = fieldPlayers.find((p) => gkIds.includes(p.id)) || null;
  const lines = useMemo(() => playerLines(game, events, now), [game, events, now]);
  const carrier = owner.side === "us" && owner.uid ? playerById[owner.uid] : null;

  const gameRef = doc(db, "games", game.id);
  const save = (patch) => updateDoc(gameRef, patch).catch((e) => toast("Couldn't save — " + (e?.message || "")));

  // One tracker at a time (see trackerStatus): claim the game when it's free,
  // keep the hold fresh, and hand it back on close. If someone else holds
  // it, the controls are covered with Watch / Take over.
  const [lockNow, setLockNow] = useState(nowMs);
  useEffect(() => { const t = setInterval(() => setLockNow(nowMs()), 15000); return () => clearInterval(t); }, []);
  const lock = trackerStatus(game.tracker, user.uid, Math.max(lockNow, now));
  const meRef = useRef({ uid: user.uid, name: user.name || "" });
  // `from` = who held it before (so their phone can say "X took over").
  const claim = (from = null) => updateDoc(gameRef, { tracker: { uid: meRef.current.uid, name: meRef.current.name, at: nowMs(), from } }).catch(() => {});
  useEffect(() => {
    // Auto-claim only when nobody else was tracking (or it was me). If the
    // other tracker just went quiet, taking over is a deliberate tap — a
    // phone sitting on this screen must not grab the game by itself.
    if (lock === "free" && game.status !== "final" && (!game.tracker?.uid || game.tracker.uid === user.uid)) claim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock, game.status]);
  useEffect(() => {
    if (lock !== "mine") return undefined;
    const t = setInterval(() => updateDoc(gameRef, { "tracker.at": nowMs() }).catch(() => {}), TRACKER_HEARTBEAT_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock, game.id]);
  const lockRef = useRef(lock);
  useEffect(() => { lockRef.current = lock; }, [lock]);
  useEffect(() => () => {
    // Closing the tracker hands the game back.
    if (lockRef.current === "mine") updateDoc(doc(db, "games", game.id), { tracker: null }).catch(() => {});
  }, [game.id]);
  usePublicGameSync(game, events, playerById, true);
  const takeOver = () => {
    if (!confirm(`Take over tracking from ${game.tracker?.name || "the other tracker"}? Their phone will stop recording.`)) return;
    claim(game.tracker?.uid || null);
  };
  // Writes are NOT awaited: with no signal they are kept on the phone and
  // only finish once it reconnects, so nothing here may wait for them.
  // Doc ids are made on the phone, so a write sent twice lands on the same
  // doc instead of adding a second event.
  const newEventId = () => doc(collection(db, "gameEvents")).id;
  const takeSeq = () => { const n = Math.max(trk.seq(), nextSeq(events)); trk.setSeq(n + 1); return n; };
  const writeEvent = ({ id, ...data }) => {
    setDoc(doc(db, "gameEvents", id), {
      teamId: game.teamId, gameId: game.id, by: user.uid, byName: user.name || "", createdAt: serverTimestamp(), ...data,
    }).catch((e) => toast("Couldn't save — " + (e?.message || "")));
  };
  // One tapped stat (corner, card, sub…). Taps that belong together share
  // `act` so Undo takes them back together.
  const add = (type, extra = {}, { act } = {}) => {
    buzz();
    const id = newEventId();
    writeEvent({ id, type, ms: clockMs(game.clock), half: game.clock?.half || 1, ts: nowMs(), ...stampEvent({}, { act: act || id, seq: takeSeq() }), ...extra });
  };
  const hasSpots = Array.isArray(game.slots) && game.slots.length > 0;
  // Record one or several subs (with each one's spot when a formation is set).
  const makeSubs = (pairs, assign = {}) => {
    const batch = pairs.length > 1 ? `b${nowMs()}` : null;
    const act = newEventId();
    pairs.forEach((pr) => add("sub", { ...pr, ...(assign[pr.inUid] ? { slotId: assign[pr.inUid] } : {}), ...(batch ? { subBatch: batch } : {}) }, { act }));
    if (owner.uid && pairs.some((pr) => pr.outUid === owner.uid)) give("us", null, { auto: false }); // the player on the ball left
    const one = pairs[0];
    toast(pairs.length > 1 ? `${pairs.length} subs made` : one.outUid === "__none__" ? `${shortName(playerById[one.inUid]?.name)} on` : `${shortName(playerById[one.inUid]?.name)} on for ${shortName(playerById[one.outUid]?.name)}`, "success");
  };
  const startSubs = (pairs) => { if (hasSpots) setPlaceSubs(pairs); else makeSubs(pairs); };

  // Put the ball with a side / player (null side = dead ball). `kick` = an
  // operator's ball tap, which also kicks off the clock when it's waiting.
  // `loose` marks a ball still in play after our own shot (blocked, or the
  // keeper's parry) so the next tap is a rebound, not a pass or a regain.
  const moveBall = (next, { kick = false, t = nowMs() } = {}) => {
    // First tap = kick off; and after halftime the first tap restarts the
    // clock for the 2nd half (as the halftime message says).
    const startClock = kick && next.side && !running && (clockMs(game.clock, t) === 0 || ((game.clock?.half || 1) >= 2 && !events.some((e) => e.half === game.clock.half)));
    const pos = takeBall(game.possession, next.side || null, next.uid || null, running || startClock, t);
    const patch = { possession: next.loose ? { ...pos, loose: next.loose } : pos };
    if (startClock) patch.clock = { ...game.clock, running: true, startedAt: t };
    save(patch);
  };
  // One operator action through the tracking contract (lib/trackerActions):
  // writes its events (one undo group) and moves the ball.
  const run = (action) => {
    const t = nowMs();
    const plan = planAction({
      side: owner.side, uid: owner.uid, loose: game.possession?.loose || null,
      ms: clockMs(game.clock, t), half: game.clock?.half || 1, ts: t,
      seq: Math.max(trk.seq(), nextSeq(events)), events, guard: trk.guard(),
    }, action, { newId: newEventId });
    trk.setGuard(plan.guard);
    if (plan.ignored) return plan;
    trk.setSeq(plan.seq);
    buzz();
    plan.events.forEach(writeEvent);
    if (plan.possession) moveBall(plan.possession, { kick: action.kind === "tap" || action.kind === "opp", t });
    return plan;
  };
  // Move the ball. `auto` = a ball tap (records won/lost/pass for the
  // change); otherwise just put it there (kick-off after a goal, a save…).
  const give = (side, uid = null, { auto = true } = {}) => {
    if (auto) { run(side === "us" ? { kind: "tap", uid } : { kind: "opp" }); return; }
    const next = { side, uid: side === "us" ? uid : null };
    if (next.side === owner.side && next.uid === owner.uid && !game.possession?.loose) return;
    moveBall(next);
    buzz();
  };
  // Ball out of play / stoppage: nobody has it. No events — the next tap
  // starts fresh, so a throw-in is never a pass or a turnover.
  const deadBall = () => {
    if (!owner.side && !game.possession?.loose) return;
    run({ kind: "dead" });
    setWho(null);
  };
  // Single tap = has the ball, registered instantly so passing keeps its
  // rhythm (tap each player as the ball moves). Double tap on the same
  // player = something happened: open the action grid. The first tap of a
  // double already gave him the ball, and give() is a no-op for the player
  // who has it, so the pass is never double-counted.
  const [taps] = useState(createTapTracker);
  const hasBall = (p) => {
    if (!running && clockMs(game.clock) > 0) toast("Clock is paused — tap it to restart. The ball is marked anyway.", "info");
    give("us", p.id);
    setWho(null);
  };
  const tapPlayer = (p) => {
    if (taps.tap(p.id, nowMs()) === "double") { buzz(); setWho(p); return; }
    hasBall(p);
  };
  // Opponent tile, same logic: single tap = they have it, double tap =
  // their action grid.
  const tapOpponent = () => {
    if (taps.tap("__opp__", nowMs()) === "double") { buzz(); setTheirOpen(true); return; }
    give("them");
  };

  const toggleClock = () => {
    buzz();
    const t = nowMs();
    if (running) save({ clock: { ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t) }, possession: pausePossession(game.possession, t) });
    else save({ clock: { ...game.clock, running: true, startedAt: t }, possession: resumePossession(game.possession, t) });
  };
  const stopPossession = (t) => ({ ...switchPossession(game.possession, null, t), resume: null, carrier: null });
  const pausedClock = (t) => ({ ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t) });
  const finish = () => {
    const t = nowMs();
    save({ status: "final", tracker: null, clock: pausedClock(t), possession: stopPossession(t) });
    onClose();
  };
  // End of a period: halftime after the 1st half; after that the choice of
  // final whistle, overtime or a penalty shootout.
  const nextPeriod = (label) => {
    const t = nowMs();
    const half = (game.clock?.half || 1) + 1;
    save({ clock: { ...pausedClock(t), half }, possession: { ...stopPossession(t), half } });
    setEndOpen(false);
    toast(`${label}. Tap the player who kicks off, or the clock, to start.`, "success");
  };
  const endHalf = () => {
    const t = nowMs();
    if ((game.clock?.half || 1) >= 2) { setEndOpen(true); return; }
    if (!confirm(`Halftime? The clock stops at ${fmtClock(clockMs(game.clock, t))} and the 2nd half starts when you restart it.`)) return;
    save({ clock: { ...pausedClock(t), half: 2 }, possession: { ...stopPossession(t), half: 2 } });
    toast("Halftime. Tap the player who kicks off, or the clock, to start the 2nd half.", "success");
  };
  // Penalty shootout: kicks live on the game (not the score — the match
  // itself stays a draw, the shootout decides who goes through).
  const kicks = game.shootout?.kicks || [];
  const pens = shootoutScore(game);
  const startShootout = () => {
    const t = nowMs();
    if (running) save({ clock: pausedClock(t), possession: stopPossession(t) });
    setEndOpen(false); setShootOpen(true);
  };
  const kick = (s, ok) => { buzz(); save({ shootout: { kicks: [...kicks, { s, ok }] } }); };
  const undoKick = () => save({ shootout: { kicks: kicks.slice(0, -1) } });
  // Mistake fixes (More sheet): back to the 1st half, set the clock.
  const backToFirstHalf = () => {
    const prev = Math.max(1, (game.clock?.half || 1) - 1);
    if (!confirm(`Go back to the ${periodName(prev).toLowerCase()}? (Use this if the period was ended by mistake.)`)) return;
    save({ clock: { ...game.clock, half: prev }, possession: { ...(game.possession || {}), half: prev } });
    setMoreOpen(false);
    toast(`Back in the ${periodName(prev).toLowerCase()}. Tap the clock to keep going.`, "success");
  };
  const setClock = () => {
    const cur = Math.floor(clockMs(game.clock) / 60000);
    const v = prompt("Set the clock to how many minutes played?", String(cur));
    if (v == null) return;
    const m = Number(String(v).replace(",", "."));
    if (!Number.isFinite(m) || m < 0 || m > 200) { toast("Enter minutes, e.g. 23"); return; }
    const t = nowMs();
    save({ clock: { ...game.clock, elapsedMs: Math.round(m * 60000), startedAt: running ? t : null } });
    setMoreOpen(false);
    toast(`Clock set to ${fmtClock(Math.round(m * 60000))}.`, "success");
  };
  // Undo the newest action as a whole: every event that one tap made (a
  // shot and its key pass, a goal and its assist, several subs) and the ball
  // back where it was. Position fixes (Formation / Fix subs) are not plays.
  // Older events without an action group keep the old pairing rules.
  const undo = () => {
    const u = planUndo(events);
    if (!u) return;
    buzz();
    u.ids.forEach((id) => deleteDoc(doc(db, "gameEvents", id)).catch((err) => toast("Couldn't undo — " + (err?.message || ""))));
    if (u.restore) save({ possession: takeBall(game.possession, u.restore.side, u.restore.uid, running) });
    trk.setGuard(null);
    const evs = u.events;
    if (evs.length > 1 && evs.every((e) => e.type === "sub")) { toast(`Undid ${evs.length} subs`, "success"); return; }
    const main = evs[0];
    const p = playerById[main.uid];
    const label = evs.map((e) => ACTION_LABEL[e.type] || e.type).join(" and ");
    toast(`Undid: ${label}${p ? ` — ${shortName(p.name)}` : ""}`, "success");
  };

  // Shots / goals by the player on the ball (or anyone, from their sheet).
  // Quick mode records at once (one tap); detailed mode asks for the spot
  // and, for a goal, how it came and the assist. Where the ball goes next
  // follows the outcome (lib/trackerActions): goal → their kick-off, saved /
  // wide → their ball (not a turnover), blocked → still live, ours, loose.
  const recordShot = (type, uid, extra = {}) => {
    const plan = run({ kind: "shot", outcome: TYPE_OUTCOME[type], uid, ...extra });
    if (plan.ignored) return;
    const nm = (u) => shortName(playerById[u]?.name);
    if (plan.assist && extra.assist === undefined) toast(`Goal ${nm(uid)} · Assist ${nm(plan.assist)} (from the last pass). Wrong? Fix it in More → Every tap.`, "success");
    else if (plan.keyPass) toast(`Key pass: ${nm(plan.keyPass)}`, "success");
    else if (!detail) toast(`${ACTION_LABEL[type]} — ${nm(uid)}`, "success");
  };
  const shoot = (uid, type) => {
    setWho(null);
    if (!detail) { recordShot(type, uid); return; }
    setSpotFor({ uid, type, passer: lastPasserTo(events, uid) });
  };
  const placeShot = (spot) => {
    const { uid, type, passer } = spotFor;
    setSpotFor(null);
    if (type === "goal") { setAssistFor({ scorer: uid, passer, spot: spot || {}, how: "open" }); return; }
    recordShot(type, uid, { spot });
  };
  const pickAssist = (uid) => {
    const { scorer, spot, how } = assistFor;
    setAssistFor(null);
    recordShot("goal", scorer, { spot, how, assist: uid || null });
  };
  const pickAction = (a) => {
    const uid = who.id;
    if (a.needsSpot) { shoot(uid, a.id); return; }
    setWho(null);
    add(a.id, { uid });
  };
  // Opponent shot / goal / our save: one sheet to tap where it came from
  // (and, for a goal, how). Closing the sheet cancels.
  const oppGoal = () => setOppSpot({ type: "opp_goal", how: "open" });
  const oppShot = () => setOppSpot({ type: "opp_shot" });
  const save_ = () => {
    if (!keeper) { setPickFor("save"); return; }
    setOppSpot({ type: "save", uid: keeper.id });
  };
  const placeOpp = (spot) => {
    const o = oppSpot; setOppSpot(null);
    const at = spot || {};
    if (o.type === "opp_shot") { add("opp_shot", at); return; }
    if (o.type === "save") {
      add("save", { uid: o.uid, ...at });
      give("us", o.uid, { auto: false });
      toast(`Save: ${shortName(playerById[o.uid]?.name)}`, "success");
      return;
    }
    add("opp_goal", { ...at, how: o.how });
    give("us", null, { auto: false }); // our kick off: tap who takes it
  };
  // The opponent put it in their own net: a goal for us with no scorer.
  const ownGoalForUs = () => {
    if (!confirm(`Own goal by ${game.opponent || "the opponent"}? It counts as a goal for Brophy.`)) return;
    setMoreOpen(false);
    add("goal", { how: "own" });
    give("them", null, { auto: false }); // they kick off
  };

  const half = game.clock?.half || 1;
  const spotTimeline = useMemo(() => (Array.isArray(game.slots) && game.slots.length ? slotTimeline(game.slots, events) : null), [game.slots, events]);
  const slotOf = (uid) => spotTimeline?.slotAt(uid, clockMs(game.clock, now)) || null;
  // The field, top to bottom: forwards first, keeper last — each line left to
  // right as they stand. Players with no spot (no formation) go in a grid.
  const fieldRows = (() => {
    if (!spotTimeline) return null;
    const placed = fieldPlayers.map((p) => ({ p, sl: slotOf(p.id) }));
    const rows = [];
    placed.filter((x) => x.sl).sort((a, b) => a.sl.y - b.sl.y).forEach((x) => {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row.y - x.sl.y) < 0.07) row.items.push(x); else rows.push({ y: x.sl.y, items: [x] });
    });
    rows.forEach((r) => r.items.sort((a, b) => a.sl.x - b.sl.x));
    return { rows: rows.map((r) => r.items.map((x) => x.p)), loose: placed.filter((x) => !x.sl).map((x) => x.p) };
  })();
  const tile = (p) => {
    const l = lines[p.id];
    const sl = slotOf(p.id);
    const spot = sl?.label || "";
    const num = jerseyFor(p, game.teamId);
    const lineColor = LINE_COLOR[sl?.group || posRankGroup[p.id]] || "#52525b";
    const bits = l ? [l.goal && `${l.goal}G`, l.assist && `${l.assist}A`, l.shots && `${l.shots}Sh`, l.pass && `${l.pass}P`].filter(Boolean).join(" · ") : "";
    const has = carrier?.id === p.id;
    return (
      <button key={p.id} onClick={() => tapPlayer(p)} onContextMenu={(e) => { e.preventDefault(); setWho(p); }}
        className={`relative rounded-2xl border flex flex-col items-center justify-center gap-1 py-2 px-1 min-h-[76px] [touch-action:manipulation] select-none motion-safe:transition-transform active:scale-[.97] ${has ? "bg-brand border-brand-bright text-white" : "bg-ink-850 border-line-strong active:bg-ink-700"}`}>
        {has && <CircleDot className="absolute top-1.5 right-1.5 w-4 h-4 text-white" aria-label="has the ball" />}
        {spot && <span className={`absolute top-1.5 left-2 text-[11px] font-bold ${has ? "text-white/90" : "text-zinc-400"}`}>{spot}</span>}
        <span className={`w-10 h-10 rounded-full flex items-center justify-center text-white ${num ? "font-display text-[22px]" : "text-[13px] font-bold"} ${has ? "ring-2 ring-white" : ""}`} style={{ backgroundColor: has ? "rgba(0,0,0,.3)" : lineColor }}>{num || p.initials || "?"}</span>
        <span className={`text-[14px] font-semibold leading-tight text-center break-words ${has ? "" : "text-white"}`}>{shortName(p.name)}</span>
        <span className={`text-[11px] font-medium h-3.5 leading-none tabular-nums ${has ? "text-white/85" : "text-zinc-400"}`}>{bits}</span>
      </button>
    );
  };
  const oppHas = owner.side === "them";
  // Ours but nobody known on it (blocked shot, kick-off after their goal…)
  // and nobody at all (dead ball, between periods).
  const looseOurs = owner.side === "us" && !owner.uid;
  const deadNow = !owner.side && ms > 0;
  const oppName = game.opponent || "Opponent";
  const statBtn = "press h-16 rounded-xl text-[13px] font-semibold leading-tight [touch-action:manipulation]";
  const moreBtn = "press min-h-14 py-2 px-2 rounded-xl bg-ink-800 border border-line text-[15px] font-semibold text-zinc-100 flex items-center justify-center gap-2 text-center active:bg-ink-700";
  const toolBtn = "press h-14 rounded-xl flex items-center justify-center gap-2 text-[15px] font-semibold [touch-action:manipulation]";
  return (
    <div data-no-reload className="fixed inset-0 z-[60] bg-ink-950 text-white flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      {lock !== "mine" && game.tracker?.uid && game.tracker.uid !== user.uid && game.status !== "final" && (
        <div className="absolute inset-0 z-[80] bg-black/85 flex items-center justify-center p-6 animate-fade-in" role="dialog" aria-label="Someone else is tracking">
          <div className="bg-ink-850 border border-line-strong rounded-2xl p-5 w-full max-w-sm text-center space-y-3 animate-rise-in">
            <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-brand text-white text-[12px] font-bold"><span className="w-2 h-2 rounded-full bg-white motion-safe:animate-pulse" />LIVE</span>
            <h3 className="font-display text-[26px] text-white">
              {game.tracker?.from === user.uid ? `${game.tracker?.name || "Someone"} took over tracking` : lock === "free" ? `${game.tracker?.name || "Someone"} was tracking — their phone has gone quiet` : `${game.tracker?.name || "Someone"} is tracking this game`}
            </h3>
            <p className="text-[14px] text-zinc-400 leading-snug">Only one phone records at a time so nothing gets counted twice. You can watch every stat come in live.</p>
            <button onClick={onClose} className="press w-full h-12 rounded-xl bg-brand active:bg-brand-deep text-white font-bold">Watch live</button>
            <button onClick={takeOver} className="press w-full h-12 rounded-xl font-semibold text-white bg-ink-800 border border-line-strong">Take over tracking</button>
          </div>
        </div>
      )}
      {offline && <div role="status" className="bg-amber-300 text-ink-950 text-[13px] font-semibold text-center px-3 py-2">No signal — keep tapping. Everything is saved on this phone and sent when you're back online.</div>}
      {/* Score + clock */}
      <div className="relative overflow-hidden bg-ink-900 border-b-2 border-brand-bright px-3 pt-2 pb-3">
        <div aria-hidden="true" className="pointer-events-none absolute -left-12 inset-y-0 w-28 bg-brand/35 -skew-x-[18deg]" />
        <div aria-hidden="true" className="pointer-events-none absolute left-[4.5rem] inset-y-0 w-1.5 bg-brand-bright/70 -skew-x-[18deg]" />
        <div className="relative flex items-center justify-between gap-2">
          <button onClick={onClose} aria-label="Close tracker" className="press w-11 h-11 rounded-full bg-ink-800 border border-line-strong flex items-center justify-center active:bg-ink-700"><ChevronLeft className="w-5 h-5" /></button>
          <div className="flex items-center gap-2 min-w-0 text-[13px] font-semibold text-zinc-300">
            {game.status !== "final" && <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-brand text-white text-[11px] font-bold"><span className={`w-1.5 h-1.5 rounded-full bg-white ${running ? "motion-safe:animate-pulse" : "opacity-60"}`} />LIVE</span>}
            <span className="truncate">{periodName(half)}{pens ? ` · ${pensText(game)}` : ""}</span>
          </div>
          <button onClick={endHalf} className="press text-[14px] font-semibold px-4 h-11 rounded-full bg-ink-800 border border-line-strong active:bg-ink-700">{half === 1 ? "Halftime" : half === 2 ? "End game" : "End period"}</button>
        </div>
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 mt-2">
          <div className="text-center"><div className="text-[13px] font-semibold text-zinc-300">BRO</div><div className="font-display text-[60px] tabular-nums">{sc.us}</div></div>
          <button onClick={toggleClock} className="press flex flex-col items-center px-4 pt-2 pb-1.5 rounded-2xl bg-ink-800 border border-line-strong active:bg-ink-700 min-w-[132px]" aria-label={running ? "Pause clock" : "Start clock"}>
            <span className="font-display text-[38px] tabular-nums">{fmtClock(ms)}</span>
            <span className={`mt-1 flex items-center gap-1 text-[13px] font-semibold ${running ? "text-zinc-300" : "text-brand-text"}`}>{running ? <><Pause className="w-3.5 h-3.5" /> Pause</> : <><Play className="w-3.5 h-3.5" /> {ms ? "Resume" : "Kick off"}</>}</span>
          </button>
          <div className="text-center"><div className="text-[13px] font-semibold text-zinc-300">{abbr(game.opponent)}</div><div className="font-display text-[60px] tabular-nums">{sc.them}</div></div>
        </div>
        <div className="relative flex h-2 rounded-full overflow-hidden mt-3 bg-ink-700">
          <div className={poss.usPct == null ? "bg-ink-600" : "bg-brand-bright"} style={{ width: `${poss.usPct ?? 50}%` }} />
          <div className={`flex-1 ${poss.usPct == null ? "bg-ink-700" : "bg-zinc-200"}`} />
        </div>
        <div className="relative flex justify-between text-[12px] font-semibold text-zinc-400 mt-1.5"><span>Possession <span className="text-white tabular-nums">{poss.usPct ?? "–"}%</span></span><span className="text-white tabular-nums">{poss.usPct == null ? "–" : 100 - poss.usPct}%</span></div>
      </div>

      {/* Who has the ball — the Opponent tile stays put; players scroll if needed */}
      <div className="px-3 pt-3">
        <div className="text-[14px] font-semibold text-zinc-200 px-1 pb-2" aria-live="polite">
          {carrier ? <>{shortName(carrier.name)} has the ball</> : oppHas ? <>{oppName} has the ball</> : looseOurs ? <>Loose ball — tap who gets it</> : ms > 0 ? <>Dead ball — tap who restarts it</> : <>Tap who has the ball — first tap starts the clock</>}
        </div>
        <div className="flex gap-2 mb-2.5">
          <button onClick={tapOpponent} onContextMenu={(e) => { e.preventDefault(); setTheirOpen(true); }} className={`flex-1 min-w-0 h-14 px-2 rounded-2xl font-bold text-[16px] leading-tight text-center flex items-center justify-center gap-2 motion-safe:transition-transform active:scale-[.99] [touch-action:manipulation] select-none ${oppHas ? OPP_FILL : "bg-ink-850 text-zinc-300 border border-line-strong"}`}>
            {oppHas && <CircleDot className="w-5 h-5 shrink-0" aria-hidden="true" />}{oppName}{oppHas ? "" : " — tap when they have it"}
          </button>
          <button onClick={deadBall} aria-pressed={deadNow} aria-label="Dead ball — nobody has it (out of play, stoppage)" className={`press shrink-0 w-[92px] h-14 rounded-2xl border text-[14px] font-semibold leading-tight flex flex-col items-center justify-center gap-0.5 [touch-action:manipulation] select-none ${deadNow ? "bg-ink-700 border-line-strong text-white" : "bg-ink-850 border-line text-zinc-300 active:bg-ink-700"}`}>
            <CircleOff className="w-[18px] h-[18px]" aria-hidden="true" />Dead ball
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-2">
        {fieldRows && fieldRows.rows.length > 0 ? (
          <div className="space-y-2">
            {fieldRows.rows.map((row, i) => <div key={i} className="grid gap-2 mx-auto" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))`, maxWidth: row.length < 3 ? `${row.length * 34}%` : undefined }}>{row.map(tile)}</div>)}
            {fieldRows.loose.length > 0 && <div className="grid grid-cols-3 gap-2 pt-1">{fieldRows.loose.map(tile)}</div>}
          </div>
        ) : null}
        <div className={fieldRows && fieldRows.rows.length > 0 ? "hidden" : "grid grid-cols-3 gap-2"}>
          {fieldPlayers.map(tile)}
          {fieldPlayers.length === 0 && <p className="col-span-3 text-sm text-zinc-400 text-center py-6">No starters set. Use Sub to put players on.</p>}
        </div>
        <p className="text-[12px] text-zinc-400 text-center leading-snug mt-3 px-2">Tap each player as the ball moves — passes count on their own. Double-tap a player when something happens. Ball out? Tap Dead ball.</p>
      </div>

      {/* Actions for whoever has the ball */}
      <div className="bg-ink-900 border-t border-line px-2.5 pt-2">
        {carrier ? (
          <>
            <div className="px-1 pb-1.5 text-[12px] font-semibold text-zinc-400">Brophy ball · <span className="text-zinc-200">{shortName(carrier.name)}</span></div>
            <div className="grid grid-cols-5 gap-1.5">
              <button onClick={() => shoot(carrier.id, "goal")} className={`press h-16 rounded-xl flex flex-col items-center justify-center gap-0.5 ${TONE.goal}`}><Goal className="w-5 h-5" aria-hidden="true" /><span className="font-display text-[19px]">Goal</span></button>
              <button onClick={() => shoot(carrier.id, "shot_on")} className={`${statBtn} ${TONE.good}`}>Shot on<br />target</button>
              <button onClick={() => shoot(carrier.id, "shot_off")} className={`${statBtn} ${TONE.plain}`}>Shot off<br />target</button>
              <button onClick={() => shoot(carrier.id, "shot_blocked")} className={`${statBtn} ${TONE.plain}`}>Shot<br />blocked</button>
              <button onClick={() => setWho(carrier)} className={`${statBtn} ${TONE.bad}`}>More<br />stats</button>
            </div>
          </>
        ) : oppHas ? (
          <>
            <div className="px-1 pb-1.5 text-[12px] font-semibold text-zinc-400 truncate">{oppName} ball</div>
            <div className="grid grid-cols-5 gap-1.5">
              <button onClick={oppShot} className={`${statBtn} ${TONE.plain}`}>Opp<br />shot</button>
              <button onClick={oppGoal} className={`${statBtn} font-bold ${OPP_FILL}`}>Opp<br />goal</button>
              <button onClick={save_} className={`${statBtn} ${TONE.good}`}>Save{keeper ? <><br />{shortName(keeper.name)}</> : ""}</button>
              <button onClick={() => add("opp_corner")} className={`${statBtn} ${TONE.plain}`}>Their<br />corner</button>
              <button onClick={() => setTheirOpen(true)} className={`${statBtn} ${TONE.bad}`}>Their<br />stats</button>
            </div>
          </>
        ) : looseOurs ? (
          <>
            <div className="px-1 pb-1.5 text-[12px] font-semibold text-zinc-400">Brophy ball · nobody on it — a shot asks who took it</div>
            <div className="grid grid-cols-4 gap-1.5">
              <button onClick={() => setPickFor({ shot: "goal" })} className={`press h-16 rounded-xl flex flex-col items-center justify-center gap-0.5 ${TONE.goal}`}><Goal className="w-5 h-5" aria-hidden="true" /><span className="font-display text-[19px]">Goal</span></button>
              <button onClick={() => setPickFor({ shot: "shot_on" })} className={`${statBtn} ${TONE.good}`}>Shot on<br />target</button>
              <button onClick={() => setPickFor({ shot: "shot_off" })} className={`${statBtn} ${TONE.plain}`}>Shot off<br />target</button>
              <button onClick={() => setPickFor({ shot: "shot_blocked" })} className={`${statBtn} ${TONE.plain}`}>Shot<br />blocked</button>
            </div>
          </>
        ) : (
          <p className="h-[88px] flex items-center justify-center text-[14px] text-zinc-400 text-center px-4">Tap the player on the ball (or {oppName})</p>
        )}
        <div className="grid grid-cols-3 gap-2 pt-2 pb-[calc(8px+env(safe-area-inset-bottom))]">
          <button onClick={undo} disabled={!events.length} className={`${toolBtn} bg-ink-700 border border-line-strong text-white active:bg-ink-600 disabled:opacity-40`}><Undo2 className="w-5 h-5" />Undo</button>
          <button onClick={() => setSubStep({})} className={`${toolBtn} bg-ink-800 border border-line text-zinc-100 active:bg-ink-700`}><ArrowLeftRight className="w-5 h-5" />Sub</button>
          <button onClick={() => setMoreOpen(true)} className={`${toolBtn} bg-ink-800 border border-line text-zinc-100 active:bg-ink-700`}><Flag className="w-5 h-5" />More</button>
        </div>
      </div>

      {who && (
        <Sheet title={who.name} onClose={() => setWho(null)}>
          <button onClick={() => hasBall(who)} className="press w-full h-16 rounded-xl bg-brand active:bg-brand-deep text-lg font-bold text-white mb-4 flex items-center justify-center gap-2"><CircleDot className="w-5 h-5" aria-hidden="true" />Has the ball</button>
          {[
            ["Attack", ["goal", "shot_on", "shot_off", "shot_blocked", "big_chance", "big_chance_missed", "assist", "key_pass", "cross", "foul_won", "offside"]],
            ["Defend", ["tackle", "interception", "clearance", "duel_won", "aerial_won", "save", "foul", "yellow", "red"]],
            ["Ball", ["won", "lost"]],
          ].map(([group, ids]) => (
            <div key={group} className="mb-3">
              <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">{group}</div>
              <div className="grid grid-cols-2 gap-2">
                {ids.map((id) => {
                  const a = PLAYER_ACTIONS.find((x) => x.id === id);
                  return (
                    <button key={id} onClick={() => pickAction(a)} className={`press h-16 rounded-xl leading-tight ${TONE[a.tone]} ${id === "goal" ? "col-span-2 flex items-center justify-center gap-2" : "text-[15px] font-semibold"}`}>{id === "goal" ? <><Goal className="w-6 h-6" aria-hidden="true" /><span className="font-display text-[26px]">Goal</span></> : a.label}</button>
                  );
                })}
              </div>
            </div>
          ))}
          <button onClick={() => { undo(); setWho(null); }} disabled={!events.length} className="press w-full h-14 rounded-xl bg-ink-700 border border-line-strong text-white flex items-center justify-center gap-2 text-[15px] font-semibold disabled:opacity-40"><Undo2 className="w-5 h-5" />Undo last tap</button>
        </Sheet>
      )}

      {theirOpen && (
        <Sheet title={game.opponent || "Opponent"} onClose={() => setTheirOpen(false)}>
          <button onClick={() => { give("them"); setTheirOpen(false); }} className={`press w-full h-16 rounded-xl text-lg font-bold mb-4 flex items-center justify-center gap-2 ${OPP_FILL}`}><CircleDot className="w-5 h-5" aria-hidden="true" />They have the ball</button>
          {[
            ["Attack", [["opp_goal", "Goal"], ["opp_shot", "Shot"], ["opp_big_chance", "Big chance"], ["opp_key_pass", "Key pass"], ["opp_cross", "Cross"], ["opp_corner", "Corner"], ["opp_offside", "Offside"]]],
            ["Defend", [["opp_save", "Keeper save"], ["opp_foul", "Foul"], ["opp_yellow", "Yellow card"], ["opp_red", "Red card"]]],
            ["Ball", [["opp_pass", "Pass"], ["opp_won", "Won the ball"], ["opp_lost", "Lost the ball"]]],
          ].map(([group, items]) => (
            <div key={group} className="mb-3">
              <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">{group}</div>
              <div className="grid grid-cols-2 gap-2">
                {items.map(([type, label]) => (
                  <button key={type} onClick={() => {
                    setTheirOpen(false);
                    if (type === "opp_goal") { oppGoal(); return; }
                    if (type === "opp_shot") { oppShot(); return; }
                    add(type);
                    toast(`${game.opponent || "Opponent"}: ${label}`, "success");
                  }} className={`press h-16 rounded-xl leading-tight ${type === "opp_goal" ? `col-span-2 font-display text-[26px] ${OPP_FILL}` : `text-[15px] font-semibold ${type === "opp_yellow" ? TONE.yellow : type === "opp_red" ? TONE.red : TONE.plain}`}`}>{label}</button>
                ))}
              </div>
            </div>
          ))}
          <p className="text-[12px] text-zinc-400 leading-snug mb-3">Keeper save means their keeper saved our shot on target. Possession is still just the ball-owner tap.</p>
          <button onClick={() => { undo(); setTheirOpen(false); }} disabled={!events.length} className="press w-full h-14 rounded-xl bg-ink-700 border border-line-strong text-white flex items-center justify-center gap-2 text-[15px] font-semibold disabled:opacity-40"><Undo2 className="w-5 h-5" />Undo last tap</button>
        </Sheet>
      )}

      {spotFor && (
        <Sheet title={`Where was the ${spotFor.type === "goal" ? "goal" : "shot"} from?`} onClose={() => placeShot(null)}>
          <HalfPitch onTap={placeShot} />
          <button onClick={() => placeShot(null)} className="press w-full h-12 mt-3 rounded-xl text-[15px] font-semibold text-zinc-200 bg-ink-800 border border-line">Skip</button>
        </Sheet>
      )}

      {assistFor && (
        <Sheet title="Goal — assist by?" onClose={() => pickAssist(null)}>
          <HowChips value={assistFor.how} onChange={(how) => setAssistFor({ ...assistFor, how })} />
          {assistFor.passer && playerById[assistFor.passer] && (
            <button onClick={() => pickAssist(assistFor.passer)} className="press w-full h-14 mb-3 rounded-xl bg-brand active:bg-brand-deep text-white font-bold flex items-center justify-center gap-2">
              <Face p={playerById[assistFor.passer]} size={30} /> {shortName(playerById[assistFor.passer].name)} <span className="font-semibold text-white/80 text-xs">passed it</span>
            </button>
          )}
          <div className="grid grid-cols-3 gap-2">
            {fieldPlayers.filter((p) => p.id !== assistFor.scorer && p.id !== assistFor.passer).map((p) => (
              <button key={p.id} onClick={() => pickAssist(p.id)} className="press rounded-2xl border border-line bg-ink-850 py-2.5 flex flex-col items-center gap-1 active:bg-ink-700">
                <Face p={p} size={34} /><span className="text-[13px] font-semibold text-zinc-100 text-center leading-tight">{shortName(p.name)}</span>
              </button>
            ))}
          </div>
          <button onClick={() => pickAssist(null)} className="press w-full h-12 mt-3 rounded-xl text-[15px] font-semibold text-zinc-200 bg-ink-800 border border-line">No assist</button>
        </Sheet>
      )}

      {pickFor && (
        <Sheet title={pickFor === "save" ? "Who made the save?" : pickFor.shot ? `${ACTION_LABEL[pickFor.shot]} — who took it?` : "Stat for which player?"} onClose={() => setPickFor(false)}>
          <ByPosition list={fieldPlayers} players={players}>
            {(p) => (
              <button key={p.id} onClick={() => {
                setPickFor(false);
                if (pickFor === "save") { setOppSpot({ type: "save", uid: p.id }); return; }
                if (pickFor.shot) { shoot(p.id, pickFor.shot); return; }
                setWho(p);
              }} className="press rounded-2xl border border-line bg-ink-850 py-2.5 flex flex-col items-center gap-1 active:bg-ink-700">
                <Face p={p} size={34} /><span className="text-[13px] font-semibold text-zinc-100 text-center leading-tight">{shortName(p.name)}</span>
              </button>
            )}
          </ByPosition>
        </Sheet>
      )}

      {subStep && (
        <Sheet title={subStep.out === "__none__" ? "Who's coming on?" : subStep.out ? `Who's coming on for ${shortName(playerById[subStep.out]?.name)}?` : "Who's coming off?"} onClose={() => setSubStep(null)}>
          <ByPosition list={subStep.out ? bench : fieldPlayers} players={players}>
            {(p) => (
              <button key={p.id} onClick={() => {
                if (!subStep.out) { setSubStep({ out: p.id }); return; }
                startSubs([{ outUid: subStep.out, inUid: p.id }]);
                setSubStep(null);
              }} className="press rounded-2xl border border-line bg-ink-850 py-2.5 flex flex-col items-center gap-1 active:bg-ink-700">
                <Face p={p} size={34} /><span className="text-[13px] font-semibold text-zinc-100 text-center leading-tight">{shortName(p.name)}</span>
              </button>
            )}
          </ByPosition>
          {!subStep.out && (
            <button onClick={() => { setSubStep(null); setMassSub({ off: [], on: [] }); }} className="press w-full h-12 mt-3 rounded-xl text-[15px] font-semibold text-white bg-ink-800 border border-line-strong">Several subs at once</button>
          )}
          {!subStep.out && bench.length > 0 && fieldPlayers.length < 11 && (
            <button onClick={() => setSubStep({ out: "__none__" })} className="press w-full h-12 mt-2 rounded-xl text-[15px] font-semibold text-zinc-200 bg-ink-800 border border-line">Just add a player (no one off)</button>
          )}
        </Sheet>
      )}

      {massSub && (() => {
        const { off, on } = massSub;
        const toggle = (key, id) => setMassSub((m) => ({ ...m, [key]: m[key].includes(id) ? m[key].filter((x) => x !== id) : [...m[key], id] }));
        // Ons may exceed offs only to fill empty spots (never more than 11).
        const room = Math.max(0, 11 - fieldPlayers.length);
        const ok = on.length > 0 && on.length >= off.length && on.length - off.length <= room;
        const tile = (p, key, n) => {
          const sel = n > 0;
          return (
            <button key={p.id} onClick={() => toggle(key, p.id)} className={`press relative rounded-2xl border py-2.5 flex flex-col items-center gap-1 ${sel ? (key === "off" ? "border-transparent bg-zinc-200 text-ink-950" : "border-transparent bg-brand text-white") : "border-line bg-ink-850 text-zinc-100"}`}>
              {sel && <span className="absolute top-1 right-2 font-display text-[15px] tabular-nums">{n}</span>}
              <Face p={p} size={30} /><span className="text-[12px] font-semibold text-center leading-tight">{shortName(p.name)}</span>
            </button>
          );
        };
        const confirmSubs = () => {
          startSubs(on.map((inUid, i) => ({ outUid: off[i] || "__none__", inUid })));
          setMassSub(null);
        };
        return (
          <Sheet title="Several subs at once" onClose={() => setMassSub(null)}>
            <p className="text-[13px] text-zinc-400 leading-snug mb-3">Tap everyone coming <b className="text-zinc-200">off</b>, then everyone coming <b className="text-zinc-200">on</b>. They're paired in the order you tap (1 for 1, 2 for 2…).</p>
            <div className="text-[13px] font-semibold text-zinc-300 mb-1.5">Coming off · <span className="tabular-nums">{off.length}</span></div>
            <ByPosition list={fieldPlayers} players={players}>{(p) => tile(p, "off", off.indexOf(p.id) + 1)}</ByPosition>
            <div className="text-[13px] font-semibold text-brand-text mt-4 mb-1.5">Coming on · <span className="tabular-nums">{on.length}</span></div>
            <ByPosition list={bench} players={players}>{(p) => tile(p, "on", on.indexOf(p.id) + 1)}</ByPosition>
            {on.length > 0 && on.length < off.length && <p className="text-[12px] text-amber-300 font-semibold mt-2">Pick {off.length - on.length} more coming on.</p>}
            {on.length - off.length > room && <p className="text-[12px] text-amber-300 font-semibold mt-2">That would put more than 11 on the field — pick who's coming off.</p>}
            <button onClick={confirmSubs} disabled={!ok} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-40">
              {ok ? (hasSpots ? "Next: positions" : `Make ${on.length} sub${on.length === 1 ? "" : "s"}`) : "Pick players"}
            </button>
          </Sheet>
        );
      })()}

      {oppSpot && (
        <Sheet title={oppSpot.type === "opp_goal" ? `Goal for ${game.opponent || "the opponent"}` : oppSpot.type === "save" ? "Save — where did they shoot from?" : "Where did they shoot from?"} onClose={() => setOppSpot(null)}>
          {oppSpot.type === "opp_goal" && <HowChips value={oppSpot.how} onChange={(how) => setOppSpot({ ...oppSpot, how })} own />}
          <p className="text-[13px] text-zinc-400 text-center mb-2">Tap where the shot came from (the goal at the top is ours).</p>
          <HalfPitch onTap={placeOpp} />
          <button onClick={() => placeOpp(null)} className="press w-full h-12 mt-3 rounded-xl text-[15px] font-semibold text-zinc-200 bg-ink-800 border border-line">{oppSpot.type === "opp_goal" ? "Record the goal without a spot" : "Skip the spot"}</button>
        </Sheet>
      )}
      {endOpen && (
        <Sheet title={`End of ${periodName(half).toLowerCase()} · ${sc.us}–${sc.them}`} onClose={() => setEndOpen(false)}>
          <div className="space-y-2">
            <button onClick={() => { setEndOpen(false); finish(); }} className="press w-full h-14 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold">Final whistle — end the game</button>
            {half < 4 && <button onClick={() => nextPeriod(periodName(half + 1))} className="press w-full h-14 rounded-xl bg-ink-800 border border-line-strong text-white text-[15px] font-semibold">{half === 2 ? "Go to overtime" : "2nd overtime period"}</button>}
            <button onClick={startShootout} className="press w-full h-14 rounded-xl bg-ink-800 border border-line-strong text-white text-[15px] font-semibold">Penalty shootout</button>
          </div>
        </Sheet>
      )}
      {shootOpen && (
        <Sheet title="Penalty shootout" onClose={() => setShootOpen(false)}>
          <div className="text-center font-display text-[44px] tabular-nums text-white mb-1">Brophy {pens?.us ?? 0}<span className="text-zinc-500 mx-1"> – </span>{pens?.them ?? 0} {abbr(game.opponent)}</div>
          <p className="text-[13px] text-zinc-400 text-center mb-3">{kicks.length ? `${kicks.length} kick${kicks.length === 1 ? "" : "s"} taken` : "Tap each kick as it's taken."} The match score stays {sc.us}–{sc.them}.</p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => kick("us", true)} className={`press h-16 rounded-xl text-[15px] font-bold ${TONE.goal}`}>Brophy scored</button>
            <button onClick={() => kick("them", true)} className={`press h-16 rounded-xl text-[15px] font-bold ${OPP_FILL}`}>{abbr(game.opponent)} scored</button>
            <button onClick={() => kick("us", false)} className={`press h-14 rounded-xl text-[15px] font-semibold ${TONE.plain}`}>Brophy missed</button>
            <button onClick={() => kick("them", false)} className={`press h-14 rounded-xl text-[15px] font-semibold ${TONE.plain}`}>{abbr(game.opponent)} missed</button>
          </div>
          <div className="flex flex-wrap gap-1 justify-center mt-3 min-h-[20px]">{kicks.map((k, i) => <span key={i} className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${k.s === "us" ? "bg-brand/25 text-brand-text" : "bg-ink-800 border border-line text-zinc-200"}`}>{k.s === "us" ? "BRO" : abbr(game.opponent)} {k.ok ? "✓" : "✗"}</span>)}</div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button onClick={undoKick} disabled={!kicks.length} className="press h-14 rounded-xl bg-ink-700 border border-line-strong text-[15px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-40"><Undo2 className="w-5 h-5" />Undo last kick</button>
            <button onClick={() => { setShootOpen(false); finish(); }} className="press h-14 rounded-xl bg-brand active:bg-brand-deep text-white text-[15px] font-bold">End the game</button>
          </div>
        </Sheet>
      )}
      {placeSubs && <PlaceSubsSheet game={game} events={events} pairs={placeSubs} playerById={playerById} onClose={() => setPlaceSubs(null)} onConfirm={(assign) => { makeSubs(placeSubs, assign); setPlaceSubs(null); }} />}
      {startersOpen && <EditStartersSheet game={game} players={players} onClose={() => setStartersOpen(false)} />}
      {formationOpen && <FormationSheet game={game} events={events} players={players} playerById={playerById} onClose={() => setFormationOpen(false)} />}
      {moreOpen && (
        <Sheet title="More" onClose={() => setMoreOpen(false)}>
          <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Stats</div>
          <div className="grid grid-cols-2 gap-2 mb-5">
            <button onClick={() => { setMoreOpen(false); setPickFor("stat"); }} className={`${moreBtn} col-span-2 bg-brand/20 border-brand/60 text-white`}>Stat for any player (foul, card, save…)</button>
            <button onClick={() => { add("corner"); setMoreOpen(false); }} className={moreBtn}>Our corner</button>
            <button onClick={() => { add("opp_corner"); setMoreOpen(false); }} className={moreBtn}>Their corner</button>
            <div className="col-span-2 grid grid-cols-3 gap-2">
              <button onClick={() => { add("opp_foul"); setMoreOpen(false); toast(`${game.opponent || "Opponent"} foul`, "success"); }} className={moreBtn}>Their foul</button>
              <button onClick={() => { add("opp_yellow"); setMoreOpen(false); toast(`${game.opponent || "Opponent"} yellow card`, "success"); }} className={`press h-14 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 ${TONE.yellow}`}><span className="w-3 h-4 rounded-[3px] bg-yellow-400" aria-hidden="true" />Their yellow</button>
              <button onClick={() => { add("opp_red"); setMoreOpen(false); toast(`${game.opponent || "Opponent"} red card`, "success"); }} className={`press h-14 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 ${TONE.red}`}><span className="w-3 h-4 rounded-[3px] bg-red-500" aria-hidden="true" />Their red</button>
            </div>
            <button onClick={() => { oppShot(); setMoreOpen(false); }} className={`${moreBtn} flex-col leading-tight`}>Opponent shot<span className="block text-[12px] font-normal text-zinc-400">missed or blocked (a Save counts itself)</span></button>
            <button onClick={() => { setMoreOpen(false); oppGoal(); }} className={`press h-14 rounded-xl text-[15px] font-bold ${OPP_FILL}`}>Opponent goal</button>
            <button onClick={ownGoalForUs} className={`${moreBtn} flex-col leading-tight`}>Own goal by them<span className="block text-[12px] font-normal text-zinc-400">counts for Brophy</span></button>
            <button onClick={() => { setMoreOpen(false); setShootOpen(true); }} className={moreBtn}>Penalty shootout</button>
          </div>
          <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Game</div>
          <div className="grid grid-cols-2 gap-2 mb-5">
            <button onClick={toggleDetail} aria-pressed={detail} className={`${moreBtn} col-span-2 justify-between text-left px-4`}>
              <span className="flex flex-col leading-tight">Ask for shot spot and assist<span className="block text-[12px] font-normal text-zinc-400">{detail ? "On — after each shot you tap where, how and the assist" : "Off — a shot is one tap; add spots later"}</span></span>
              <span className={`shrink-0 h-7 px-3 rounded-full text-[13px] font-bold flex items-center ${detail ? "bg-brand text-white" : "bg-ink-700 text-zinc-300"}`}>{detail ? "On" : "Off"}</span>
            </button>
            <button onClick={setClock} className={moreBtn}>Set the clock</button>
            {half > 1 ? <button onClick={backToFirstHalf} className={moreBtn}>Back to {periodName(half - 1).toLowerCase()}</button> : <span />}
            <button onClick={() => { setMoreOpen(false); setStartersOpen(true); }} className={moreBtn}>Fix the starting 11</button>
            <button onClick={() => { setMoreOpen(false); setFormationOpen(true); }} className={moreBtn}>Formation & positions</button>
            {game.shareId && <button onClick={() => { setMoreOpen(false); shareGamecast(game); }} className={`${moreBtn} col-span-2`}><Share2 className="w-[18px] h-[18px] text-zinc-400" />Share the gamecast link</button>}
          </div>
          <div className="text-[13px] font-semibold text-zinc-400 mb-0.5">Every tap, newest first</div>
          <EventFeed events={events} playerById={playerById} canDelete people={players} />
        </Sheet>
      )}
    </div>
  );
}

// ─── Event list (newest first) ─────────────────────────────────────────────
// Tap a row (when you can edit) to put the stat on a different player.
const EDITABLE_PLAYER_STAT = new Set(["goal", "shot_on", "shot_off", "shot_blocked", "big_chance", "big_chance_missed", "cross", "foul_won", "offside", "assist", "key_pass", "won", "lost", "tackle", "interception", "clearance", "duel_won", "aerial_won", "save", "foul", "yellow", "red"]);
function EventFeed({ events, playerById, canDelete, people = [] }) {
  const [fixing, setFixing] = useState(null);
  const list = [...events].filter((e) => e.type !== "shape").sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (!list.length) return <p className="text-sm text-zinc-400 text-center py-4">Nothing recorded yet. Tap a player to start.</p>;
  // fixing = the event; field = "uid" (who did it / passed it) or "toUid"
  // (who received a pass).
  const reassign = async (field, uid) => {
    const e = fixing;
    setFixing(null);
    if (e.type === "pass" && uid === (field === "uid" ? e.toUid : e.uid)) { toast("A pass needs two different players."); return; }
    try {
      await updateDoc(doc(db, "gameEvents", e.id), { [field]: uid });
      toast(e.type === "pass" ? `Pass ${field === "uid" ? "by" : "to"} ${shortName(playerById[uid]?.name)}` : `${ACTION_LABEL[e.type]} → ${shortName(playerById[uid]?.name)}`, "success");
    } catch (err) { toast("Couldn't change — " + (err?.message || "")); }
  };
  const canFix = (e) => canDelete && people.length > 0 && (EDITABLE_PLAYER_STAT.has(e.type) || e.type === "pass");
  const del = async (e) => {
    if (!confirm(`Delete "${ACTION_LABEL[e.type] || e.type}"?`)) return;
    // Deleting a goal also deletes its assist (logged right after it).
    const assist = e.type === "goal" ? events.find((x) => x.type === "assist" && (x.ts || 0) === (e.ts || 0) + 1) : null;
    try { await Promise.all([e, assist].filter(Boolean).map((x) => deleteDoc(doc(db, "gameEvents", x.id)))); } catch (err) { toast("Couldn't delete — " + (err?.message || "")); }
  };
  return (
    <>
    <ul className="divide-y divide-line">
      {list.map((e) => {
        const who = e.type === "sub"
          ? `${shortName(playerById[e.inUid]?.name) || "?"} on${e.outUid && e.outUid !== "__none__" ? ` for ${shortName(playerById[e.outUid]?.name) || "?"}` : ""}`
          : e.type === "pass" ? `${shortName(playerById[e.uid]?.name) || "?"} → ${shortName(playerById[e.toUid]?.name) || "?"}`
            : (playerById[e.uid] ? shortName(playerById[e.uid].name) : "");
        return (
          <li key={e.id} className="flex items-center gap-2 py-1.5">
            <span className="w-10 text-[13px] font-semibold text-zinc-400 tabular-nums">{minuteOf(e.ms || 0)}′</span>
            <button type="button" disabled={!canFix(e)} onClick={() => setFixing(e)} className="flex-1 min-w-0 min-h-11 text-left text-[15px] text-zinc-100 disabled:cursor-default"><span className="font-semibold">{ACTION_LABEL[e.type] || e.type}</span>{who ? <span className={canFix(e) ? "text-zinc-300 underline decoration-dotted decoration-zinc-500 underline-offset-2" : "text-zinc-400"}> · {who}</span> : null}</button>
            {canDelete && <button onClick={() => del(e)} aria-label={`Delete ${ACTION_LABEL[e.type] || e.type}`} className="press w-11 h-11 rounded-full flex items-center justify-center text-zinc-400 active:bg-ink-700 active:text-red-400"><Trash2 className="w-[18px] h-[18px]" /></button>}
          </li>
        );
      })}
    </ul>
      {fixing && (
        <Sheet title={fixing.type === "pass" ? "Fix this pass" : `${ACTION_LABEL[fixing.type]} — who was it?`} onClose={() => setFixing(null)}>
          {(fixing.type === "pass" ? [["uid", "Passed by"], ["toUid", "Passed to"]] : [["uid", null]]).map(([field, label]) => (
            <div key={field} className={label ? "mb-3" : ""}>
              {label && <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">{label}</div>}
              <div className="grid grid-cols-3 gap-2">
                {people.map((p) => {
                  const cur = p.id === fixing[field];
                  return (
                    <button key={p.id} onClick={() => reassign(field, p.id)} className={`press rounded-2xl border py-2.5 flex flex-col items-center gap-1 ${cur ? "border-transparent bg-brand text-white" : "border-line bg-ink-850 text-zinc-100 active:bg-ink-700"}`}>
                      <Face p={p} size={30} /><span className="text-[13px] font-semibold text-center leading-tight">{shortName(p.name)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}

// ─── Stats table ───────────────────────────────────────────────────────────
const COLS = [
  ["games", "GP"], ["minutes", "Min"], ["goal", "G"], ["assist", "A"], ["shots", "Sh"], ["shot_on", "SOT"],
  ["pass", "Pas"], ["key_pass", "KP"], ["won", "Won"], ["lost", "Lost"],
  ["tackle", "Tkl"], ["interception", "Int"], ["clearance", "Clr"], ["duel_won", "Duel"], ["aerial_won", "Aer"],
  ["save", "Sv"], ["foul", "Fls"], ["yellow", "YC"],
];
export function StatsTable({ lines, playerById, season = false, highlightUid = null, print = false, onPick, ratings = null }) {
  const [sort, setSort] = useState("goal");
  const cols = season ? COLS : COLS.filter(([k]) => k !== "games");
  const val = (r, k) => (k === "rating" ? ratings?.[r.uid]?.rating ?? -1 : r.l[k]);
  const rows = Object.entries(lines)
    .map(([uid, l]) => ({ uid, p: playerById[uid], l }))
    .filter((r) => r.p)
    .sort((a, b) => (val(b, sort) - val(a, sort)) || String(a.p.name).localeCompare(String(b.p.name)));
  if (!rows.length) return <p className={`text-sm text-center py-4 ${print ? "text-slate-500" : "text-zinc-400"}`}>No player stats yet.</p>;
  // print = the white PDF sheet: light colors, no sticky column.
  const me = (uid) => uid === highlightUid;
  const sortBtn = (k, label) => (print ? label : <button onClick={() => setSort(k)} className={`min-h-11 px-1 ${sort === k ? "text-white underline decoration-brand-bright decoration-2 underline-offset-4" : ""}`}>{label}</button>);
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[14px] tabular-nums">
        <thead>
          <tr className={`text-[12px] ${print ? "text-slate-500" : "text-zinc-400"}`}>
            <th className={`text-left font-semibold py-1 pl-1 ${print ? "bg-white" : "sticky left-0 bg-ink-850"}`}>Player</th>
            {ratings && <th className="font-semibold px-1 py-1">{sortBtn("rating", "Rtg")}</th>}
            {cols.map(([k, label]) => <th key={k} className="font-semibold px-1 py-1">{sortBtn(k, label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ uid, p, l }) => (
            <tr key={uid} className={`border-t ${print ? "border-slate-100" : "border-line"} ${me(uid) ? (print ? "bg-yellow-50" : "bg-yellow-500/15") : ""}`}>
              <td onClick={onPick ? () => onPick(uid) : undefined} className={`py-2 pl-1 pr-2 font-semibold whitespace-nowrap ${print ? "text-slate-900" : onPick ? "text-white underline decoration-zinc-600 underline-offset-2 cursor-pointer" : "text-zinc-100"} ${print ? "" : "sticky left-0"} ${me(uid) ? (print ? "bg-yellow-50" : "bg-[#2a2510]") : print ? "bg-white" : "bg-ink-850"}`}>{print ? p.name : shortName(p.name)}{me(uid) ? <span className={`ml-1.5 text-[11px] font-bold ${print ? "text-yellow-800" : "text-yellow-300"}`}>You</span> : null}</td>
              {ratings && <td className="text-center px-1 py-1"><RatingChip rating={ratings[uid]?.rating} /></td>}
              {cols.map(([k]) => <td key={k} className={`text-center px-1.5 ${l[k] ? (print ? "text-slate-900" : "text-white") : print ? "text-slate-400" : "text-zinc-500"}`}>{l[k]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// FotMob-style stat row: Brophy left, label in the middle, opponent right.
// Whoever leads gets their value in a filled pill (Brophy red / light grey),
// and a split bar underneath shows the share: red for Brophy, light grey for
// the opponent. them = null: not logged for the opponent, shown as a dash.
const StatRow = ({ label, us, them, pct = false, lowerBetter = false, seasonAvg = null }) => {
  const fmt = (v) => (v == null ? "–" : pct ? `${v}%` : v);
  const avgDiff = seasonAvg != null && seasonAvg > 0 && us != null ? Math.round((us - seasonAvg) * 10) / 10 : null;
  const avgGood = avgDiff != null && avgDiff !== 0 && (lowerBetter ? avgDiff < 0 : avgDiff > 0);
  const both = us != null && them != null;
  const usLead = both && us !== them && (lowerBetter ? us < them : us > them);
  const themLead = both && us !== them && !usLead;
  const total = both ? Number(us) + Number(them) : 0;
  const usShare = total > 0 ? Number(us) / total : null;
  const pill = "inline-flex min-w-[44px] justify-center px-2.5 py-1 rounded-full text-[15px] font-bold tabular-nums";
  return (
    <div className="py-3">
      <div className="flex items-center gap-2">
        <span className="w-[76px] shrink-0">
          <span className={usLead ? `${pill} bg-brand text-white` : `${pill} text-zinc-100`}>{fmt(us)}</span>
        </span>
        <span className="flex-1 text-center text-[14px] text-zinc-300 leading-tight">{label}</span>
        <span className="w-[76px] shrink-0 text-right">
          <span className={themLead ? `${pill} bg-zinc-200 text-ink-950` : `${pill} text-zinc-100`}>{fmt(them)}</span>
        </span>
      </div>
      {usShare != null && (
        <div className="flex gap-1 mt-2" aria-hidden="true">
          <div className="flex-1 h-1.5 rounded-full bg-ink-700 overflow-hidden flex justify-end"><div className="h-full rounded-full bg-brand-bright" style={{ width: `${usShare * 100}%` }} /></div>
          <div className="flex-1 h-1.5 rounded-full bg-ink-700 overflow-hidden"><div className="h-full rounded-full bg-zinc-200" style={{ width: `${(1 - usShare) * 100}%` }} /></div>
        </div>
      )}
      {avgDiff != null && (
        <span className={`block mt-1 text-[12px] font-semibold tabular-nums ${avgDiff === 0 ? "text-zinc-500" : avgGood ? "text-emerald-400" : "text-red-400"}`} title={`Season average ${seasonAvg}${pct ? "%" : ""}`}>
          {avgDiff > 0 ? "▲" : avgDiff < 0 ? "▼" : "="} avg {seasonAvg}{pct ? "%" : ""}
        </span>
      )}
    </div>
  );
};

// Ball possession, FotMob style: one bar split between the two teams.
const PossessionBar = ({ us, label = "Ball possession" }) => (
  <div className="py-3">
    <div className="text-center text-[14px] text-zinc-300 mb-2">{label}</div>
    <div className="flex h-9 rounded-full overflow-hidden font-display text-[20px] tabular-nums">
      <div className="flex items-center pl-3.5 bg-brand text-white" style={{ width: `${Math.min(88, Math.max(us, 12))}%` }}>{us}%</div>
      <div className="flex-1 flex items-center justify-end pr-3.5 bg-zinc-200 text-ink-950">{100 - us}%</div>
    </div>
  </div>
);

// Team rating chip, FotMob colors: green is a big game, yellow is steady,
// red is a rough one. Our own formula (lib/gameAnalytics playerRatings).
export const RatingChip = ({ rating }) => {
  if (rating == null) return <span className="text-zinc-500">–</span>;
  const style = rating >= 7.5 ? { backgroundColor: "#15803d" }
    : rating >= 6.5 ? { backgroundColor: "#4d7c0f" }
    : rating >= 5.5 ? { backgroundColor: "#eab308", color: "#1c1003" }
    : { backgroundColor: "#dc2626" };
  return <span className="font-display inline-block min-w-[40px] px-1.5 pt-1 pb-0.5 rounded-md text-white text-[16px] tabular-nums text-center" style={style}>{rating.toFixed(1)}</span>;
};

// Momentum: one bar per minute, Brophy pressure up in red, opponent
// pressure down in slate, goals marked. Built from the timed taps.
export function MomentumCard({ game, events, opponent, half = 0 }) {
  const m = momentum(game, events);
  if (!m) return null;
  const shown = half === 1 ? m.minutes.filter((x) => x.minute <= HALF_MIN)
    : half === 2 ? m.minutes.filter((x) => x.minute > HALF_MIN) : m.minutes;
  if (shown.length < 3) return null;
  const firstMin = shown[0].minute;
  const lastMin = shown[shown.length - 1].minute;
  const W = 640; const H = 150; const mid = H / 2;
  const bw = W / shown.length;
  const halfX = ((HALF_MIN - firstMin + 1) / shown.length) * W;
  return (
    <div className="bg-ink-850 rounded-2xl border border-line p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-display text-[20px] text-white">Momentum</h4>
        <span className="text-[12px] text-zinc-400 truncate"><span className="text-brand-text font-semibold">Brophy</span> up · {opponent || "Opponent"} down</span>
      </div>
      <p className="text-[12px] text-zinc-400 mt-1">
        {m.possessionOnly
          ? "Pressure by minute from possession taps. Log shots and chances and this gets sharper."
          : "Pressure by minute. Goals, shots and big chances move it most."}
      </p>
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full mt-2" role="img" aria-label="Momentum graph by minute">
        <line x1="0" y1={mid} x2={W} y2={mid} stroke="rgba(255,255,255,.25)" strokeWidth="1.5" />
        {!half && m.totalMin > HALF_MIN && <line x1={halfX} y1="4" x2={halfX} y2={H - 4} stroke="rgba(255,255,255,.18)" strokeWidth="1.5" strokeDasharray="4 4" />}
        {shown.map(({ minute, value }, i) => {
          const h = Math.max(1.5, Math.sqrt(Math.abs(value) / m.max) * (mid - 8)); // sqrt so goal spikes do not flatten the rest
          return (
            <rect key={minute} x={i * bw + bw * 0.15} width={Math.max(1, bw * 0.7)}
              y={value >= 0 ? mid - h : mid} height={h} rx="1"
              fill={value >= 0 ? "#e0202f" : "#d4d4d8"} opacity={Math.abs(value) < 0.05 ? 0.25 : 1} />
          );
        })}
        {m.goals.filter((g) => g.minute >= firstMin && g.minute <= lastMin).map((g, i) => {
          const x = (g.minute - firstMin + 0.5) * bw;
          return (
            <g key={i}>
              <circle cx={x} cy={g.side === "us" ? 12 : H - 12} r="8" fill={g.side === "us" ? "#e0202f" : "#e4e4e7"} stroke="#070708" strokeWidth="2" />
              <text x={x} y={g.side === "us" ? 16 : H - 8} textAnchor="middle" fontSize="10" fontWeight="800" fill={g.side === "us" ? "#fff" : "#070708"}>G</text>
            </g>
          );
        })}
        {[firstMin, ...(!half && m.totalMin > HALF_MIN ? [HALF_MIN] : []), lastMin].filter((v, i, a) => a.indexOf(v) === i).map((min) => (
          <text key={min} x={Math.min(W - 14, Math.max(10, (min - firstMin + 0.5) * bw))} y={H + 16} textAnchor="middle" fontSize="12" fontWeight="600" fill="#a1a1aa">{min}′</text>
        ))}
      </svg>
    </div>
  );
}

// Match stats set up like FotMob: Top stats first, then grouped sections.
// Half toggle re-slices every section and the momentum graph. Season
// averages (from other finished games) show next to our number in the
// full-game view only, since a half is not comparable to a full game.
export function MatchStats({ game, events, opponent, seasonOthers = [] }) {
  const [half, setHalf] = useState(0);
  const sliced = useMemo(() => eventsForHalf(events, half), [events, half]);
  const sections = statSections(game, sliced, undefined, { half });
  const averages = useMemo(
    () => (half === 0 ? seasonRowAverages(seasonOthers) : {}),
    [seasonOthers, half],
  );
  const hasSeason = Object.keys(averages).length > 0;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-xl bg-ink-850 border border-line p-1" role="tablist" aria-label="Half">
          {[[0, "Full"], [1, "1st half"], [2, "2nd half"]].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={half === id} onClick={() => setHalf(id)}
              className={`px-3.5 h-10 rounded-lg text-[14px] font-semibold ${half === id ? "bg-ink-700 text-white" : "text-zinc-400"}`}>{label}</button>
          ))}
        </div>
        {hasSeason && <span className="text-[12px] text-zinc-400 text-right">▲▼ vs season avg</span>}
      </div>
      {sections.map((sec, i) => (
        <div key={sec.title} className="space-y-4">
        {i === 1 && <MomentumCard game={game} events={events} opponent={opponent} half={half} />}
        <div className="bg-ink-850 rounded-2xl border border-line px-4 pt-4 pb-1">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="font-display text-[20px] text-white">{sec.title}</h4>
            {sec.title === "Top stats" && (
              <span className="text-[12px] text-zinc-400 truncate"><span className="text-brand-text font-semibold">Brophy</span> · {opponent || "Opponent"}</span>
            )}
          </div>
          {sec.note && <p className="text-[12px] text-zinc-400 mt-1">{sec.note}</p>}
          <div className="divide-y divide-line">
            {sec.rows.map((r) => (r.pct && r.label === "Ball possession" && r.us != null
              ? <PossessionBar key={r.label} us={r.us} />
              : <StatRow key={r.label} {...r} seasonAvg={averages[`${sec.title}|${r.label}`] ?? null} />))}
          </div>
        </div>
        </div>
      ))}
      {sections.length === 1 && <MomentumCard game={game} events={events} opponent={opponent} half={half} />}
    </div>
  );
}

// Top performers strip under the score: the story of the game in seconds.
export function TopPerformersStrip({ game, events, playerById, ratings }) {
  const top = topPerformers(game, events, ratings);
  const cards = top.filter((c) => playerById[c.uid]);
  if (!cards.length) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Top performers">
      {cards.map((c) => (
        <div key={c.kind} className="relative overflow-hidden bg-ink-850 rounded-2xl border border-line px-3 pt-3 pb-2.5 text-center">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-brand-bright" />
          <div className="text-[12px] text-zinc-400">{c.label}</div>
          <div className="font-display text-[34px] tabular-nums text-white mt-1">{c.value}</div>
          <div className="text-[13px] font-semibold text-zinc-100 truncate mt-1">{shortName(playerById[c.uid].name)}</div>
        </div>
      ))}
    </div>
  );
}

// Danger zones: where shots came from, left / center / right and inside
// or outside the box, for both teams. Darker means more shots.
const DangerGrid = ({ title, dz, base, ink = "#fff" }) => {
  const max = Math.max(1, ...Object.values(dz.grid.inside), ...Object.values(dz.grid.outside));
  // Empty cells use classes (dark on screen, light on the printed sheet).
  const heat = (n) => (n === 0 ? undefined : { backgroundColor: base, opacity: 0.3 + 0.7 * (n / max), color: ink });
  return (
    <div className="flex-1 min-w-0">
      <div className="text-[13px] font-semibold text-zinc-200 text-center mb-1.5 truncate [#print-sheet_&]:text-slate-700">{title}</div>
      <div className="grid grid-cols-3 gap-1" aria-label={`${title} shot zones`}>
        {["inside", "outside"].map((row) => ["left", "center", "right"].map((col) => (
          <div key={`${row}-${col}`} className={`rounded-lg py-2 text-center font-display text-[18px] tabular-nums ${dz.grid[row][col] ? "" : "bg-ink-800 text-zinc-600 [#print-sheet_&]:bg-slate-100 [#print-sheet_&]:text-slate-400"}`} style={heat(dz.grid[row][col])}>
            {dz.grid[row][col] || "·"}
          </div>
        )))}
      </div>
      <div className="flex justify-between text-[11px] text-zinc-400 mt-1 px-0.5 [#print-sheet_&]:text-slate-500"><span>Left</span><span>Center</span><span>Right</span></div>
    </div>
  );
};

export function DangerZonesCard({ game, events }) {
  const ours = dangerZones(events.filter((e) => isShot(e.type) && e.x != null));
  const theirs = dangerZones(oppShotMarks(events));
  if (!ours.mapped && !theirs.mapped) return null;
  return (
    <div className="bg-ink-850 rounded-2xl border border-line p-4 [#print-sheet_&]:bg-white [#print-sheet_&]:border-slate-200">
      <h4 className="font-display text-[20px] text-white [#print-sheet_&]:text-slate-900">Danger zones</h4>
      <p className="text-[12px] text-zinc-400 leading-snug mt-1 mb-3 [#print-sheet_&]:text-slate-500">Where mapped shots came from. Top row is inside the box, bottom row is outside it. Goal at the top.</p>
      <div className="flex gap-3">
        <DangerGrid title="Brophy" dz={ours} base={RED} />
        <DangerGrid title={game.opponent || "Opponent"} dz={theirs} base="#d4d4d8" ink="#070708" />
      </div>
    </div>
  );
}

// One or two plain sentences on the opponent, from their logged numbers.
export function ScoutingCard({ game, events }) {
  const line = opponentScoutingLine(game, events);
  if (!line) return null;
  return (
    <div className="rounded-2xl border border-line bg-ink-850 border-l-2 border-l-zinc-300 px-4 py-3">
      <div className="text-[13px] font-semibold text-zinc-400">Opponent look</div>
      <p className="text-[15px] text-zinc-100 leading-snug mt-1">{line}</p>
    </div>
  );
}

// PRINT-KEEP-START (stays white for paper; the dark theme codemod skips it)
// ─── Report: printable sheet (→ PDF) ───────────────────────────────────────
// Same pipeline as practice PDFs (lib/sharePdf renders #print-sheet page by
// page). highlightUid = a player viewing their own report.
// A plain, printable timeline (oldest first) for the PDF.
function PrintTimeline({ events, playerById }) {
  const nm = (u) => shortName(playerById[u]?.name) || "?";
  const list = [...events].filter((e) => e.type !== "shape").sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
  if (!list.length) return <p className="text-sm text-slate-500">Nothing recorded.</p>;
  return (
    <ol className="text-[11px] leading-snug" style={{ columnCount: 2, columnGap: "1.5rem" }}>
      {list.map((e) => {
        const who = e.type === "sub" ? `${nm(e.inUid)} on${e.outUid && e.outUid !== "__none__" ? ` for ${nm(e.outUid)}` : ""}`
          : e.type === "pass" ? `${nm(e.uid)} → ${nm(e.toUid)}` : e.uid ? nm(e.uid) : "";
        return (
          <li key={e.id} className="break-inside-avoid py-0.5 border-b border-slate-100">
            <span className="tabular-nums text-slate-500 inline-block w-8">{minuteOf(e.ms || 0)}′</span>
            <b>{ACTION_LABEL[e.type] || e.type}</b>{who ? <span className="text-slate-600"> · {who}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function GameReportSheet({ game, events, playerById, highlightUid, isCoach = false, onClose, ratings = null }) {
  const [busy, setBusy] = useState("");
  // The coach's saved analysis goes in the PDF too (coach can leave it out
  // before sharing with players).
  const [withAnalysis, setWithAnalysis] = useState(Boolean(isCoach && game.analysis));
  const [withTimeline, setWithTimeline] = useState(true);
  const ph = possessionByHalf(game);
  const sc = score(events);
  const t = teamTotals(game, events);
  const lines = playerLines(game, events);
  const shots = events.filter((e) => isShot(e.type) && e.x != null);
  const goals = scorers(events, playerById);
  const mine = highlightUid ? lines[highlightUid] : null;
  const cards = events.filter((e) => e.type === "yellow" || e.type === "red").sort((a, b) => (a.ms || 0) - (b.ms || 0));
  const save = async () => {
    setBusy("Making PDF…");
    try {
      const res = await shareSheetPdf(`${fileSafe(`${gameTitle(game)} ${game.date}`)}.pdf`, { onProgress: (i, n) => setBusy(n > 1 ? `Page ${i} of ${n}…` : "Making PDF…") });
      if (res?.missingImages) toast(`${res.missingImages} picture(s) couldn't be added.`);
    } catch (e) { toast("Couldn't make the PDF — " + (e?.message || "try again.")); }
    setBusy("");
  };
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/60 overflow-y-auto" role="dialog" aria-label="Game report">
      <div className="min-h-full flex flex-col items-center px-3 py-4">
        <div className="w-full max-w-[820px] flex items-center justify-between gap-2 mb-3">
          <p className="text-white text-sm font-bold">Game report</p>
          <div className="flex gap-2">
            <button onClick={save} disabled={!!busy} className="flex items-center gap-1.5 text-xs font-bold px-4 h-11 rounded-full bg-white text-slate-900 disabled:opacity-60"><Printer className="w-4 h-4" />{busy || "Save / Share PDF"}</button>
            <button onClick={onClose} className="flex items-center gap-1 text-xs font-bold px-4 h-11 rounded-full bg-white/15 text-white"><X className="w-4 h-4" />Close</button>
          </div>
        </div>
        <div className="w-full max-w-[820px] flex flex-wrap gap-x-4 gap-y-1 mb-2 text-white text-xs font-semibold">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={withTimeline} onChange={(e) => setWithTimeline(e.target.checked)} /> Include every play (timeline)</label>
          {isCoach && game.analysis && <label className="flex items-center gap-1.5"><input type="checkbox" checked={withAnalysis} onChange={(e) => setWithAnalysis(e.target.checked)} /> Include coach's game analysis</label>}
        </div>
        <div id="print-sheet" className="w-full max-w-[820px] bg-white text-slate-900 px-6 py-6">
          <div className="flex items-center justify-between border-b-4 pb-3" style={{ borderColor: RED }}>
            <div className="flex items-center gap-3">
              <img src="/brand/logo.png" alt="" className="h-12 w-auto" />
              <div>
                <div className="text-[11px] font-black tracking-[0.2em] text-slate-500">GAME REPORT</div>
                <div className="text-xl font-black">{gameTitle(game)}</div>
                <div className="text-xs text-slate-500">{game.date} · {game.homeAway === "away" ? "Away" : "Home"}</div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-4xl font-black tabular-nums">{sc.us}–{sc.them}</div>
              <div className="text-xs font-black tracking-wider" style={{ color: RED }}>{game.status === "final" ? ({ W: "WIN", L: "LOSS", D: "DRAW" })[resultLetter(sc, game)] : "IN PROGRESS"}</div>
            </div>
          </div>

          {mine && (
            <div className="mt-4 rounded-xl bg-yellow-50 border border-yellow-200 p-3 sheet-keep">
              <div className="text-[11px] font-black tracking-wider text-yellow-800">YOUR GAME — {playerById[highlightUid]?.name}</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1 text-sm">
                {[["Minutes", mine.minutes], ["Goals", mine.goal], ["Assists", mine.assist], ["Shots", mine.shots], ["On target", mine.shot_on], ["Key passes", mine.key_pass], ["Won ball", mine.won], ["Saves", mine.save]]
                  .filter(([, v], i) => v || i < 4).map(([k, v]) => <span key={k}><b className="tabular-nums">{v}</b> <span className="text-slate-600">{k}</span></span>)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 mt-4 sheet-keep">
            <div>
              <h4 className="text-xs font-black tracking-wider text-slate-500 mb-1">TEAM</h4>
              <table className="w-full text-sm tabular-nums">
                <tbody>
                  {[["Possession", t.possession == null ? "–" : `${t.possession}%`, t.possession == null ? "–" : `${100 - t.possession}%`], ["Shots", t.shots, t.oppShots], ["On target", t.shotsOn, t.oppShotsOn], ["Corners", t.corners, t.oppCorners], ["Fouls", t.fouls, t.oppFouls], ["Cards", `${t.yellow}Y ${t.red}R`, `${t.oppYellow}Y ${t.oppRed}R`]].map(([k, a, b]) => (
                    <tr key={k} className="border-b border-slate-100"><td className="py-1 text-slate-600">{k}</td><td className="py-1 text-right font-bold">{a}</td><td className="py-1 text-right text-slate-500 w-14">{b}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-slate-500 mt-1">Brophy · {game.opponent}</p>
              {goals.length > 0 && (
                <>
                  <h4 className="text-xs font-black tracking-wider text-slate-500 mt-3 mb-1">GOALS</h4>
                  <ul className="text-sm space-y-0.5">{goals.map((g, i) => <li key={i}>⚽ <b>{g.name}</b> {g.minute}′{g.assist ? <span className="text-slate-500"> (assist {g.assist})</span> : null}</li>)}</ul>
                </>
              )}
              {cards.length > 0 && (
                <>
                  <h4 className="text-xs font-black tracking-wider text-slate-500 mt-3 mb-1">CARDS</h4>
                  <ul className="text-sm space-y-0.5">{cards.map((c) => <li key={c.id}>{c.type === "red" ? "🟥" : "🟨"} {playerById[c.uid]?.name || "Player"} {minuteOf(c.ms || 0)}′</li>)}</ul>
                </>
              )}
            </div>
            <div>
              <h4 className="text-xs font-black tracking-wider text-slate-500 mb-1">SHOT MAP</h4>
              <HalfPitch shots={shots} />
              <ShotLegend />
            </div>
          </div>

          <div className="mt-4"><FormationCard game={game} events={events} playerById={playerById} /></div>

          {(ph["1"] != null || ph["2"] != null) && (
            <p className="mt-3 text-xs text-slate-600 sheet-keep"><b>Possession by half:</b> {[ph["1"] != null && `1st ${ph["1"]}%`, ph["2"] != null && `2nd ${ph["2"]}%`].filter(Boolean).join(" · ")}</p>
          )}

          <div className="mt-5">
            <h4 className="text-xs font-black tracking-wider text-slate-500 mb-1">PLAYERS</h4>
            <StatsTable lines={lines} playerById={playerById} highlightUid={highlightUid} print ratings={ratings} />
          </div>

          <div className="mt-5 sheet-keep">
            <DangerZonesCard game={game} events={events} />
      <GameInsights game={game} events={events} playerById={playerById} />
          </div>

          {withAnalysis && game.analysis?.sections?.length > 0 && (
            <div className="mt-5">
              <h4 className="text-xs font-black tracking-wider text-slate-500 mb-1">GAME ANALYSIS</h4>
              <div className="space-y-2">
                {game.analysis.sections.map((sec) => (
                  <div key={sec.title} className="sheet-keep">
                    {sec.title === "Summary" ? <p className="text-sm font-black">{sec.lines[0]}</p> : (
                      <>
                        <div className="text-[12px] font-semibold" style={{ color: sec.title === "Work on" ? RED : sec.title === "Keep doing" ? "#047857" : "#64748b" }}>{sec.title}</div>
                        <ul className="text-[12px] leading-snug">{sec.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {withTimeline && (
            <div className="mt-5">
              <h4 className="text-xs font-black tracking-wider text-slate-500 mb-1">TIMELINE · EVERY PLAY</h4>
              <PrintTimeline events={events} playerById={playerById} />
            </div>
          )}
          <div className="mt-4 pt-2 border-t border-slate-200 text-[10px] text-slate-500 sheet-footer">Brophy Soccer · recorded live in the team app</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// PRINT-KEEP-END
// ─── Report card image (posted to team chat) ───────────────────────────────
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
async function renderReportCard(game, events, playerById, ratings = null) {
  const W = 1080; const H = 1350;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const sc = score(events); const t = teamTotals(game, events); const lines = playerLines(game, events);
  const font = (w, s) => `${w} ${s}px system-ui, -apple-system, Segoe UI, sans-serif`;
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  x.fillStyle = RED; x.fillRect(0, 0, W, 470);
  const logo = await loadImg("/brand/logo-white.png");
  if (logo) { const lw = 260; x.globalAlpha = 0.95; x.drawImage(logo, 60, 50, lw, (logo.height / logo.width) * lw); x.globalAlpha = 1; }
  x.textAlign = "right"; x.fillStyle = "rgba(255,255,255,.8)"; x.font = font(800, 30); x.fillText("GAME REPORT", W - 60, 85);
  x.font = font(600, 30); x.fillText(`${game.date || ""} · ${game.homeAway === "away" ? "Away" : "Home"}`, W - 60, 128);
  x.textAlign = "center"; x.fillStyle = "#fff";
  x.font = font(800, 40); x.fillText("BROPHY", W / 2 - 240, 250); x.fillText(abbr(game.opponent) === "OPP" ? "OPPONENT" : String(game.opponent).toUpperCase().slice(0, 14), W / 2 + 240, 250);
  x.font = font(900, 170); x.fillText(String(sc.us), W / 2 - 240, 410); x.fillText(String(sc.them), W / 2 + 240, 410);
  x.font = font(800, 60); x.fillText("–", W / 2, 380);
  const res = game.status === "final" ? ({ W: "WIN", L: "LOSS", D: "DRAW" })[resultLetter(sc, game)] : "IN PROGRESS";
  x.font = font(900, 34); const rw = x.measureText(res).width + 60;
  x.fillStyle = "#fff"; x.beginPath(); x.roundRect?.(W / 2 - rw / 2, 418, rw, 52, 26); x.fill();
  x.fillStyle = RED; x.fillText(res, W / 2, 456);
  let y = 560;
  const goals = scorers(events, playerById);
  x.textAlign = "left"; x.fillStyle = "#0f172a";
  if (goals.length) {
    x.font = font(800, 30); x.fillStyle = "#64748b"; x.fillText("GOALS", 70, y); y += 50;
    x.fillStyle = "#0f172a";
    for (const g of goals.slice(0, 5)) {
      x.font = font(700, 38); x.fillText(`⚽ ${g.name}  ${g.minute}′`, 70, y);
      if (g.assist) { x.font = font(500, 30); x.fillStyle = "#64748b"; x.fillText(`assist ${g.assist}`, 140, y + 38); x.fillStyle = "#0f172a"; y += 38; }
      y += 58;
    }
    y += 10;
  }
  x.font = font(800, 30); x.fillStyle = "#64748b"; x.fillText("TEAM", 70, y); y += 30;
  const rows = [["Possession", t.possession, t.possession == null ? null : 100 - t.possession, true], ["Shots", t.shots, t.oppShots], ["On target", t.shotsOn, t.oppShotsOn], ["Corners", t.corners, t.oppCorners]];
  for (const [label, a, b, pct] of rows) {
    if (a == null) continue;
    y += 58;
    x.font = font(800, 38); x.fillStyle = "#0f172a"; x.textAlign = "left"; x.fillText(pct ? `${a}%` : String(a), 70, y);
    x.textAlign = "right"; x.fillText(pct ? `${b}%` : String(b), W - 70, y);
    x.textAlign = "center"; x.font = font(700, 28); x.fillStyle = "#64748b"; x.fillText(label.toUpperCase(), W / 2, y - 4);
    const tot = (a || 0) + (b || 0); const share = pct ? a / 100 : tot ? a / tot : 0.5;
    x.fillStyle = "#e2e8f0"; x.fillRect(70, y + 14, W - 140, 12); x.fillStyle = RED; x.fillRect(70, y + 14, (W - 140) * share, 12);
  }
  // Top performers: rating first when we have it, then goals and assists.
  const top = Object.entries(lines).filter(([u]) => playerById[u])
    .map(([u, l]) => ({ u, l, k: (ratings?.[u]?.eligible ? ratings[u].rating * 2 : 0) + l.goal * 3 + l.assist * 2 + l.shot_on + l.key_pass + l.save + l.won * 0.5 }))
    .filter((r) => r.k > 0).sort((a, b) => b.k - a.k).slice(0, 3);
  if (top.length && y < H - 260) {
    y += 90; x.textAlign = "left"; x.font = font(800, 30); x.fillStyle = "#64748b"; x.fillText("TOP PERFORMERS", 70, y);
    for (const r of top) {
      y += 54; x.font = font(700, 34); x.fillStyle = "#0f172a"; x.fillText(playerById[r.u].name, 70, y);
      const bits = [ratings?.[r.u]?.rating != null && `Rtg ${ratings[r.u].rating.toFixed(1)}`, r.l.goal && `${r.l.goal}G`, r.l.assist && `${r.l.assist}A`, r.l.shot_on && `${r.l.shot_on} SOT`, r.l.key_pass && `${r.l.key_pass} KP`, r.l.won && `${r.l.won} won`, r.l.save && `${r.l.save} save${r.l.save > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
      x.textAlign = "right"; x.font = font(600, 30); x.fillStyle = "#475569"; x.fillText(bits, W - 70, y); x.textAlign = "left";
    }
  }
  x.fillStyle = "#f1f5f9"; x.fillRect(0, H - 90, W, 90);
  x.textAlign = "center"; x.font = font(600, 28); x.fillStyle = "#475569"; x.fillText("Your own stats: open the app → Home → Game report", W / 2, H - 36);
  return new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", 0.9));
}

// ─── One game: summary ─────────────────────────────────────────────────────
// Share the analysis text (phone share sheet → Messages, email, notes…),
// falling back to the clipboard.
const copyAnalysis = async (text) => {
  try { await navigator.clipboard.writeText(text || ""); toast("Analysis copied.", "success"); }
  catch { toast("Couldn't copy on this device."); }
};
const shareAnalysis = async (game, text) => {
  const title = `Game analysis — ${game.homeAway === "away" ? "@" : "vs"} ${game.opponent || ""} (${game.date || ""})`;
  if (navigator.share) {
    try { await navigator.share({ title, text: `${title}\n\n${text || ""}` }); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  copyAnalysis(`${title}\n\n${text || ""}`);
};

// Coach-only "Analyze game" (docs/GAME_ANALYSIS_SPEC.md): a rules-based
// tactical breakdown built from this game's numbers, saved on the game doc
// (analysis: { sections, text, createdAt, createdByUid }) so it's there on
// reload; Regenerate overwrites it. Finished games only.
// Drills from the library that train one "Work on" point, with a one-tap
// "add to a practice". Coach only (the card is coach only).
function WorkOnDrills({ line, drills, onPick }) {
  const list = useMemo(() => drillsForWorkOn(line, drills), [line, drills]);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {list.map((d) => (
        <button key={d.id} onClick={() => onPick(d, line)} className="press min-h-11 px-3.5 py-1.5 rounded-full bg-ink-850 border border-line-strong text-[13px] font-semibold text-zinc-100 flex items-center gap-1.5 active:bg-ink-700">
          <Plus className="w-4 h-4 text-brand-text" />{d.title || d.name}
        </button>
      ))}
    </div>
  );
}
function AddDrillToPracticeSheet({ drill, line, game, practices, userUid, userName, onClose }) {
  const [busy, setBusy] = useState(false);
  const note = `From ${gameTitle(game)}: ${String(line).split(" — ")[0]}`;
  const done = (name) => { toast(`Added to "${name}". Find it in Train → Practices.`, "success"); onClose(); };
  const addTo = async (p) => {
    setBusy(true);
    try {
      await updateDoc(doc(db, "practices", p.id), { blocks: [...(p.blocks || []), practiceBlockFor(drill, note)] });
      done(p.name || "Practice");
    } catch (e) { toast("Couldn't add — " + (e?.message || "")); setBusy(false); }
  };
  const createNew = async () => {
    setBusy(true);
    const name = `After ${game.opponent || "the game"} — work-ons`;
    try {
      await addDoc(collection(db, "practices"), { desc: "", cat: "", published: false, targetMin: 0, blocks: [practiceBlockFor(drill, note)], createdByName: userName || "", createdByUid: userUid || "", createdAt: serverTimestamp(), teamId: game.teamId, name });
      done(name);
    } catch (e) { toast("Couldn't create — " + (e?.message || "")); setBusy(false); }
  };
  const recent = practices.slice(0, 8);
  return (
    <Sheet title={drill.title || drill.name} onClose={onClose}>
      <p className="text-[13px] text-zinc-400 leading-snug mb-4">{[drill.cat, drill.dur && `${parseInt(drill.dur, 10) || drill.dur} min`].filter(Boolean).join(" · ")}{drill.desc ? ` — ${String(drill.desc).slice(0, 140)}` : ""}</p>
      <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Add this drill to</div>
      <button onClick={createNew} disabled={busy} className="press w-full h-12 rounded-xl bg-brand active:bg-brand-deep text-white text-[15px] font-bold mb-2 disabled:opacity-50">A new practice for these work-ons</button>
      <div className="space-y-1.5">
        {recent.map((p) => (
          <button key={p.id} onClick={() => addTo(p)} disabled={busy} className="press w-full min-h-[52px] rounded-xl bg-ink-800 border border-line px-3.5 py-2 text-left text-[15px] font-semibold text-zinc-100 disabled:opacity-50">
            {p.name || "Practice"}<span className="block text-[12px] font-normal text-zinc-400">{(p.blocks || []).length} drill{(p.blocks || []).length === 1 ? "" : "s"}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function GameAnalysisCard({ game, events, playerById, userUid, userName = "", season = {} }) {
  const [busy, setBusy] = useState(false);
  const saved = game.analysis;
  // Library + this team's practices, only once there is an analysis to match.
  const drillsRaw = useCollection(saved ? "drillLibrary" : null);
  const drills = useMemo(() => (isLoading(drillsRaw) ? [] : drillsRaw.map(normalizeDrillDoc)), [drillsRaw]);
  const practicesRaw = useCollection(saved ? "practices" : null, where("teamId", "==", game.teamId), orderBy("createdAt", "desc"));
  const practices = isLoading(practicesRaw) ? [] : practicesRaw;
  const [addDrill, setAddDrill] = useState(null); // { drill, line }
  const run = async () => {
    setBusy(true);
    try {
      const { sections, text } = buildGameAnalysis(game, events, (u) => playerById[u]?.name || "", nowMs(), season);
      await updateDoc(doc(db, "games", game.id), { analysis: { sections, text, createdAt: new Date().toISOString(), createdByUid: userUid || "" } });
    } catch (e) { toast("Couldn't analyze — " + (e?.message || "")); }
    setBusy(false);
  };
  return (
    <div className="bg-ink-850 rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h4 className="font-display text-[20px] text-white">Game analysis</h4>
        {saved && <button onClick={run} disabled={busy} className="press h-11 -my-2 text-[13px] font-semibold px-4 rounded-full bg-ink-800 border border-line text-zinc-200 disabled:opacity-50">{busy ? "…" : "Regenerate"}</button>}
      </div>
      {!saved ? (
        <>
          <p className="text-[13px] text-zinc-400 leading-snug mb-3">A plain-language breakdown of this game from the stats: result, standouts, attack, passing, turnovers, possession, subs and what to work on.</p>
          <button onClick={run} disabled={busy} className="press w-full h-12 rounded-xl bg-ink-800 border border-line-strong text-white text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
            <BarChart3 className="w-[18px] h-[18px] text-brand-text" /> {busy ? "Analyzing…" : "Analyze game"}
          </button>
        </>
      ) : (
        <div className="space-y-3">
          {(saved.sections || []).map((sec) => sec.title === "Summary" ? (
            <p key={sec.title} className="text-[16px] font-semibold text-white leading-snug">{sec.lines[0]}</p>
          ) : (sec.title === "Keep doing" || sec.title === "Work on") ? (
            <div key={sec.title} className={`rounded-xl p-3 border ${sec.title === "Keep doing" ? "bg-emerald-500/10 border-emerald-500/30" : "bg-brand/15 border-brand/40"}`}>
              <div className={`flex items-center gap-1.5 text-[13px] font-semibold mb-1.5 ${sec.title === "Keep doing" ? "text-emerald-300" : "text-brand-text"}`}>{sec.title === "Keep doing" ? <><Check className="w-4 h-4" aria-hidden="true" />Keep doing</> : <><ArrowRight className="w-4 h-4" aria-hidden="true" />Work on</>}</div>
              <ul className="space-y-2">{sec.lines.map((l, i) => (
                <li key={i} className="text-[14px] text-zinc-100 leading-snug">{l}
                  {sec.title === "Work on" && <WorkOnDrills line={l} drills={drills} onPick={(drill, line) => setAddDrill({ drill, line })} />}
                </li>
              ))}</ul>
              {sec.title === "Work on" && drills.length > 0 && sec.lines.some((l) => drillsForWorkOn(l, drills).length) && <p className="text-[12px] text-zinc-400 mt-2">Tap a drill to add it to a practice.</p>}
            </div>
          ) : (
            <div key={sec.title}>
              <div className="text-[13px] font-semibold mb-1 text-zinc-400">{sec.title}</div>
              <ul className="space-y-1">{sec.lines.map((l, i) => <li key={i} className="text-[14px] text-zinc-100 leading-snug">{l}</li>)}</ul>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button onClick={() => shareAnalysis(game, saved.text)} className="press h-11 rounded-xl bg-ink-800 border border-line text-[14px] font-semibold text-zinc-100 flex items-center justify-center gap-1.5"><Send className="w-4 h-4" /> Share</button>
            <button onClick={() => copyAnalysis(saved.text)} className="press h-11 rounded-xl bg-ink-800 border border-line text-[14px] font-semibold text-zinc-100">Copy text</button>
          </div>
          {addDrill && <AddDrillToPracticeSheet drill={addDrill.drill} line={addDrill.line} game={game} practices={practices} userUid={userUid} userName={userName} onClose={() => setAddDrill(null)} />}
          {saved.createdAt && <p className="text-[12px] text-zinc-500">Analyzed {new Date(saved.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · from the tracked stats only</p>}
        </div>
      )}
    </div>
  );
}

// ─── Game page pieces (FotMob style) ───────────────────────────────────────
// Goals for the header: Brophy scorers by player, opponent goals by minute.
function goalLines(events, playerById) {
  const goals = [...events].filter((e) => e.type === "goal" || e.type === "opp_goal").sort((a, b) => (a.ms || 0) - (b.ms || 0));
  const us = new Map(); const them = [];
  for (const g of goals) {
    const min = `${minuteOf(g.ms || 0)}′`;
    if (g.type === "opp_goal") { them.push(g.how === "own" ? `${min} (OG)` : min); continue; }
    const name = g.how === "own" || !g.uid ? "Own goal" : shortName(playerById[g.uid]?.name) || "Player";
    us.set(name, [...(us.get(name) || []), g.how === "pen" ? `${min} (P)` : min]);
  }
  return { us: [...us.entries()].map(([n, m]) => `${n} ${m.join(", ")}`), them };
}

// Facts: goals, cards and subs, Brophy on the left and the opponent on the
// right, minute in the middle, a line at half time (like FotMob).
const KEY_TYPES = new Set(["goal", "opp_goal", "yellow", "red", "opp_yellow", "opp_red", "sub"]);
function KeyEvents({ game, events, playerById }) {
  const nm = (uid) => shortName(playerById[uid]?.name) || "Player";
  const sorted = [...events].sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
  const { byGoal } = assistLinks(events);
  const rows = [];
  let lastHalf = 1;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    if (!KEY_TYPES.has(e.type)) continue;
    if (e.type === "sub" && !e.inUid) continue;
    const half = Number(e.half) || 1;
    if (half > lastHalf) { rows.push({ divider: half === 2 ? "Half time" : half === 3 ? "Full time · overtime" : "Overtime 2", key: `h${half}` }); lastHalf = half; }
    let icon = null; let main = ""; let sub = "";
    if (e.type === "goal") {
      const a = byGoal.get(e);
      icon = GOAL_ICON; main = e.how === "own" || !e.uid ? "Own goal" : nm(e.uid);
      sub = [GOAL_HOW_SHORT[e.how], a ? `assist ${nm(a.uid)}` : ""].filter(Boolean).join(" · ");
    } else if (e.type === "opp_goal") { icon = GOAL_ICON; main = game.opponent || "Opponent"; sub = e.how === "own" ? "own goal" : GOAL_HOW_SHORT[e.how] || "goal"; }
    else if (e.type === "yellow" || e.type === "red") { icon = e.type === "red" ? RED_CARD : YELLOW_CARD; main = nm(e.uid); }
    else if (e.type === "opp_yellow" || e.type === "opp_red") { icon = e.type === "opp_red" ? RED_CARD : YELLOW_CARD; main = game.opponent || "Opponent"; }
    else if (e.type === "sub") { icon = SUB_ICON; main = nm(e.inUid); sub = e.outUid && e.outUid !== "__none__" ? `off ${nm(e.outUid)}` : "on"; }
    rows.push({ key: e.id || `${i}`, side: e.type.startsWith("opp_") ? "them" : "us", min: minuteOf(e.ms || 0), icon, main, sub, big: e.type === "goal" || e.type === "opp_goal" });
  }
  const pens = shootoutScore(game);
  if (!rows.length && !pens) return <p className="text-sm text-zinc-400 text-center py-6">No goals, cards or subs yet.</p>;
  const Side = ({ r, align }) => (
    <div className={`flex-1 min-w-0 flex items-center gap-2 ${align === "right" ? "flex-row-reverse text-right" : ""}`}>
      <span className="w-5 shrink-0 flex justify-center text-zinc-300">{r.icon}</span>
      <span className="min-w-0">
        <span className={`block truncate ${r.big ? "text-[15px] font-bold text-white" : "text-[14px] font-medium text-zinc-100"}`}>{r.main}</span>
        {r.sub && <span className="block truncate text-[12px] text-zinc-400">{r.sub}</span>}
      </span>
    </div>
  );
  return (
    <div>
      <div className="flex justify-between text-[13px] font-semibold pb-1"><span className="text-brand-text">Brophy</span><span className="truncate max-w-[50%] text-zinc-300">{game.opponent || "Opponent"}</span></div>
      <ul className="divide-y divide-line">
        {rows.map((r) => r.divider ? (
          <li key={r.key} className="py-2 text-center text-[13px] font-semibold text-zinc-300 bg-ink-800 rounded-lg my-1.5">{r.divider}</li>
        ) : (
          <li key={r.key} className="py-2.5 flex items-center gap-2">
            {r.side === "us" ? <Side r={r} /> : <div className="flex-1" />}
            <span className={`shrink-0 w-12 h-7 rounded-full flex items-center justify-center text-[13px] font-bold tabular-nums ${r.big ? (r.side === "us" ? "bg-brand text-white" : "bg-zinc-200 text-ink-950") : "bg-ink-800 text-zinc-300"}`}>{r.min}′</span>
            {r.side === "them" ? <Side r={r} align="right" /> : <div className="flex-1" />}
          </li>
        ))}
        {pens && <li className="py-2.5 text-center text-[14px] font-semibold text-zinc-100">Penalty shootout · Brophy {pens.us}–{pens.them} {game.opponent}</li>}
      </ul>
    </div>
  );
}
const GOAL_HOW_SHORT = { corner: "from a corner", fk: "free kick", pen: "penalty" };
const GOAL_ICON = <Goal className="w-[18px] h-[18px] text-white" aria-label="Goal" />;
const YELLOW_CARD = <span className="block w-3 h-4 rounded-[3px] bg-yellow-400" aria-label="Yellow card" />;
const RED_CARD = <span className="block w-3 h-4 rounded-[3px] bg-red-500" aria-label="Red card" />;
const SUB_ICON = <RefreshCw className="w-4 h-4 text-zinc-400" aria-label="Sub" />;

// Plain-language "how the rating works", the same numbers playerRatings uses.
function RatingsExplainer() {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl bg-ink-800 border border-line px-3 mt-3">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full min-h-11 flex items-center justify-between text-[14px] font-semibold text-zinc-200">How the rating works <ChevronRight className={`w-4 h-4 text-zinc-400 motion-safe:transition-transform ${open ? "rotate-90" : ""}`} /></button>
      {open && (
        <div className="text-[13px] text-zinc-300 leading-relaxed pb-3 space-y-1.5">
          <p>Everyone starts at <b>6.0</b>. The stats logged in this game move it up or down. It never goes below 4.0 or above 10.0.</p>
          <p><b>Up:</b> goal +1.0 · assist +0.7 · big chance made +0.25 · key pass +0.15 · shot on target (not a goal) +0.1 · save +0.25 · won the ball, tackle or interception +0.08 · foul won +0.08 · clearance, duel or header won +0.05 · cross +0.05 · good passing (10+ passes, most completed) up to +0.3.</p>
          <p><b>Down:</b> red card −1.2 · yellow −0.3 · big chance missed −0.3 · foul −0.1 · lost the ball −0.08 · shot off target −0.05 · offside −0.05 · poor passing down to −0.3.</p>
          <p><b>Clean sheet</b> (no goals against while on the field, 30+ min): keeper +0.5, defender +0.3, midfielder +0.15. Keepers lose 0.4 for each goal let in.</p>
          <p>Most stats stop counting after a few in one game (for example 8 balls won), so one stat can't run away with it. Players with under 30 minutes are pulled toward 6.0, and "Top rated" needs 20+ minutes.</p>
        </div>
      )}
    </div>
  );
}

const PAGE_TABS = [["facts", "Facts"], ["stats", "Stats"], ["lineup", "Lineup"], ["players", "Players"]];

function GameSummary({ game, events, playerById, isCoach, canRecord = isCoach, onTrack, onBack, highlightUid = null, onSendReport, people = [], userUid = "", userName = "", season = {} }) {
  const sc = score(events);
  const lines = playerLines(game, events);
  const groupOf = useMemo(() => {
    const out = {};
    for (const [g, list] of Object.entries(people.groups || {})) for (const p of list) out[p.id] = g;
    return out;
  }, [people]);
  const ratings = useMemo(() => playerRatings(game, events, groupOf), [game, events, groupOf]);
  const best = topRated(ratings);
  const shots = events.filter((e) => isShot(e.type) && e.x != null);
  const [reportOpen, setReportOpen] = useState(false);
  const [startersOpen, setStartersOpen] = useState(false);
  const [formationOpen, setFormationOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // Story picture: their own photo with the score on top (made on the
  // phone, never uploaded). Shown first, then shared with a fresh tap.
  const [story, setStory] = useState(null); // { url, blob } | "busy"
  const [statsCard, setStatsCard] = useState(null); // { url, blob } | "busy"
  const [pickedShot, setPickedShot] = useState(null);
  const [tab, setTab] = useState("facts");
  const [shareOpen, setShareOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setStory("busy");
    try { const blob = await renderStoryCard(game, events, playerById, file); setStory({ blob, url: URL.createObjectURL(blob) }); }
    catch (err) { setStory(null); toast(err?.message || "Couldn't make the picture."); }
  };
  const closeStory = () => { if (story?.url) URL.revokeObjectURL(story.url); setStory(null); };
  const shareStory = () => shareOrDownload(`${fileSafe(`${gameTitle(game)} ${game.date}`)}.jpg`, story.blob, "image/jpeg")
    .then((r) => { if (r === "downloaded") toast("Picture saved. Add it to your story from your photos.", "success"); })
    .catch((err) => toast("Couldn't share — " + (err?.message || "")));
  // After the game, fixes made here flow to the public copy too. (During a
  // live game the tracking phone keeps it current.)
  usePublicGameSync(game, events, playerById, canRecord);
  const seasonId = useSeasonCast(canRecord ? game.teamId : "");
  // One tap makes the shareable stats card image (score, top stats, top
  // performers); then the phone share sheet sends it anywhere.
  const makeStatsCard = async (photoFile = null) => {
    setStatsCard("busy");
    try {
      const blob = await renderStatWrap(game, teamTotals(game, events), score(events), photoFile, playerById, events);
      setStatsCard({ blob, url: URL.createObjectURL(blob) });
    } catch (err) { setStatsCard(null); toast(err?.message || "Couldn't make the card."); }
  };
  const closeStatsCard = () => { if (statsCard?.url) URL.revokeObjectURL(statsCard.url); setStatsCard(null); };
  const shareStatsCard = () => shareOrDownload(`${fileSafe(`${gameTitle(game)} ${game.date}`)}-stats.jpg`, statsCard.blob, "image/jpeg")
    .then((r) => { if (r === "downloaded") toast("Stats card saved to your downloads.", "success"); })
    .catch((err) => toast("Couldn't share. " + (err?.message || "")));
  const exportCsv = () => shareOrDownload(`${fileSafe(`${gameTitle(game)} ${game.date}`)}.csv`, gameCsv(game, events, playerById), "text/csv")
    .catch((e) => toast("Couldn't export — " + (e?.message || "")));
  const send = async () => {
    if (!onSendReport) return;
    if (!confirm(`Post the game report to team chat? Everyone gets a notification${game.reportSentAt ? " (it was already sent once)" : ""}.`)) return;
    setSending(true);
    try {
      const blob = await renderReportCard(game, events, playerById, ratings);
      await onSendReport(blob, reportText(game, events, playerById), `${fileSafe(gameTitle(game))}.jpg`);
      await updateDoc(doc(db, "games", game.id), { reportSentAt: new Date().toISOString() });
      toast("Report sent to the team chat.", "success");
    } catch (e) { toast("Couldn't send — " + (e?.message || "")); }
    setSending(false);
  };
  const del = async () => {
    if (!confirm(`Delete the game vs ${game.opponent} and all its stats?`)) return;
    try {
      // Stop the public sync first, then take it off the public pages.
      const shareId = game.shareId;
      if (shareId) {
        await updateDoc(doc(db, "games", game.id), { shareId: "" });
        await deleteDoc(doc(db, "publicGames", shareId)).catch(() => {});
        if (seasonId) await updateDoc(doc(db, "publicTeams", seasonId), { [`games.${shareId}`]: deleteField() }).catch(() => {});
      }
      await Promise.all(events.map((e) => deleteDoc(doc(db, "gameEvents", e.id))));
      await deleteDoc(doc(db, "games", game.id));
      onBack();
    } catch (e) { toast("Couldn't delete — " + (e?.message || "")); }
  };
  const goals = goalLines(events, playerById);
  const abandoned = isAbandoned(game, teamDateKey(), nowMs());
  const isLive = game.status !== "final";
  // A game nobody ended: one tap ends it where the clock stopped counting.
  const endAbandoned = async () => {
    const t = nowMs();
    try {
      await updateDoc(doc(db, "games", game.id), {
        status: "final", tracker: null,
        clock: { ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t) },
        possession: { ...switchPossession(game.possession, null, t), resume: null, carrier: null },
      });
      toast("Game ended.", "success");
    } catch (e) { toast("Couldn't end it — " + (e?.message || "")); }
  };
  const card = "bg-ink-850 rounded-2xl border border-line p-4";
  const cardTitle = "font-display text-[20px] text-white";
  const btn = "press h-12 rounded-xl bg-ink-800 border border-line text-[15px] font-semibold text-zinc-100 flex items-center justify-center gap-2 active:bg-ink-700";
  const trackerOn = isLive && trackerStatus(game.tracker, "", nowMs()) !== "free";
  return (
    <div className="pb-8">
      {/* ── Header: score and scorers, FotMob style ── */}
      <div className="relative overflow-hidden text-white px-5 pt-3 pb-5 bg-gradient-to-b from-brand-deep via-[#2a0306] to-ink-950 border-b border-line">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-4 bottom-0 w-20 bg-brand/20 -skew-x-[18deg]" />
        <div aria-hidden="true" className="pointer-events-none absolute right-[2.5rem] -top-4 bottom-0 w-1 bg-brand-bright/40 -skew-x-[18deg]" />
        <div className="relative">
          {onBack && <button onClick={onBack} className="h-11 -ml-1 pr-3 -mt-1 text-[14px] font-semibold text-white/85 flex items-center gap-1"><ChevronLeft className="w-5 h-5" /> Game Stats</button>}
          <div className="flex items-center justify-center gap-2 text-[13px] font-semibold text-white/80">
            {isLive
              ? <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-brand-bright text-white text-[11px] font-bold"><span className={`w-1.5 h-1.5 rounded-full bg-white ${game.clock?.running ? "motion-safe:animate-pulse" : ""}`} />LIVE</span>
              : <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-white/10 border border-white/15 text-[12px] font-semibold text-white">Full time</span>}
            <span>{game.date} · {game.homeAway === "away" ? "Away" : "Home"}</span>
          </div>
          {isLive && (trackerOn || game.createdByName) && (
            <div className="text-center text-[12px] text-white/70 mt-1">
              {trackerOn ? `${game.tracker.name || "Someone"} is tracking` : `Started by ${game.createdByName}`} · updates live
            </div>
          )}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 mt-3">
            <div className="text-center min-w-0"><div className="font-display text-[22px] truncate">Brophy</div></div>
            <div className="font-display text-[76px] tabular-nums">{sc.us}<span className="text-white/40 mx-2">–</span>{sc.them}</div>
            <div className="text-center min-w-0"><div className="font-display text-[22px] truncate text-zinc-200">{game.opponent || "Opponent"}</div></div>
          </div>
          {pensText(game) && <div className="text-center text-[13px] font-semibold text-white/85 mt-1">{pensText(game)}</div>}
          {(goals.us.length > 0 || goals.them.length > 0) && (
            <div className="grid grid-cols-[1fr_auto_1fr] gap-3 mt-3 text-[13px] text-white/85 leading-snug">
              <div className="text-right">{goals.us.map((g) => <div key={g}>{g}</div>)}</div>
              <Goal className="w-4 h-4 mt-0.5 text-white/50" aria-hidden="true" />
              <div>{goals.them.map((g, i) => <div key={i}>{g}</div>)}</div>
            </div>
          )}
          {canRecord && (
            <div className="flex justify-center mt-4">
              <button onClick={onTrack} className="press h-11 px-5 rounded-full bg-white text-ink-950 text-[15px] font-bold inline-flex items-center gap-2 active:bg-zinc-200">
                <Play className="w-4 h-4" /> {isLive ? "Open live tracker" : "Edit stats"}
              </button>
            </div>
          )}
          {canRecord && !isLive && (
            <button onClick={async () => {
              if (!confirm("Reopen this game as LIVE? (Use this if End game was tapped by mistake.)")) return;
              try { await updateDoc(doc(db, "games", game.id), { status: "live" }); toast("Game reopened — tap the clock to keep going.", "success"); onTrack(); } catch (e) { toast("Couldn't reopen — " + (e?.message || "")); }
            }} className="block mx-auto mt-1 min-h-11 px-3 text-[13px] font-semibold text-white/75 underline underline-offset-2">Ended by mistake? Reopen game</button>
          )}
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur border-b border-line flex" role="tablist">
        {PAGE_TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex-1 h-12 text-[14px] font-semibold border-b-[3px] -mb-px ${tab === k ? "text-white border-brand-bright" : "text-zinc-400 border-transparent"}`}>{label}</button>
        ))}
      </div>

      <div className="px-4 pt-4 space-y-3">
        {abandoned && canRecord && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-4">
            <p className="text-[15px] font-semibold text-amber-200">This game was never ended</p>
            <p className="text-[13px] text-amber-200/90 leading-snug mt-1">The clock stopped counting at {Math.round(clockMs(game.clock, nowMs()) / 60000)} minutes. End it so it counts in the record and the season stats.</p>
            <button onClick={endAbandoned} className="press mt-3 h-11 px-5 rounded-full bg-brand active:bg-brand-deep text-white text-[15px] font-bold">End the game now</button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setShareOpen(true)} className="press h-12 rounded-xl bg-brand active:bg-brand-deep text-white text-[15px] font-bold flex items-center justify-center gap-2"><Share2 className="w-[18px] h-[18px]" /> Share & export</button>
          {canRecord
            ? <button onClick={() => setFixOpen(true)} className={btn}><Undo2 className="w-[18px] h-[18px] text-zinc-400" /> Fix this game</button>
            : <button onClick={() => setTab("players")} className={btn}><Users className="w-[18px] h-[18px] text-zinc-400" /> Player ratings</button>}
        </div>

        {tab === "facts" && (<>
          {best && playerById[best.uid] && (
            <button onClick={() => setTab("players")} className={`${card} press relative overflow-hidden w-full text-left flex items-center gap-3`}>
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-brand-bright" />
              <Face p={playerById[best.uid]} size={48} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-zinc-400">Player of the match</span>
                <span className="block font-display text-[24px] text-white truncate mt-0.5">{shortName(playerById[best.uid].name)}</span>
                <span className="block text-[12px] text-zinc-400 mt-0.5">{best.minutes} min · highest rating</span>
              </span>
              <RatingChip rating={best.rating} />
              <ChevronRight className="w-5 h-5 text-zinc-500" />
            </button>
          )}
          <div className={card}>
            <h4 className={`${cardTitle} mb-2`}>Key moments</h4>
            <KeyEvents game={game} events={events} playerById={playerById} />
          </div>
          <TopPerformersStrip game={game} events={events} playerById={playerById} ratings={ratings} />
          <ScoutingCard game={game} events={events} />
          <GameInsights game={game} events={events} playerById={playerById} />
          {isCoach && game.status === "final" && <GameAnalysisCard game={game} events={events} playerById={playerById} userUid={userUid} userName={userName} season={season} />}
        </>)}

        {tab === "stats" && (<>
          <MatchStats game={game} events={events} opponent={game.opponent} seasonOthers={season.others || []} />
          <div className={card}>
            <h4 className={cardTitle}>Shot map</h4>
            <p className="text-[12px] text-zinc-400 mt-1 mb-3">Bigger dot, better chance. Tap a dot for the player and minute.</p>
            <HalfPitch shots={shots} onShotTap={setPickedShot} selectedId={pickedShot?.id} />
            <ShotLegend />
            {pickedShot && (
              <p className="text-[14px] font-semibold text-zinc-100 text-center mt-3 rounded-xl bg-ink-800 border border-line px-3 py-2">
                {pickedShot.uid ? shortName(playerById[pickedShot.uid]?.name) || "Player" : "Own goal"} · {minuteOf(pickedShot.ms || 0)}′ · {ACTION_LABEL[pickedShot.type] || pickedShot.type}
                {shotQuality(pickedShot.x, pickedShot.y) != null && <span className="text-zinc-400"> · chance quality est. {Math.round(shotQuality(pickedShot.x, pickedShot.y) * 100)}%</span>}
              </p>
            )}
          </div>
          {oppShotMarks(events).length > 0 && (
            <div className={card}>
              <h4 className={cardTitle}>Shots against</h4>
              <p className="text-[12px] text-zinc-400 mt-1 mb-3">Where {game.opponent || "they"} shot from · our goal at the top</p>
              <HalfPitch shots={oppShotMarks(events)} />
              <ShotLegend />
            </div>
          )}
        </>)}

        {tab === "lineup" && (<>
          <FormationCard game={game} events={events} playerById={playerById} ratings={ratings} onEdit={canRecord && people.length > 0 ? () => setFormationOpen(true) : null} />
          {canRecord && people.length > 0 && !(Array.isArray(game.slots) && game.slots.length) && (
            <button onClick={() => setFormationOpen(true)} className={`${btn} w-full`}>Set the formation & positions</button>
          )}
        </>)}

        {tab === "players" && (
          <div className={card}>
            <h4 className={`${cardTitle} mb-3`}>Player ratings</h4>
            {best && playerById[best.uid] && (
              <div className="flex items-center gap-2.5 rounded-xl bg-ink-800 border border-line px-3 py-2.5 mb-2">
                <RatingChip rating={best.rating} />
                <p className="text-[14px] text-zinc-100"><b className="text-white">Top rated: {shortName(playerById[best.uid].name)}</b> <span className="text-zinc-400">· {best.minutes} min</span></p>
              </div>
            )}
            <StatsTable lines={lines} playerById={playerById} highlightUid={highlightUid} ratings={ratings} />
            <RatingsExplainer />
          </div>
        )}
      </div>

      {/* ── Share & export ── */}
      {shareOpen && (
        <Sheet title="Share & export" onClose={() => setShareOpen(false)}>
          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-zinc-400 mb-0.5">Pictures</div>
            <label className="press w-full h-14 rounded-xl bg-brand active:bg-brand-deep text-white text-[15px] font-bold flex items-center justify-center gap-2 cursor-pointer">
              <Camera className="w-5 h-5" /> {statsCard === "busy" ? "Making the card…" : "Stat wrap with a photo"}
              <input type="file" accept="image/*" className="hidden" disabled={statsCard === "busy"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) makeStatsCard(f); }} />
            </label>
            <button onClick={() => makeStatsCard()} disabled={statsCard === "busy"} className={`${btn} w-full disabled:opacity-60`}>
              <Share2 className="w-[18px] h-[18px] text-zinc-400" /> Stat wrap without a photo
            </button>
            <label className={`${btn} w-full cursor-pointer`}>
              <Camera className="w-[18px] h-[18px] text-zinc-400" /> {story === "busy" ? "Making the picture…" : "Score on your photo"}
              <input type="file" accept="image/*" className="hidden" onChange={pickPhoto} />
            </label>
            <div className="text-[13px] font-semibold text-zinc-400 pt-3 mb-0.5">Files</div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { setShareOpen(false); setReportOpen(true); }} className={btn}><FileDown className="w-[18px] h-[18px] text-zinc-400" /> PDF report</button>
              <button onClick={exportCsv} className={btn}><SheetIcon className="w-[18px] h-[18px] text-zinc-400" /> Spreadsheet</button>
            </div>
            {isCoach && <div className="text-[13px] font-semibold text-zinc-400 pt-3 mb-0.5">Team & fans</div>}
            {isCoach && <GamecastCard game={game} events={events} playerById={playerById} />}
            {isCoach && onSendReport && (
              <button onClick={send} disabled={sending} className={`${btn} w-full disabled:opacity-60`}>
                <Send className="w-[18px] h-[18px] text-zinc-400" /> {sending ? "Sending…" : game.reportSentAt ? "Send report to team again" : "Send report to team chat"}
              </button>
            )}
            {isCoach && game.reportSentAt && <p className="text-[12px] text-zinc-400 text-center">Sent to team chat {new Date(game.reportSentAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>}
          </div>
        </Sheet>
      )}
      {statsCard && statsCard !== "busy" && (
        <Sheet title="Stats card" onClose={closeStatsCard}>
          <img src={statsCard.url} alt="Stats card with the score, top stats and top performers" className="mx-auto rounded-xl border border-line max-h-[60vh]" />
          <button onClick={shareStatsCard} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold">Share or save the card</button>
        </Sheet>
      )}
      {story && story !== "busy" && (
        <Sheet title="Your story picture" onClose={closeStory}>
          <img src={story.url} alt="Your photo with the score on it" className="mx-auto rounded-xl border border-line max-h-[55vh]" />
          <button onClick={shareStory} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold">Share (Instagram, Messages…)</button>
          <p className="text-[12px] text-zinc-400 text-center mt-2">Made on your phone. The photo is not uploaded to the app.</p>
        </Sheet>
      )}

      {/* ── Fix this game (coaches / stat keepers) ── */}
      {fixOpen && (
        <Sheet title="Fix this game" onClose={() => setFixOpen(false)}>
          {people.length > 0 && (
            <div className="grid grid-cols-3 gap-2 mb-3">
              <button onClick={() => { setFixOpen(false); setStartersOpen(true); }} className={btn}>Starting 11</button>
              <button onClick={() => { setFixOpen(false); setSubsOpen(true); }} className={btn}>Subs</button>
              <button onClick={() => { setFixOpen(false); setFormationOpen(true); }} className={btn}>Formation</button>
            </div>
          )}
          <p className="text-[13px] text-zinc-400 leading-snug mb-1">Every stat logged, newest first. Wrong player? Tap the name. Wrong stat? Tap the bin.</p>
          <EventFeed events={events} playerById={playerById} canDelete={canRecord} people={people} />
          {isCoach && <button onClick={del} className="press w-full h-12 mt-3 rounded-xl border border-red-500/40 text-[15px] font-semibold text-red-400 flex items-center justify-center gap-2"><Trash2 className="w-[18px] h-[18px]" />Delete this game</button>}
        </Sheet>
      )}
      {formationOpen && <FormationSheet game={game} events={events} players={people} playerById={playerById} onClose={() => setFormationOpen(false)} />}
      {subsOpen && <SubsEditorSheet game={game} events={events} players={people} playerById={playerById} onClose={() => setSubsOpen(false)} />}
      {startersOpen && <EditStartersSheet game={game} players={people} onClose={() => setStartersOpen(false)} />}
      {reportOpen && <GameReportSheet game={game} events={events} playerById={playerById} highlightUid={highlightUid} isCoach={isCoach} ratings={ratings} onClose={() => setReportOpen(false)} />}
    </div>
  );
}

// ─── Fix the starting 11 (any time) ────────────────────────────────────────
// Minutes, plus/minus and who's on the field are all worked out from the
// starters + subs, so they all update.
// Fix subs after the game: every sub with its minute, who went off and who
// came on — edit any of them, delete one, or add a missed sub at the right
// minute. Minutes, plus/minus, the formation card and pass direction all
// recalculate from these.
function SubsEditorSheet({ game, events, players, playerById, onClose }) {
  const subs = events.filter((e) => e.type === "sub" || e.type === "move").sort((a, b) => (a.ms || 0) - (b.ms || 0));
  const [form, setForm] = useState(null); // { id?, minute, outUid, inUid } | { kind: "move", id?, minute, uid, slotId }
  const [busy, setBusy] = useState(false);
  const nm = (u) => (u === "__none__" ? "no one" : shortName(playerById[u]?.name) || "?");
  const msFor = (m) => Math.max(0, (Math.max(1, Number(m) || 1) - 1) * 60000 + 30000);
  // Who was on the field just before that minute (ignoring the sub being edited).
  const onAt = (minute, exceptId) => onFieldNow(game.starters || [], events.filter((e) => e.id !== exceptId && (e.ms || 0) < msFor(minute)));
  const saveMove = async () => {
    const { id, minute, uid, slotId } = form;
    if (!uid || !slotId) { toast("Pick the player and the spot they moved to."); return; }
    const data = { uid, slotId, ms: msFor(minute), half: Number(minute) > HALF_MIN ? 2 : 1 };
    setBusy(true);
    try {
      if (id) await updateDoc(doc(db, "gameEvents", id), data);
      else await addDoc(collection(db, "gameEvents"), { ...data, teamId: game.teamId, gameId: game.id, type: "move", ts: nowMs(), createdAt: serverTimestamp(), fixedAfter: true });
      toast(id ? "Position change updated." : "Position change added.", "success");
      setForm(null);
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  const save = async () => {
    const { id, minute, outUid, inUid, slotId = "" } = form;
    if (!inUid) { toast("Pick who came on."); return; }
    // Keep the exact time when the minute didn't change (position fixes are
    // tied to it); if it did change, the fixes made for the old time follow
    // the sub — or go, if other subs still happen at the old time.
    const old = id ? events.find((e) => e.id === id) : null;
    const ms = old && String(minuteOf(old.ms || 0)) === String(Number(minute)) ? (old.ms || 0) : msFor(minute);
    const data = { outUid: outUid || "__none__", inUid, ms, half: Number(minute) > HALF_MIN ? 2 : 1, slotId };
    setBusy(true);
    try {
      if (old && (old.ms || 0) !== ms) await retimeShapes(old.ms || 0, ms, id);
      if (id) await updateDoc(doc(db, "gameEvents", id), data);
      else await addDoc(collection(db, "gameEvents"), { ...data, teamId: game.teamId, gameId: game.id, type: "sub", ts: nowMs(), createdAt: serverTimestamp(), fixedAfter: true });
      toast(id ? "Sub updated." : "Sub added.", "success");
      setForm(null);
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  const hasSpots = Array.isArray(game.slots) && game.slots.length > 0;
  // Position fixes ("shape") saved for a sub time: move them with the sub, or
  // delete them when no sub is left at that time.
  const retimeShapes = async (oldMs, newMs, exceptId) => {
    const othersAtOld = events.some((e) => e.type === "sub" && e.id !== exceptId && (e.ms || 0) === oldMs);
    if (othersAtOld) return;
    const shapes = events.filter((e) => e.type === "shape" && (e.ms || 0) === oldMs);
    await Promise.all(shapes.map((sh) => (newMs == null ? deleteDoc(doc(db, "gameEvents", sh.id)) : updateDoc(doc(db, "gameEvents", sh.id), { ms: newMs }))));
  };
  const remove = async (e) => {
    if (!confirm(e.type === "move" ? `Delete the position change at ${minuteOf(e.ms || 0)}′ (${nm(e.uid)})?` : `Delete the sub at ${minuteOf(e.ms || 0)}′ (${nm(e.inUid)} on for ${nm(e.outUid)})?`)) return;
    try {
      if (e.type === "sub") await retimeShapes(e.ms || 0, null, e.id);
      await deleteDoc(doc(db, "gameEvents", e.id)); toast(e.type === "move" ? "Position change deleted." : "Sub deleted.", "success");
    } catch (err) { toast("Couldn't delete — " + (err?.message || "")); }
  };
  if (form && form.kind === "move") {
    const ms = msFor(form.minute);
    const before = slotTimeline(game.slots, events.filter((e) => e.id !== form.id && (e.ms || 0) < ms));
    const on = onAt(form.minute, form.id).map((u) => playerById[u] || { id: u, name: "Player", initials: "?" });
    const cur = form.uid ? before.slotAt(form.uid, ms - 1) : null;
    const occupant = (sid) => before.bySlot[sid]?.slice(-1)[0]?.uid;
    return (
      <Sheet title={form.id ? "Edit position change" : "Position change"} onClose={() => setForm(null)}>
        <label className="flex items-center gap-2 mb-3">
          <span className="text-[15px] font-semibold text-zinc-200">Minute</span>
          <input type="number" min="1" max="120" inputMode="numeric" value={form.minute} onChange={(e) => setForm((f) => ({ ...f, minute: e.target.value }))} className="w-20 h-11 bg-ink-800 border border-line-strong rounded-xl px-3 text-base text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-bright" />
        </label>
        <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Player who moved {cur ? `· was ${cur.label}` : ""}</div>
        <ByPosition list={on} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => (
          <button key={p.id} onClick={() => setForm((f) => ({ ...f, uid: p.id, slotId: "" }))} className={`press rounded-xl py-2.5 px-1 flex flex-col items-center gap-1 border ${form.uid === p.id ? "border-transparent bg-brand text-white" : "border-line bg-ink-850 text-zinc-100"}`}>
            <Face p={p} size={28} /><span className="text-[12px] font-semibold leading-tight text-center">{shortName(p.name)}</span>
          </button>
        )}</ByPosition>
        {form.uid && (
          <>
            <div className="text-[13px] font-semibold text-zinc-400 mt-4 mb-1.5">Moved to</div>
            <div className="flex flex-wrap gap-1.5">
              {game.slots.filter((sl) => !cur || sl.id !== cur.id).map((sl) => {
                const who = occupant(sl.id); const sel = form.slotId === sl.id;
                return <button key={sl.id} onClick={() => setForm((f) => ({ ...f, slotId: sl.id }))} className={`press h-11 px-4 rounded-full text-[14px] font-semibold border ${sel ? "bg-brand text-white border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>{sl.label}{who ? ` · ${shortName(playerById[who]?.name)}` : ""}</button>;
              })}
            </div>
            {form.slotId && <p className="text-[13px] text-zinc-400 leading-snug mt-2">{nm(form.uid)} moves to {game.slots.find((x) => x.id === form.slotId)?.label}{occupant(form.slotId) ? `; ${nm(occupant(form.slotId))} swaps to ${cur?.label || "their old spot"}` : ""}.</p>}
          </>
        )}
        <button onClick={saveMove} disabled={busy || !form.uid || !form.slotId} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-40">{busy ? "…" : "Save position change"}</button>
      </Sheet>
    );
  }
  if (form) {
    const on = onAt(form.minute, form.id);
    const onSet = new Set(on);
    const offList = on.map((u) => playerById[u] || { id: u, name: "Player", initials: "?" });
    const benchList = players.filter((p) => !onSet.has(p.id) || p.id === form.inUid);
    const pick = (key, id) => setForm((f) => ({ ...f, [key]: f[key] === id ? "" : id }));
    const pickTile = (p, key) => (
      <button key={p.id} onClick={() => pick(key, p.id)} className={`press rounded-xl py-2.5 px-1 flex flex-col items-center gap-1 border ${form[key] === p.id ? (key === "outUid" ? "border-transparent bg-zinc-200 text-ink-950" : "border-transparent bg-brand text-white") : "border-line bg-ink-850 text-zinc-100"}`}>
        <Face p={p} size={28} /><span className="text-[12px] font-semibold leading-tight text-center">{shortName(p.name)}</span>
      </button>
    );
    return (
      <Sheet title={form.id ? "Edit sub" : "Add a sub"} onClose={() => setForm(null)}>
        <label className="flex items-center gap-2 mb-3">
          <span className="text-[15px] font-semibold text-zinc-200">Minute</span>
          <input type="number" min="1" max="120" inputMode="numeric" value={form.minute} onChange={(e) => setForm((f) => ({ ...f, minute: e.target.value, outUid: "", inUid: f.inUid }))} className="w-20 h-11 bg-ink-800 border border-line-strong rounded-xl px-3 text-base text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-bright" />
          <span className="text-[13px] text-zinc-400">({Number(form.minute) > HALF_MIN ? "2nd" : "1st"} half)</span>
        </label>
        <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Coming off {form.outUid ? `· ${nm(form.outUid)}` : "· tap one (or none)"}</div>
        <ByPosition list={offList} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => pickTile(p, "outUid")}</ByPosition>
        <div className="text-[13px] font-semibold text-brand-text mt-4 mb-1.5">Coming on {form.inUid ? `· ${nm(form.inUid)}` : ""}</div>
        <ByPosition list={benchList} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => pickTile(p, "inUid")}</ByPosition>
        {hasSpots && (() => {
          // Spots as they were just before this sub (ignoring the sub being edited).
          const before = slotTimeline(game.slots, events.filter((e) => e.id !== form.id && (e.ms || 0) < msFor(form.minute)));
          const offSpot = form.outUid ? before.slotAt(form.outUid, msFor(form.minute) - 1) : null;
          return (
            <div className="mt-3">
              <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Plays in</div>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setForm((f) => ({ ...f, slotId: "" }))} className={`press h-11 px-4 rounded-full text-[14px] font-semibold border ${!form.slotId ? "bg-brand text-white border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>{offSpot ? `Same spot (${offSpot.label})` : "Same spot"}</button>
                {game.slots.filter((sl) => !offSpot || sl.id !== offSpot.id).map((sl) => {
                  const who = Object.entries(before.bySlot).find(([k]) => k === sl.id)?.[1]?.slice(-1)[0]?.uid;
                  const on = form.slotId === sl.id;
                  return <button key={sl.id} onClick={() => setForm((f) => ({ ...f, slotId: sl.id }))} className={`press h-11 px-4 rounded-full text-[14px] font-semibold border ${on ? "bg-brand text-white border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>{sl.label}{who ? ` · ${shortName(playerById[who]?.name)}` : ""}</button>;
                })}
              </div>
              {form.slotId && <p className="text-[13px] text-zinc-400 leading-snug mt-2">{nm(form.inUid) || "The sub"} plays {game.slots.find((x) => x.id === form.slotId)?.label}; {(() => { const w = before.bySlot[form.slotId]?.slice(-1)[0]?.uid; return w ? `${nm(w)} moves to ${offSpot?.label || "the open spot"}.` : "that spot was open."; })()}</p>}
            </div>
          );
        })()}
        <button onClick={save} disabled={busy || !form.inUid} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-40">{busy ? "…" : form.id ? "Save sub" : "Add sub"}</button>
      </Sheet>
    );
  }
  return (
    <Sheet title={`Subs & position changes (${subs.length})`} onClose={onClose}>
      <p className="text-[13px] text-zinc-400 leading-snug mb-2">Fix a sub's minute, players or spot, record a player switching positions mid-game, delete one, or add one you missed. Minutes, plus/minus, the formation and pass direction update automatically. (Starting spots: the Formation button.)</p>
      {subs.length === 0 && <p className="text-sm text-zinc-400 text-center py-4">No subs recorded.</p>}
      <ul className="divide-y divide-line mb-3">
        {subs.map((e) => (
          <li key={e.id} className="flex items-center gap-2 py-2">
            <span className="w-10 text-[14px] font-semibold tabular-nums text-zinc-400">{minuteOf(e.ms || 0)}′</span>
            {e.type === "move" ? (
              <span className="flex-1 min-w-0 text-[15px] text-zinc-100">↔ <b>{nm(e.uid)}</b> moves to {hasSpots ? game.slots.find((x) => x.id === e.slotId)?.label || "?" : "?"}</span>
            ) : (
              <span className="flex-1 min-w-0 text-[15px] text-zinc-100"><b>{nm(e.inUid)}</b> on{e.outUid && e.outUid !== "__none__" ? <> for <b>{nm(e.outUid)}</b></> : ""}{e.slotId && hasSpots ? <span className="text-zinc-400"> · plays {game.slots.find((x) => x.id === e.slotId)?.label}</span> : null}</span>
            )}
            <button onClick={() => setForm(e.type === "move" ? { kind: "move", id: e.id, minute: String(minuteOf(e.ms || 0)), uid: e.uid, slotId: e.slotId } : { id: e.id, minute: String(minuteOf(e.ms || 0)), outUid: e.outUid === "__none__" ? "" : e.outUid || "", inUid: e.inUid || "", slotId: e.slotId || "" })} className="press h-11 text-[14px] font-semibold px-4 rounded-full bg-ink-800 border border-line text-zinc-100">Edit</button>
            <button onClick={() => remove(e)} aria-label="Delete" className="press w-11 h-11 rounded-full flex items-center justify-center text-zinc-400 active:bg-ink-700 active:text-red-400"><Trash2 className="w-[18px] h-[18px]" /></button>
          </li>
        ))}
      </ul>
      <div className={`grid gap-2 ${hasSpots ? "grid-cols-2" : ""}`}>
        <button onClick={() => setForm({ minute: String(subs.length ? minuteOf(subs[subs.length - 1].ms || 0) : HALF_MIN), outUid: "", inUid: "" })} className="press h-12 rounded-xl bg-brand active:bg-brand-deep text-white text-[15px] font-bold flex items-center justify-center gap-1.5"><Plus className="w-[18px] h-[18px]" />Add a sub</button>
        {hasSpots && <button onClick={() => setForm({ kind: "move", minute: String(HALF_MIN), uid: "", slotId: "" })} className="press h-12 rounded-xl bg-ink-800 border border-line-strong text-white text-[15px] font-semibold flex items-center justify-center gap-1.5"><Plus className="w-[18px] h-[18px]" />Position change</button>}
      </div>
      {!hasSpots && <p className="text-[13px] text-zinc-400 mt-2">Set the formation first to record position changes.</p>}
    </Sheet>
  );
}

function EditStartersSheet({ game, players, onClose }) {
  const [starters, setStarters] = useState(game.starters || []);
  const [busy, setBusy] = useState(false);
  const toggle = (id) => setStarters((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 11 ? s : [...s, id]));
  const saveIt = async () => {
    setBusy(true);
    // Keep the starting positions in step: kept starters stay in their spot,
    // new ones go to an open spot that matches their roster position.
    const patch = { starters };
    if (Array.isArray(game.slots) && game.slots.length) patch.slots = assignStarters(game.slots, starters, posOfFrom(players));
    try { await updateDoc(doc(db, "games", game.id), patch); toast("Starting 11 updated.", "success"); onClose(); } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  return (
    <Sheet title={`Starting 11 (${starters.length}/11)`} onClose={onClose}>
      <p className="text-[13px] text-zinc-400 leading-snug mb-3">Fix who started. Minutes and plus/minus update automatically. (For changes during the game, use Sub.)</p>
      <div className="max-h-[50vh] overflow-y-auto">
        <ByPosition list={players} players={players} gridClass="grid grid-cols-3 gap-1.5">
        {(p) => {
          const on = starters.includes(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)} className={`press rounded-xl py-2.5 px-1 flex flex-col items-center gap-1 border ${on ? "border-transparent bg-brand text-white" : "border-line bg-ink-850 text-zinc-100"}`}>
              <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={30} /></span><span className="text-[12px] font-semibold leading-tight text-center">{shortName(p.name)}</span>
            </button>
          );
        }}
        </ByPosition>
      </div>
      <button onClick={saveIt} disabled={busy} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-50">{busy ? "…" : "Save starting 11"}</button>
    </Sheet>
  );
}

// ─── New game ──────────────────────────────────────────────────────────────
function NewGameSheet({ players, lineups, onCreate, onClose }) {
  const [opponent, setOpponent] = useState("");
  const [date, setDate] = useState(teamDateKey());
  const [homeAway, setHomeAway] = useState("home");
  const [starters, setStarters] = useState([]);
  const [busy, setBusy] = useState(false);
  const [formation, setFormation] = useState("4-3-3");
  const [lineupSlots, setLineupSlots] = useState(null); // spots from a Game Day line-up
  const ids = new Set(players.map((p) => p.id));
  // Line-up slots hold an account id, or — for players not in the app yet —
  // just their name (Game Day). Match by id first, then by name / sheet name
  // / email, so not-yet-joined players start too.
  const norm = (x) => String(x || "").toLowerCase().replace(/\s+/g, " ").trim();
  const fromLineup = (l) => {
    const picked = []; const missing = []; const spots = [];
    for (const sl of l.slots || []) {
      if (!sl.uid && !sl.name) { spots.push({ ...sl, uid: "" }); continue; } // empty spot
      let id = sl.uid && ids.has(sl.uid) ? sl.uid : null;
      if (!id) {
        const n = norm(sl.name);
        const hit = n && players.find((p) => !picked.includes(p.id) && (norm(p.name) === n || norm(p.sheetName) === n || norm(p.email) === n));
        id = hit?.id || null;
      }
      if (id && !picked.includes(id)) picked.push(id); else if (!id) missing.push(sl.name || "a player");
      spots.push({ ...sl, uid: id || "" });
    }
    setStarters(picked.slice(0, 11));
    if (FORMATIONS[l.formation]) setFormation(l.formation);
    setLineupSlots(slotsFromLineup(spots, l.formation));
    if (missing.length) toast(`Not on the roster, so not added: ${missing.join(", ")}. Tap them in below if they're playing.`);
  };
  const toggle = (id) => setStarters((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 11 ? s : [...s, id]));
  const create = async () => {
    if (!opponent.trim()) { toast("Add the opponent's name."); return; }
    setBusy(true);
    try { await onCreate({ opponent: opponent.trim(), date, homeAway, starters, formation, lineupSlots }); } finally { setBusy(false); }
  };
  return (
    <Sheet title="New game" onClose={onClose}>
      <div className="space-y-3">
        <label className="block">
          <span className="block text-[13px] font-semibold text-zinc-400 mb-1.5 px-1">Opponent</span>
          <input value={opponent} onChange={(e) => setOpponent(e.target.value)} placeholder="Opponent (e.g. Jesuit)" className="w-full h-12 bg-ink-800 border border-line-strong rounded-xl px-3 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright" autoFocus />
        </label>
        <div className="flex gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className="flex-1 min-w-0 h-12 bg-ink-800 border border-line-strong rounded-xl px-3 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-bright" />
          <div className="flex rounded-xl bg-ink-800 border border-line p-1">
            {["home", "away"].map((h) => (
              <button key={h} onClick={() => setHomeAway(h)} aria-pressed={homeAway === h} className={`h-10 px-3.5 rounded-lg text-[14px] font-semibold capitalize ${homeAway === h ? "bg-ink-600 text-white" : "text-zinc-400"}`}>{h}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="px-1 text-[13px] font-semibold text-zinc-400 mb-1.5">Formation</div>
          <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
            {Object.keys(FORMATIONS).map((f) => (
              <button key={f} onClick={() => { setFormation(f); setLineupSlots(null); }} className={`press flex-shrink-0 h-11 px-4 rounded-full text-[14px] font-semibold tabular-nums border ${formation === f ? "bg-brand text-white border-transparent" : "bg-ink-800 text-zinc-200 border-line"}`}>{f}</button>
            ))}
          </div>
          <p className="px-1 pt-1 text-[12px] text-zinc-400 leading-snug">{lineupSlots ? "Positions from the line-up." : "Players are placed by roster position — fix spots later in More → Formation & positions."}</p>
        </div>
        <div>
          <div className="flex items-center justify-between px-1">
            <span className="text-[13px] font-semibold text-zinc-400">Starters <span className={`tabular-nums ${starters.length === 11 ? "text-emerald-400" : "text-zinc-200"}`}>{starters.length}/11</span></span>
            {starters.length > 0 && <button onClick={() => setStarters([])} className="h-11 -my-3 px-2 -mr-2 text-[13px] font-semibold text-zinc-300">Clear</button>}
          </div>
          {lineups.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-2 -mx-1 px-1">
              {lineups.map((l) => (
                <button key={l.id} onClick={() => fromLineup(l)} className="press flex-shrink-0 h-11 px-4 rounded-full border border-line-strong text-[14px] font-semibold text-zinc-100 bg-ink-800">Use “{l.name || l.formation || "Line-up"}”</button>
              ))}
            </div>
          )}
          <div className="max-h-[38vh] overflow-y-auto">
            <ByPosition list={players} players={players} gridClass="grid grid-cols-3 gap-1.5">
            {(p) => {
              const on = starters.includes(p.id);
              return (
                <button key={p.id} onClick={() => toggle(p.id)} className={`press rounded-xl py-2.5 px-1 flex flex-col items-center gap-1 border ${on ? "border-transparent bg-brand text-white" : "border-line bg-ink-850 text-zinc-100"}`}>
                  <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={30} /></span><span className="text-[12px] font-semibold leading-tight text-center">{shortName(p.name)}</span>
                </button>
              );
            }}
            </ByPosition>
          </div>
        </div>
        <button onClick={create} disabled={busy} className="press w-full h-14 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-50">
          {busy ? "…" : "Start tracking"}
        </button>
      </div>
    </Sheet>
  );
}

const sameRoster = (a, b) => {
  const ka = Object.keys(a).sort(); const kb = Object.keys(b).sort();
  if (ka.join("|") !== kb.join("|")) return false;
  return ka.every((k) => ["name", "initials", "photoURL"].every((f) => (a[k]?.[f] || "") === (b[k]?.[f] || "")));
};

// ─── Player profile (My Stats) ─────────────────────────────────────────────
const Big = ({ label, value, sub }) => (
  <div className="bg-ink-850 rounded-2xl border border-line px-1 pt-3 pb-2.5 text-center">
    <div className="font-display text-[34px] tabular-nums text-white">{value}</div>
    <div className="text-[13px] text-zinc-300 mt-1">{label}</div>
    {sub ? <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">{sub}</div> : null}
  </div>
);
const Meter = ({ label, value, hint }) => value == null ? null : (
  <div className="py-2">
    <div className="flex justify-between items-baseline text-[15px]"><span className="text-zinc-200">{label}</span><span className="font-display text-[22px] tabular-nums text-white">{value}%</span></div>
    <div className="h-2 rounded-full bg-ink-700 mt-1.5 overflow-hidden"><div className="h-full rounded-full bg-brand-bright" style={{ width: `${value}%` }} /></div>
    {hint ? <div className="text-[12px] text-zinc-400 mt-1">{hint}</div> : null}
  </div>
);

// A player's season from the data already recorded: totals, per-80 rates,
// percentages, plus/minus, passing partners, their shot map and a game log.
function PlayerProfile({ uid, games, eventsByGame, playerById, onOpenGame, isMe = false, isKeeper = false }) {
  const pr = useMemo(() => playerProfile(uid, games, eventsByGame, undefined, { isKeeper }), [uid, games, eventsByGame, isKeeper]);
  const p = playerById[uid] || { name: "Player", initials: "?" };
  const t = pr.totals; const r = pr.rates;
  if (!t.games) {
    return (
      <div className="px-5 pt-8 pb-10 flex flex-col items-center text-center">
        <Face p={p} size={64} />
        <p className="font-display text-[26px] text-white mt-3">{p.name}</p>
        <p className="text-sm text-zinc-400 mt-1">{isMe ? "Your stats show up here after your first tracked game." : "No tracked games yet."}</p>
      </div>
    );
  }
  const nm = (u) => shortName(playerById[u]?.name) || "Teammate";
  return (
    <div className="px-4 pt-4 pb-10 space-y-3">
      <div className="relative overflow-hidden rounded-2xl text-white p-4 flex items-center gap-3.5 bg-gradient-to-br from-brand-deep via-[#2a0306] to-ink-900 border border-line">
        <div aria-hidden="true" className="pointer-events-none absolute -right-8 inset-y-0 w-20 bg-brand/30 -skew-x-[18deg]" />
        <span className="relative rounded-full ring-2 ring-white/80"><Face p={p} size={56} /></span>
        <div className="relative min-w-0">
          <div className="text-[11px] font-semibold tracking-[0.14em] text-white/70">{isMe ? "MY STATS" : "PLAYER STATS"} · SEASON</div>
          <div className="font-display text-[30px] truncate mt-0.5">{p.name}</div>
          <div className="text-[13px] text-white/80 mt-0.5">{t.games} game{t.games === 1 ? "" : "s"} · {t.starts} start{t.starts === 1 ? "" : "s"} · {t.minutes} min</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Big label="Goals" value={t.goal} sub={r.goalsPer80 != null ? `${r.goalsPer80} per 80` : ""} />
        <Big label="Assists" value={t.assist} />
        <Big label="Shots" value={t.shots} sub={`${t.shot_on} on target`} />
        <Big label="Passes" value={t.pass} sub={r.passesPer80 != null ? `${r.passesPer80} per 80` : ""} />
        <Big label="Won ball" value={t.won} sub={`${t.lost} lost`} />
        <Big label="+ / −" value={r.plusMinus > 0 ? `+${r.plusMinus}` : r.plusMinus} sub={`${t.gf} for · ${t.ga} against`} />
        {t.save > 0 && <Big label="Saves" value={t.save} />}
        {t.key_pass > 0 && <Big label="Key passes" value={t.key_pass} />}
        {(t.tackle + t.interception) > 0 && <Big label="Tackles + int." value={t.tackle + t.interception} sub={`${t.tackle} tackles · ${t.interception} int.`} />}
        {t.clearance > 0 && <Big label="Clearances" value={t.clearance} />}
        {(t.duel_won + t.aerial_won) > 0 && <Big label="Duels won" value={t.duel_won + t.aerial_won} sub={`${t.aerial_won} in the air`} />}
        {t.cross > 0 && <Big label="Crosses" value={t.cross} />}
        {t.foul_won > 0 && <Big label="Fouls won" value={t.foul_won} />}
        {(t.yellow + t.red) > 0 && <Big label="Cards" value={`${t.yellow}Y ${t.red}R`} />}
      </div>
      <div className="bg-ink-850 rounded-2xl border border-line p-4">
        <h4 className="font-display text-[20px] text-white mb-1">Percentages</h4>
        <Meter label="Shot accuracy" value={r.shotAccuracy} hint="Shots on target out of all shots" />
        <Meter label="Goals per shot" value={r.conversion} hint="How many shots went in" />
        <Meter label="Ball retention" value={r.passCompletion} hint="Passes vs. balls lost — not true pass completion" />
        {t.save > 0 && <Meter label="Save %" value={r.savePct} hint="Saves vs. goals conceded (games in goal)" />}
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[26px] tabular-nums text-white">{r.involvementPer80 ?? "–"}</div><div className="text-[12px] text-zinc-400 mt-0.5">G+A per 80</div></div>
          <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[26px] tabular-nums text-white">{r.shotsPer80 ?? "–"}</div><div className="text-[12px] text-zinc-400 mt-0.5">Shots per 80</div></div>
          <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[26px] tabular-nums text-white">{r.minutesPerGame ?? "–"}</div><div className="text-[12px] text-zinc-400 mt-0.5">Min per game</div></div>
        </div>
      </div>
      {(pr.passTo.length > 0 || pr.passFrom.length > 0) && (
        <div className="bg-ink-850 rounded-2xl border border-line p-4 grid grid-cols-2 gap-3">
          <div>
            <h4 className="text-[13px] font-semibold text-zinc-400 mb-1.5">{isMe ? "You pass most to" : "Passes most to"}</h4>
            {pr.passTo.length ? pr.passTo.map((x) => <div key={x.uid} className="text-[15px] py-0.5"><b className="text-white font-semibold">{nm(x.uid)}</b> <span className="text-zinc-400 tabular-nums">· {x.n}</span></div>) : <div className="text-sm text-zinc-400">–</div>}
          </div>
          <div>
            <h4 className="text-[13px] font-semibold text-zinc-400 mb-1.5">{isMe ? "Gets you the ball" : "Gets the ball from"}</h4>
            {pr.passFrom.length ? pr.passFrom.map((x) => <div key={x.uid} className="text-[15px] py-0.5"><b className="text-white font-semibold">{nm(x.uid)}</b> <span className="text-zinc-400 tabular-nums">· {x.n}</span></div>) : <div className="text-sm text-zinc-400">–</div>}
          </div>
        </div>
      )}
      {pr.shots.length > 0 && (
        <div className="bg-ink-850 rounded-2xl border border-line p-4">
          <h4 className="font-display text-[20px] text-white mb-3">{isMe ? "My shots" : "Shot map"}</h4>
          <HalfPitch shots={pr.shots} />
          <ShotLegend />
        </div>
      )}
      <PlayerInsights uid={uid} games={games} eventsByGame={eventsByGame} />
      <div className="bg-ink-850 rounded-2xl border border-line p-4">
        <h4 className="font-display text-[20px] text-white mb-1">Game by game</h4>
        <ul className="divide-y divide-line">
          {pr.log.map(({ game: g, line: l, pm, score: sc, started }) => {
            const res = g.status !== "final" ? "LIVE" : resultLetter(sc, g);
            return (
              <li key={g.id}>
                <button onClick={onOpenGame ? () => onOpenGame(g.id) : undefined} className="w-full min-h-[56px] flex items-center gap-2.5 py-2 text-left">
                  <span className={`w-10 h-10 shrink-0 rounded-lg flex items-center justify-center font-display ${res === "LIVE" ? "text-[13px]" : "text-[18px]"} ${res === "W" ? "bg-emerald-500/20 text-emerald-300" : res === "L" ? "bg-brand/25 text-brand-text" : res === "LIVE" ? "text-white" : "bg-ink-800 text-zinc-300"}`} style={res === "LIVE" ? { backgroundColor: RED } : undefined}>{res}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold text-white truncate">{g.homeAway === "away" ? "@ " : "vs "}{g.opponent} <span className="text-zinc-400 tabular-nums">{sc.us}–{sc.them}</span></span>
                    <span className="block text-[12px] text-zinc-400 mt-0.5">{g.date} · {started ? "Started" : "Sub"} · {l.minutes} min · {pm.diff > 0 ? `+${pm.diff}` : pm.diff}</span>
                  </span>
                  <span className="text-[13px] font-semibold tabular-nums text-zinc-200 text-right whitespace-nowrap">{[l.goal && `${l.goal}G`, l.assist && `${l.assist}A`, l.shots && `${l.shots}Sh`, l.pass && `${l.pass}P`, l.save && `${l.save}Sv`].filter(Boolean).join(" ") || "–"}</span>
                  {onOpenGame && <ChevronRight className="w-4 h-4 text-zinc-500" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

// ─── Coach: choose stat keepers ────────────────────────────────────────────
// Anyone on the team can be one: a player who is injured or sitting out, a
// team manager, or a parent who has an account on the team.
function StatKeepersSheet({ allUsers, activeTeamId, players, current, onSave, onClose }) {
  const [sel, setSel] = useState(current);
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => {
    const staff = (allUsers || []).filter((u) => u.role !== "player" && (u.teamIds || []).includes(activeTeamId) && u.role !== "admin" && u.role !== "orgAdmin");
    return [...players.filter((p) => !p.notInApp), ...staff].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [allUsers, activeTeamId, players]);
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <Sheet title="Stat keepers" onClose={onClose}>
      <p className="text-[14px] text-zinc-400 leading-snug mb-3">They can record games from their phone (start games, tap stats, undo, subs). Only coaches can delete games or send reports. Coaches can always record.</p>
      <div className="grid grid-cols-2 gap-1.5 max-h-[50vh] overflow-y-auto">
        {people.map((p) => {
          const on = sel.includes(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)} aria-pressed={on} className={`press min-h-[52px] flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left ${on ? "border-transparent bg-brand text-white" : "border-line bg-ink-850 text-zinc-100"}`}>
              <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={28} /></span>
              <span className="text-[14px] font-semibold leading-tight min-w-0 break-words">{p.name}</span>
            </button>
          );
        })}
      </div>
      <button disabled={busy} onClick={async () => { setBusy(true); await onSave(sel); setBusy(false); }} className="press w-full h-14 mt-4 rounded-xl bg-brand active:bg-brand-deep text-white text-base font-bold disabled:opacity-50">
        {busy ? "…" : `Save${sel.length ? ` (${sel.length})` : ""}`}
      </button>
    </Sheet>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────
export default function GameStatsPage({ user, activeTeamId, allUsers = [], lineups = [], positionsByUid, isCoach = false, canRecord = isCoach, statKeepers = null, setStatKeepers, onSendReport, startGameId = null, startProfileUid = null, onGameOpenChange = null }) {
  const gamesRaw = useCollection(activeTeamId ? "games" : null, where("teamId", "==", activeTeamId), orderBy("date", "desc"));
  const allEventsRaw = useCollection(activeTeamId ? "gameEvents" : null, where("teamId", "==", activeTeamId));
  const [tab, setTab] = useState("games");
  const [seasonView, setSeasonView] = useState("players");
  const [openId, setOpenId] = useState(startGameId);
  // Tell the Coach Center a game is open, so it shows one back link, not two.
  const hasOpenGame = Boolean(openId);
  useEffect(() => { onGameOpenChange?.(hasOpenGame); return () => onGameOpenChange?.(false); }, [hasOpenGame, onGameOpenChange]);
  const [tracking, setTracking] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const [keepersOpen, setKeepersOpen] = useState(false);
  const [profileUid, setProfileUid] = useState(startProfileUid);

  // Players on this team, ordered GK → DEF → MID → FWD (roster positions),
  // with names resolved like the roster.
  // A stat keeper's phone doesn't load the team list (the rules don't let a
  // player list the roster), so it uses the roster snapshot the coach saves
  // on appConfig/statKeepers_<team>.
  const snapshotUsers = useMemo(() => Object.entries(statKeepers?.roster || {}).map(([id, r]) => ({ id, role: "player", teamIds: [activeTeamId], ...r })), [statKeepers, activeTeamId]);
  const players = useMemo(() => {
    const source = (allUsers || []).length ? allUsers : snapshotUsers;
    const team = source.filter((u) => (u.role || "player") === "player" && (u.teamIds || []).includes(activeTeamId));
    const { groups: joined, notJoined } = groupByPosition(team, activeTeamId, positionsByUid || {});
    // Sheet players who haven't joined the app yet can be tracked too
    // (stand-in id "sheet:<Name>"; their stats move to their account once
    // they join — see applyAliases below).
    const extra = notJoinedPlayers(notJoined);
    const groups = Object.fromEntries(Object.entries(joined).map(([k, l]) => [k, [...l, ...(extra[k] || [])]]));
    const list = [...groups.GK, ...groups.DEF, ...groups.MID, ...groups.FWD, ...groups.NONE];
    list.gkIds = groups.GK.map((p) => p.id);
    list.groups = groups;
    list.alias = sheetAliases(joined);
    return list;
  }, [allUsers, snapshotUsers, activeTeamId, positionsByUid]);
  const { games, events: allEvents } = useMemo(() => applyAliases(gamesRaw, allEventsRaw, players.alias), [gamesRaw, allEventsRaw, players]);
  // Names: live accounts first, then the roster snapshot saved on each game
  // (players' phones don't load the team list, and people can leave the team).
  const playerById = useMemo(() => {
    const m = {};
    for (const g of games) for (const [uid, r] of Object.entries(g.roster || {})) m[uid] = m[uid] || { id: uid, name: r.name, initials: r.initials || "" };
    for (const p of players) m[p.id] = p;
    if (user?.uid && !m[user.uid] && user.name) m[user.uid] = { id: user.uid, name: user.name, initials: user.initials || "", photoURL: user.photoURL };
    return m;
  }, [games, players, user]);
  // Coach: keep the stat keepers' roster snapshot current (only when there
  // are stat keepers, and only when names/photos actually changed).
  const keeperUids = useMemo(() => statKeepers?.uids || [], [statKeepers]);
  useEffect(() => {
    if (!isCoach || !setStatKeepers || !keeperUids.length || !(allUsers || []).length) return;
    const roster = Object.fromEntries(players.map((p) => [p.id, { name: p.name || "", initials: p.initials || "" }]));
    // Compare without caring about key order (Firestore may return maps in another order).
    if (!sameRoster(roster, statKeepers?.roster || {})) setStatKeepers(keeperUids, roster).catch(() => {});
  }, [isCoach, setStatKeepers, keeperUids, allUsers, players, statKeepers]);
  const eventsByGame = useMemo(() => {
    const m = {};
    for (const e of allEvents) (m[e.gameId] = m[e.gameId] || []).push(e);
    return m;
  }, [allEvents]);

  const seasonId = useSeasonCast(activeTeamId);
  const createGame = async ({ opponent, date, homeAway, starters, formation = "4-3-3", lineupSlots = null }) => {
    // Starting spots: the line-up's own (if used), else the formation's,
    // with every starter placed (by roster position where possible).
    const posOf = posOfFrom(players);
    const slots = assignStarters(lineupSlots && lineupSlots.length ? lineupSlots : formationSlots(formation), starters, posOf);
    try {
      const ref = await addDoc(collection(db, "games"), {
        teamId: activeTeamId, opponent, date, homeAway, starters, status: "live", formation, slots,
        // Name snapshot so reports read well on every phone, forever.
        roster: Object.fromEntries(players.map((p) => [p.id, { name: p.name || "", initials: p.initials || "" }])),
        clock: { running: false, startedAt: null, elapsedMs: 0, half: 1 },
        possession: { holder: null, since: null, usMs: 0, themMs: 0, byHalf: {}, half: 1 },
        createdBy: user.uid, createdByName: user.name || "", createdAt: serverTimestamp(),
      });
      // Season link on → this game is shared from the start.
      if (seasonId) {
        const shareId = newShareId();
        const g = { id: ref.id, teamId: activeTeamId, opponent, date, homeAway, starters, status: "live", formation, slots, clock: { running: false, startedAt: null, elapsedMs: 0, half: 1 }, possession: null };
        writePublicGame(g, [], playerById, shareId).then(() => updateDoc(ref, { shareId })).catch((e) => console.warn("auto-share failed", e?.code || e));
      }
      setNewOpen(false);
      setOpenId(ref.id);
      setTracking(ref.id);
    } catch (e) { toast("Couldn't create the game — " + (e?.message || "")); }
  };

  const trackingGame = tracking && games.find((g) => g.id === tracking);
  if (trackingGame) {
    return <LiveTracker game={trackingGame} events={eventsByGame[trackingGame.id] || []} players={players} playerById={playerById} gkIds={players.gkIds || []} user={user} onClose={() => setTracking(null)} />;
  }
  const openGame = openId && games.find((g) => g.id === openId);
  if (profileUid && !openGame) {
    return (
      <div>
        {!startProfileUid && <div className="px-4 pt-3"><button onClick={() => setProfileUid(null)} className="h-11 -ml-1 pr-3 text-[14px] font-semibold text-zinc-300 flex items-center gap-1"><ChevronLeft className="w-5 h-5" /> Season</button></div>}
        <PlayerProfile uid={profileUid} games={games} eventsByGame={eventsByGame} playerById={playerById} onOpenGame={setOpenId} isMe={profileUid === user?.uid} isKeeper={(players.gkIds || []).includes(profileUid)} />
      </div>
    );
  }
  if (openGame) {
    return <GameSummary game={openGame} events={eventsByGame[openGame.id] || []} playerById={playerById} isCoach={isCoach} canRecord={canRecord} people={players} onTrack={() => setTracking(openGame.id)} onBack={() => setOpenId(null)} highlightUid={isCoach ? null : user.uid} onSendReport={onSendReport} userUid={user.uid} userName={user.name || ""}
      season={{ keeperIds: players.gkIds || [], others: games.filter((g) => g.status === "final" && g.id !== openGame.id).map((g) => ({ game: g, events: eventsByGame[g.id] || [] })) }} />;
  }

  const rec = record(games, eventsByGame);
  const season = seasonLines(games, eventsByGame);
  const seasonShots = allEvents.filter((e) => isShot(e.type) && e.x != null);
  return (
    <div className="px-4 pt-3 pb-8 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[34px] text-white">Game stats</h3>
          <p className="text-[13px] text-zinc-400 mt-1.5">Record <span className="font-display text-[20px] text-white tabular-nums align-[-2px]">{rec.w}–{rec.d}–{rec.l}</span> <span className="text-zinc-500">W–D–L</span></p>
        </div>
        <div className="flex shrink-0 rounded-xl bg-ink-850 border border-line p-1 mt-1" role="tablist">
          {[["games", "Games"], ["season", "Season"]].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`px-3.5 h-10 rounded-lg text-[14px] font-semibold ${tab === id ? "bg-ink-700 text-white" : "text-zinc-400"}`}>{label}</button>
          ))}
        </div>
      </div>
      {(isCoach && setStatKeepers) || (!isCoach && canRecord) ? (
        <div className="flex items-center gap-2">
          {isCoach && setStatKeepers && (
            <button onClick={() => setKeepersOpen(true)} className="press text-[14px] font-semibold px-3.5 h-11 rounded-full border border-line bg-ink-850 text-zinc-100 inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-zinc-400" /> Stat keepers{keeperUids.length ? <span className="tabular-nums text-zinc-400"> ({keeperUids.length})</span> : ""}
            </button>
          )}
          {!isCoach && canRecord && <p className="text-[13px] font-semibold text-brand-text">You're a stat keeper</p>}
        </div>
      ) : null}

      {tab === "games" ? (
        <>
          {canRecord && (
            <button onClick={() => setNewOpen(true)} className="press relative overflow-hidden w-full rounded-2xl p-4 text-white flex items-center gap-3.5 bg-brand active:bg-brand-deep">
              <span aria-hidden="true" className="pointer-events-none absolute -right-6 inset-y-0 w-16 bg-black/20 -skew-x-[18deg]" />
              <span aria-hidden="true" className="pointer-events-none absolute right-14 inset-y-0 w-1.5 bg-black/20 -skew-x-[18deg]" />
              <span className="relative w-12 h-12 rounded-xl bg-black/25 flex items-center justify-center"><Plus className="w-6 h-6" /></span>
              <span className="relative text-left"><span className="block font-display text-[26px]">New game</span><span className="block text-[13px] text-white/85 mt-0.5">Track it live from your phone</span></span>
            </button>
          )}
          {isCoach && !isLoading(games) && <SeasonCastCard teamId={activeTeamId} games={games} eventsByGame={eventsByGame} playerById={playerById} ready={!isLoading(allEventsRaw) && !isLoading(gamesRaw)} />}
          {isLoading(games) ? (
            <div role="status" aria-label="Loading games"><SkelList rows={4} avatar={false} value /></div>
          ) : games.length === 0 ? (
            <div className="rounded-2xl p-6 border border-dashed border-line-strong bg-ink-850 text-center">
              <BarChart3 className="w-7 h-7 mx-auto text-zinc-500" />
              <p className="text-[15px] font-semibold text-zinc-100 mt-2">No games yet</p>
              <p className="text-[13px] text-zinc-400 mt-1">{canRecord ? "Start one at kickoff with New game: tap a player, then what they did." : "Games show up here once a coach or stat keeper tracks one."}</p>
            </div>
          ) : (
            <ul className="bg-ink-850 rounded-2xl border border-line divide-y divide-line overflow-hidden">
              {games.map((g) => {
                const s = score(eventsByGame[g.id] || []);
                const result = g.status !== "final" ? "LIVE" : resultLetter(s, g);
                return (
                  <li key={g.id}>
                    <button onClick={() => (g.status === "live" && !isAbandoned(g, teamDateKey(), nowMs()) && canRecord && trackerStatus(g.tracker, user.uid, nowMs()) !== "other" ? (setOpenId(g.id), setTracking(g.id)) : setOpenId(g.id))} className="w-full min-h-[68px] px-4 py-3 flex items-center gap-3 text-left active:bg-ink-800">
                      <span className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center font-display ${result === "LIVE" ? "bg-brand text-white text-[14px]" : `text-[20px] ${result === "W" ? "bg-emerald-500/20 text-emerald-300" : result === "L" ? "bg-brand/25 text-brand-text" : "bg-ink-800 text-zinc-300"}`}`}>{result}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-[16px] font-semibold text-white truncate">{g.homeAway === "away" ? "@ " : "vs "}{g.opponent}</span>
                        <span className="block text-[13px] text-zinc-400 mt-0.5">{g.date}{pensText(g) ? ` · ${pensText(g)}` : ""}{isAbandoned(g, teamDateKey(), nowMs()) && <b className="font-semibold text-amber-300"> · never ended, tap to end</b>}</span>
                      </span>
                      <span className="font-display text-[28px] tabular-nums text-white">{s.us}<span className="text-zinc-500 mx-0.5">–</span>{s.them}</span>
                      <ChevronRight className="w-5 h-5 text-zinc-500" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
            {[["players", "Players"], ["team", "Team"], ["attack", "Attack"], ["passing", "Passing"], ["lineups", "Line-ups"]].map(([id, label]) => (
              <button key={id} onClick={() => setSeasonView(id)} aria-pressed={seasonView === id} className={`press flex-shrink-0 h-11 px-4 rounded-full text-[14px] font-semibold border ${seasonView === id ? "bg-brand border-transparent text-white" : "bg-ink-850 border-line text-zinc-300"}`}>{label}</button>
            ))}
          </div>
          {seasonView === "players" ? (
            <>
          <button onClick={() => shareOrDownload(`Brophy-season-stats-${teamDateKey()}.csv`, seasonCsv(games, eventsByGame, playerById), "text/csv").catch((e) => toast("Couldn't export — " + (e?.message || "")))}
            className="press w-full h-12 rounded-xl bg-ink-850 border border-line text-[15px] font-semibold text-zinc-100 flex items-center justify-center gap-2"><SheetIcon className="w-[18px] h-[18px] text-zinc-400" /> Export season (CSV)</button>
          <div className="bg-ink-850 rounded-2xl border border-line p-4">
            <h4 className="font-display text-[20px] text-white">Season players</h4>
            <p className="text-[12px] text-zinc-400 mt-1 mb-2">Tap a column to sort · tap a name for their profile.</p>
            {isLoading(allEventsRaw) ? <div className="space-y-3 py-2" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <SkelLine key={i} h={14} />)}</div>
              : <StatsTable lines={season} playerById={playerById} season highlightUid={isCoach ? null : user.uid} onPick={setProfileUid} />}
          </div>
          <div className="bg-ink-850 rounded-2xl border border-line p-4">
            <h4 className="font-display text-[20px] text-white mb-3">Season shot map</h4>
            <HalfPitch shots={seasonShots} />
            <ShotLegend />
          </div>
          {oppShotMarks(allEvents).length > 0 && (
            <div className="bg-ink-850 rounded-2xl border border-line p-4">
              <h4 className="font-display text-[20px] text-white">Season shots against</h4>
              <p className="text-[12px] text-zinc-400 mt-1 mb-3">Where opponents shoot from · our goal at the top</p>
              <HalfPitch shots={oppShotMarks(allEvents)} />
              <ShotLegend />
            </div>
          )}
            </>
          ) : (
            <SeasonAnalytics view={seasonView} games={games} eventsByGame={eventsByGame} playerById={playerById} groups={players.groups} />
          )}
        </>
      )}

      {keepersOpen && <StatKeepersSheet allUsers={allUsers} activeTeamId={activeTeamId} players={players} current={keeperUids} onSave={async (uids) => {
        const roster = Object.fromEntries(players.map((p) => [p.id, { name: p.name || "", initials: p.initials || "" }]));
        try { await setStatKeepers(uids, roster); toast(uids.length ? "Stat keepers saved." : "No stat keepers now.", "success"); setKeepersOpen(false); } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
      }} onClose={() => setKeepersOpen(false)} />}
      {newOpen && <NewGameSheet players={players} lineups={lineups} onCreate={createGame} onClose={() => setNewOpen(false)} />}
    </div>
  );
}

// ─── Player Home: latest game report ───────────────────────────────────────
// Shows the most recent finished game with the player's own line; tap to
// open the full report (their row highlighted) and their season stats.
// mode: "card" (compact row), "hero" (Performance tab's red pitch card) or
// "keeper" (only the stat keeper's Record button, for Home).
export function LatestGameCard({ user, activeTeamId, allUsers = [], positionsByUid, isStatKeeper = false, statKeepers = null, lineups = [], mode = "card" }) {
  const { games, events: allEvents, loading } = useMyGames(user, activeTeamId);
  const [open, setOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const game = games.find((g) => g.status === "final");
  if (!game && !isStatKeeper) return null;
  const myStatsButton = game && (
    <button onClick={() => setStatsOpen(true)} className="press w-full mt-2 bg-ink-850 rounded-2xl border border-line px-4 py-3 flex items-center gap-3 text-left">
      <span className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center bg-ink-800 border border-line"><BarChart3 className="w-5 h-5 text-brand-text" /></span>
      <span className="flex-1 min-w-0"><span className="block text-[16px] font-semibold text-white">My stats</span><span className="block text-[13px] text-zinc-400">Season totals, percentages, shot map, every game</span></span>
      <ChevronRight className="w-4 h-4 text-zinc-500" />
    </button>
  );
  const statsOverlay = statsOpen && createPortal(
    <div className="fixed inset-0 z-[60] bg-ink-950 overflow-y-auto animate-fade-in" role="dialog" aria-label="My stats" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur border-b border-line px-4 h-14 flex items-center justify-between">
        <span className="font-display text-[22px] text-white">My stats</span>
        <button onClick={() => setStatsOpen(false)} aria-label="Close" className="press w-11 h-11 -mr-1 rounded-full bg-ink-800 border border-line text-zinc-300 flex items-center justify-center"><X className="w-5 h-5" /></button>
      </div>
      <div className="max-w-md mx-auto">
        <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} statKeepers={statKeepers} startProfileUid={user.uid} />
      </div>
    </div>,
    document.body,
  );
  const live = games.find((g) => g.status === "live");
  const keeperButton = isStatKeeper && (
    <button onClick={() => setRecordOpen(true)} className="press relative overflow-hidden w-full rounded-2xl p-4 text-white flex items-center gap-3 mb-2 bg-brand active:bg-brand-deep">
      <span aria-hidden="true" className="pointer-events-none absolute -right-6 inset-y-0 w-16 bg-black/20 -skew-x-[18deg]" />
      <span className="relative w-12 h-12 shrink-0 rounded-xl bg-black/25 flex items-center justify-center"><BarChart3 className="w-6 h-6" /></span>
      <span className="relative flex-1 min-w-0 text-left"><span className="block font-display text-[24px]">Record game stats</span><span className="block text-[13px] text-white/85 mt-0.5">{live ? `Live now: vs ${live.opponent} — tap to keep tracking` : "You're a stat keeper"}</span></span>
      <ChevronRight className="relative w-5 h-5 text-white/80" />
    </button>
  );
  const recordOverlay = recordOpen && createPortal(
    <div className="fixed inset-0 z-[60] bg-ink-950 overflow-y-auto animate-fade-in" role="dialog" aria-label="Game Stats" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur border-b border-line px-4 h-14 flex items-center justify-between">
        <span className="font-display text-[22px] text-white">Game Stats</span>
        <button onClick={() => setRecordOpen(false)} aria-label="Close" className="press w-11 h-11 -mr-1 rounded-full bg-ink-800 border border-line text-zinc-300 flex items-center justify-center"><X className="w-5 h-5" /></button>
      </div>
      <div className="max-w-md mx-auto">
        <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} lineups={lineups} positionsByUid={positionsByUid} canRecord statKeepers={statKeepers} />
      </div>
    </div>,
    document.body,
  );
  if (mode === "keeper") return isStatKeeper ? <div className="px-4 pt-4 -mb-1">{keeperButton}{recordOverlay}</div> : null;
  if (!game) {
    if (mode !== "hero") return <div className="px-5 pt-4 -mb-1">{keeperButton}{recordOverlay}</div>;
    return (
      <div className="space-y-2">
        {keeperButton}{recordOverlay}
        <div className="rounded-[19px] border border-line bg-ink-850 p-5">
          <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-brand-text">Last match</p>
          <p className="font-display text-[28px] text-white mt-1">{loading ? "Loading…" : "No finished games yet"}</p>
          {!loading && <p className="text-[14px] text-zinc-400 mt-1">Your match report shows up here after the stat keeper ends a game.</p>}
        </div>
      </div>
    );
  }
  const events = allEvents.filter((e) => e.gameId === game.id);
  const sc = score(events);
  const me = playerLines(game, events)[user.uid];
  const mine = me ? [me.goal && `${me.goal} goal${me.goal > 1 ? "s" : ""}`, me.assist && `${me.assist} assist${me.assist > 1 ? "s" : ""}`, me.shots && `${me.shots} shot${me.shots > 1 ? "s" : ""}`, me.save && `${me.save} save${me.save > 1 ? "s" : ""}`, me.minutes && `${me.minutes} min`].filter(Boolean).join(" · ") : "";
  const res = resultLetter(sc, game);
  const reportOverlay = open && createPortal(
    <div className="fixed inset-0 z-[60] bg-ink-950 overflow-y-auto animate-fade-in" role="dialog" aria-label="Game report" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="sticky top-0 z-10 bg-ink-900/95 backdrop-blur border-b border-line px-4 h-14 flex items-center justify-between">
        <span className="font-display text-[22px] text-white">Game report</span>
        <button onClick={() => setOpen(false)} aria-label="Close" className="press w-11 h-11 -mr-1 rounded-full bg-ink-800 border border-line text-zinc-300 flex items-center justify-center"><X className="w-5 h-5" /></button>
      </div>
      <div className="max-w-md mx-auto">
        <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} startGameId={game.id} />
      </div>
    </div>,
    document.body,
  );
  if (mode === "hero") {
    const weekday = game.date ? new Date(`${game.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }) : "";
    const opp = (game.opponent || "Opponent").toUpperCase();
    const pos = positionsByUid?.[user.uid] || "";
    const detail = [me?.minutes ? `${me.minutes} minutes` : "", POSITION_NAMES[pos] || ""].filter(Boolean).join(" · ");
    return (
      <div className="space-y-2">
        {keeperButton}{recordOverlay}
        <PitchCard eyebrow={`Last match${weekday ? ` / ${weekday}` : ""}`} title={`Brophy ${sc.us} – ${sc.them} ${opp}`} sub={detail || (mine ? `You: ${mine}` : "")} action="Match breakdown" onAction={() => setOpen(true)} badge={res} />
        {myStatsButton}
        {statsOverlay}
        {reportOverlay}
      </div>
    );
  }
  return (
    <div className="px-5 pt-4 -mb-1">
      {keeperButton}
      {recordOverlay}
      <button onClick={() => setOpen(true)} className="press w-full bg-ink-850 rounded-2xl border border-line p-4 flex items-center gap-3 text-left">
        <span className={`w-12 h-12 shrink-0 rounded-xl flex items-center justify-center font-display text-[24px] ${res === "W" ? "bg-emerald-500/20 text-emerald-300" : res === "L" ? "bg-brand/25 text-brand-text" : "bg-ink-800 text-zinc-300"}`}>{res}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[11px] font-semibold tracking-[0.12em] text-zinc-400">GAME REPORT · {game.date}</span>
          <span className="block text-[16px] font-semibold text-white truncate mt-0.5">{gameTitle(game)} · <span className="tabular-nums">{sc.us}–{sc.them}</span></span>
          <span className="block text-[13px] text-zinc-400 truncate mt-0.5">{mine ? `You: ${mine}` : "Tap to see the team's stats"}</span>
        </span>
        <ChevronRight className="w-4 h-4 text-zinc-500" />
      </button>
      {myStatsButton}
      {statsOverlay}
      {reportOverlay}
    </div>
  );
}
