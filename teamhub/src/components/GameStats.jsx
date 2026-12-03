// ─── Live game stats (Coach Center → Game Stats) ──────────────────────────
// Built for one thumb on a phone at the side of the field:
//   tap a PLAYER → tap what they did (big buttons) → for shots, tap WHERE.
// Score, clock, possession toggle, subs and undo are always on screen.
// Every tap is its own `gameEvents` doc; score / possession % / minutes /
// season stats are all derived from those (lib/gameStats.js), so undo is
// just "delete the last event". Firestore's offline cache queues taps made
// with no signal and syncs them later.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { collection, doc, addDoc, updateDoc, deleteDoc, setDoc, serverTimestamp, where, orderBy, onSnapshot, deleteField } from "firebase/firestore";
import { Play, Pause, Undo2, ArrowLeftRight, X, Plus, ChevronLeft, ChevronRight, Trash2, Flag, BarChart3, Users, FileDown, Send, Sheet as SheetIcon, Printer } from "lucide-react";
import { db } from "../firebase";
import { useCollection, isLoading } from "../hooks/useCollection";
import { toast } from "../lib/toast";
import { shareSheetPdf } from "../lib/sharePdf";
import { GameInsights, SeasonAnalytics, PlayerInsights } from "./GameAnalytics";
import { gameCsv, seasonCsv, scorers, reportText, shareOrDownload, fileSafe, gameTitle, resultLetter } from "../lib/gameExport";
import { teamDateKey } from "../lib/dates";
import { buildGameAnalysis } from "../lib/gameAnalysis";
import { drillsForWorkOn, practiceBlockFor } from "../lib/workOnDrills";
import { normalizeDrillDoc } from "../lib/drillDoc";
import { possessionByHalf } from "../lib/gameAnalytics";
import { FORMATIONS, formationSlots, slotsFromLineup, assignStarters, slotTimeline, arrangementAt } from "../lib/formations";
import { groupByPosition, notJoinedPlayers, sheetAliases, jerseyFor } from "../data/rosterPositions";
import { buildPublicGame, newShareId, publicGameSummary } from "../lib/gamecast";
import {
  PLAYER_ACTIONS, ACTION_LABEL, isShot, clockMs, fmtClock, minuteOf,
  playerProfile, possessionTotals, switchPossession, pausePossession, resumePossession, ballOwner, takeBall, possessionEvents, lastPasserTo, score, onFieldNow, playerLines, teamTotals, seasonLines, record, applyAliases, trackerStatus, TRACKER_HEARTBEAT_MS,
} from "../lib/gameStats";

const RED = "#980000";
// Wall-clock reads happen in tap handlers only (not during render).
const nowMs = () => Date.now();
const buzz = () => { try { navigator.vibrate?.(12); } catch { /* not supported */ } };
const shortName = (name = "") => {
  const p = String(name).trim().split(/\s+/).filter(Boolean);
  if (p.length < 2) return p[0] || "";
  return `${p[0]} ${p[p.length - 1][0]}.`;
};
const abbr = (s) => (String(s || "OPP").replace(/[^A-Za-z ]/g, "").trim().slice(0, 3) || "OPP").toUpperCase();

const Face = ({ p, size = 40 }) => (p?.photoURL ? (
  <img src={p.photoURL} alt="" className="rounded-full object-cover flex-shrink-0" style={{ width: size, height: size }} />
) : (
  // Grey = on the roster sheet but not in the app yet (still trackable).
  <div title={p?.notInApp ? "Not in the app yet" : undefined} className="rounded-full flex items-center justify-center font-bold text-white flex-shrink-0" style={{ width: size, height: size, backgroundColor: p?.notInApp ? "#94a3b8" : RED, fontSize: Math.round(size * 0.36) }}>
    {p?.initials || "?"}
  </div>
));

// ─── Public gamecast (anyone with the link can watch) ──────────────────────
// A shared game has game.shareId; its public copy lives at
// publicGames/{shareId} (see lib/gamecast.js for exactly what's in it).
const gamecastUrl = (shareId) => `${window.location.origin}/live/${shareId}`;
const publicPerson = (playerById, teamId) => (uid) => { const p = playerById[uid] || {}; return { name: p.name || "Player", num: jerseyFor(p, teamId) }; };
const writePublicGame = (game, events, playerById, shareId = game.shareId) =>
  setDoc(doc(db, "publicGames", shareId), buildPublicGame(game, events, publicPerson(playerById, game.teamId), nowMs()));
// Keep the public copy current while this screen is open (debounced).
// Every phone that can record and has this game open does it (tracker or
// summary), so the gamecast keeps going if the tracking phone is on an old
// version, asleep, or hands over. Identical content isn't written twice.
// The team's season gamecast link (appConfig/gamecast_<team>.seasonId →
// publicTeams/{seasonId}): one link that always shows the current game.
const seasonUrl = (seasonId) => `${window.location.origin}/live/t/${seasonId}`;
function useSeasonCast(teamId) {
  const [seasonId, setSeasonId] = useState("");
  useEffect(() => {
    if (!teamId) return undefined;
    return onSnapshot(doc(db, "appConfig", `gamecast_${teamId}`), (snap) => setSeasonId(snap.data()?.seasonId || ""), () => setSeasonId(""));
  }, [teamId]);
  return seasonId;
}
const writeSeasonEntry = (seasonId, shareId, summary) =>
  updateDoc(doc(db, "publicTeams", seasonId), { [`games.${shareId}`]: summary, updatedAt: nowMs() });

function usePublicGameSync(game, events, playerById, active) {
  const last = useRef("");
  const lastSeason = useRef("");
  const seasonId = useSeasonCast(active ? game?.teamId : "");
  const warned = useRef(false);
  useEffect(() => {
    if (!active || !game?.shareId) return undefined;
    const t = setTimeout(() => {
      try {
        const pub = buildPublicGame(game, events, publicPerson(playerById, game.teamId), nowMs());
        const key = JSON.stringify({ ...pub, updatedAt: 0, ms: 0 });
        // The season page's line for this game (score / live / final).
        const sum = publicGameSummary(pub);
        const sumKey = seasonId + JSON.stringify(sum);
        if (seasonId && sumKey !== lastSeason.current) writeSeasonEntry(seasonId, game.shareId, sum).then(() => { lastSeason.current = sumKey; }).catch(() => {});
        if (key === last.current) return;
        // updateDoc, not setDoc: if sharing was stopped (doc deleted) this
        // fails instead of quietly bringing the public page back.
        updateDoc(doc(db, "publicGames", game.shareId), pub).then(() => { last.current = key; warned.current = false; }).catch((e) => {
          if (e?.code === "not-found") return;
          console.warn("gamecast sync failed", e?.code || e);
          if (!warned.current) { warned.current = true; toast("The public gamecast isn't updating from this phone — " + (e?.code || e?.message || "check the connection")); }
        });
      } catch (e) {
        console.warn("gamecast build failed", e);
        if (!warned.current) { warned.current = true; toast("The public gamecast couldn't update — " + (e?.message || "")); }
      }
    }, 700);
    return () => clearTimeout(t);
  }, [game, events, playerById, active, seasonId]);
}
const copyText = async (text, ok = "Link copied.") => {
  try { await navigator.clipboard.writeText(text); toast(ok, "success"); } catch { toast(text); }
};
const shareGamecast = async (game) => {
  const url = gamecastUrl(game.shareId);
  const title = `Brophy ${game.homeAway === "away" ? "@" : "vs"} ${game.opponent} — live gamecast`;
  if (navigator.share) { try { await navigator.share({ title, text: title, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  copyText(url);
};
// Coach card on the game summary: turn sharing on/off, copy or send the link.
function GamecastCard({ game, events, playerById }) {
  const [busy, setBusy] = useState(false);
  const seasonId = useSeasonCast(game.teamId);
  const start = async () => {
    setBusy(true);
    try {
      const shareId = newShareId();
      await writePublicGame(game, events, playerById, shareId);
      await updateDoc(doc(db, "games", game.id), { shareId });
      toast("Gamecast is on — share the link.", "success");
    } catch (e) { toast("Couldn't turn it on — " + (e?.message || "")); }
    setBusy(false);
  };
  const stop = async () => {
    if (!confirm("Stop sharing? The link will stop working for everyone.")) return;
    setBusy(true);
    try {
      // Clear the link on the game FIRST so other phones stop feeding it,
      // then delete the public copy.
      const shareId = game.shareId;
      await updateDoc(doc(db, "games", game.id), { shareId: "" });
      await deleteDoc(doc(db, "publicGames", shareId));
      if (seasonId) updateDoc(doc(db, "publicTeams", seasonId), { [`games.${shareId}`]: deleteField() }).catch(() => {});
      toast("Gamecast link turned off.", "success");
    } catch (e) { toast("Couldn't turn it off — " + (e?.message || "")); }
    setBusy(false);
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <h4 className="font-bold text-sm text-slate-900">Public gamecast</h4>
      {!game.shareId ? (
        <>
          <p className="text-[12px] text-slate-500 mt-0.5 mb-2">Let parents and fans follow this game live — score, clock, play-by-play and the ball moving on the field. Anyone with the link can watch; no login. Shows player names and numbers, no photos.</p>
          <button onClick={start} disabled={busy} className="w-full h-12 rounded-2xl text-white text-sm font-black disabled:opacity-60" style={{ backgroundColor: RED }}>{busy ? "…" : "Turn on & get the link"}</button>
        </>
      ) : (
        <>
          <p className="text-[12px] text-emerald-700 font-semibold mt-0.5">On — anyone with the link can watch.</p>
          <p className="text-[11px] text-slate-500 break-all bg-slate-50 rounded-lg px-2 py-1.5 my-2 font-mono">{gamecastUrl(game.shareId)}</p>
          <div className="grid grid-cols-3 gap-2">
            <button onClick={() => shareGamecast(game)} className="h-11 rounded-xl text-white text-xs font-black" style={{ backgroundColor: RED }}>Share link</button>
            <button onClick={() => copyText(gamecastUrl(game.shareId))} className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">Copy</button>
            <a href={gamecastUrl(game.shareId)} target="_blank" rel="noopener noreferrer" className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center">Open</a>
          </div>
          <button onClick={stop} disabled={busy} className="w-full mt-2 text-xs font-bold text-slate-500 py-1.5">Stop sharing</button>
        </>
      )}
    </div>
  );
}

// Coach card on the games list: ONE link (and QR code) for the whole season.
// While it's on, every new game is shared automatically and the link always
// shows the game being played, or the results when there isn't one.
function SeasonCastCard({ teamId, games, eventsByGame, playerById }) {
  const seasonId = useSeasonCast(teamId);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!seasonId || !open) return undefined;
    let live = true;
    import("qrcode").then((m) => (m.default || m).toDataURL(seasonUrl(seasonId), { width: 640, margin: 2, color: { dark: "#111827", light: "#ffffff" } })).then((url) => { if (live) setQr(url); }).catch(() => {});
    return () => { live = false; };
  }, [seasonId, open]);
  const start = async () => {
    setBusy(true);
    try {
      const id = newShareId();
      // Games already shared go straight onto the season page.
      const shared = Object.fromEntries(games.filter((g) => g.shareId).map((g) => [g.shareId, publicGameSummary(buildPublicGame(g, eventsByGame[g.id] || [], publicPerson(playerById, teamId), nowMs()))]));
      await setDoc(doc(db, "publicTeams", id), { teamId, games: shared, updatedAt: nowMs() });
      await setDoc(doc(db, "appConfig", `gamecast_${teamId}`), { seasonId: id, updatedAt: new Date().toISOString() });
      setOpen(true);
      toast("Season link is on. New games are shared automatically.", "success");
    } catch (e) { toast("Couldn't turn it on — " + (e?.message || "")); }
    setBusy(false);
  };
  const stop = async () => {
    if (!confirm("Turn off the season link? It stops working for everyone. (Links to single games keep working.)")) return;
    setBusy(true);
    try {
      await setDoc(doc(db, "appConfig", `gamecast_${teamId}`), { seasonId: "", updatedAt: new Date().toISOString() });
      await deleteDoc(doc(db, "publicTeams", seasonId));
      toast("Season link turned off.", "success");
    } catch (e) { toast("Couldn't turn it off — " + (e?.message || "")); }
    setBusy(false);
  };
  const share = async () => {
    const url = seasonUrl(seasonId); const title = "Brophy Soccer — live gamecast (every game, same link)";
    if (navigator.share) { try { await navigator.share({ title, text: title, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    copyText(url);
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between text-left">
        <span><span className="block font-bold text-sm text-slate-900">Season gamecast link</span><span className={`block text-[11px] font-semibold ${seasonId ? "text-emerald-700" : "text-slate-500"}`}>{seasonId ? "On — one link for every game" : "One link + QR code for parents, all season"}</span></span>
        <ChevronRight className={`w-4 h-4 text-slate-300 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (!seasonId ? (
        <>
          <p className="text-[12px] text-slate-500 mt-2 mb-2">Post it once. It always shows the game being played — score, clock, play-by-play — and the results the rest of the time. New games are shared automatically. Names and numbers only, no photos.</p>
          <button onClick={start} disabled={busy} className="w-full h-12 rounded-2xl text-white text-sm font-black disabled:opacity-60" style={{ backgroundColor: RED }}>{busy ? "…" : "Turn on the season link"}</button>
        </>
      ) : (
        <>
          <p className="text-[11px] text-slate-500 break-all bg-slate-50 rounded-lg px-2 py-1.5 my-2 font-mono">{seasonUrl(seasonId)}</p>
          {qr && <img src={qr} alt="QR code for the season gamecast link" className="w-44 h-44 mx-auto rounded-xl border border-slate-200" />}
          <div className="grid grid-cols-3 gap-2 mt-2">
            <button onClick={share} className="h-11 rounded-xl text-white text-xs font-black" style={{ backgroundColor: RED }}>Share link</button>
            <button onClick={() => copyText(seasonUrl(seasonId))} className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">Copy</button>
            {qr ? <a href={qr} download="brophy-gamecast-qr.png" className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center">Save QR</a> : <span />}
          </div>
          <button onClick={stop} disabled={busy} className="w-full mt-2 text-xs font-bold text-slate-500 py-1.5">Turn off the season link</button>
        </>
      ))}
    </div>
  );
}

// Roster position (GK / DEF / MID / FWD) of each player, from players.groups.
const posOfFrom = (players) => {
  const m = {};
  for (const k of ["GK", "DEF", "MID", "FWD"]) for (const p of players?.groups?.[k] || []) m[p.id] = k;
  return (uid) => m[uid];
};

// A vertical pitch with spots placed by x/y (attacking up). renderSpot(slot)
// draws what sits on each spot.
const FormationPitch = ({ slots = [], renderSpot, onPick, picked = null }) => (
  <div className="relative w-full rounded-2xl overflow-hidden" style={{ aspectRatio: "68 / 100", background: "linear-gradient(#2f8f46, #267a3b)" }}>
    <svg viewBox="0 0 68 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
      {[["rect", { x: 2, y: 2, width: 64, height: 96 }], ["line", { x1: 2, y1: 50, x2: 66, y2: 50 }], ["circle", { cx: 34, cy: 50, r: 9 }], ["rect", { x: 14, y: 2, width: 40, height: 16 }], ["rect", { x: 14, y: 82, width: 40, height: 16 }]].map(([T, a], i) => <T key={i} {...a} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth=".5" />)}
    </svg>
    {slots.map((sl) => (
      <button key={sl.id} type="button" disabled={!onPick} onClick={() => onPick?.(sl)}
        className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center text-center ${picked === sl.id ? "scale-110" : ""}`}
        style={{ left: `${sl.x * 100}%`, top: `${sl.y * 100}%`, width: "26%" }}>
        {renderSpot(sl)}
      </button>
    ))}
  </div>
);

// Edit the starting positions: tap a spot, then another, to swap; or pick a
// different formation (everyone is re-placed by their roster position).
function FormationSheet({ game, events = [], players, playerById, onClose }) {
  const posOf = posOfFrom(players);
  const starters = game.starters || [];
  const hasSlots = Array.isArray(game.slots) && game.slots.length > 0;
  const initial = hasSlots ? game.slots : assignStarters(formationSlots(game.formation || "4-3-3"), starters, posOf);
  const [formation, setFormation] = useState(game.formation || "4-3-3");
  const [slots, setSlots] = useState(initial);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  // Moments to fix: the start, then every minute subs happened (a mass line
  // change is one moment). At a sub moment the pitch shows who was on the
  // field right after those subs; swap them into the spots they really
  // played. Saved as a "shape" event at that minute; later subs build on it.
  const moments = hasSlots ? [...new Set(events.filter((e) => e.type === "sub").map((e) => e.ms || 0))].sort((x, y) => x - y) : [];
  const [moment, setMoment] = useState(0);
  // Fixes saved in this sheet apply straight away (before the server echoes
  // them back), so the next minute builds on them.
  const [local, setLocal] = useState({}); // ms → { id, assign }
  const evts = [
    ...events.filter((e) => !(e.type === "shape" && local[e.ms || 0])),
    ...Object.entries(local).map(([ms, v]) => ({ id: v.id || `local${ms}`, type: "shape", ms: Number(ms), assign: v.assign, ts: Number.MAX_SAFE_INTEGER })),
  ];
  const shapeAt = (ms) => (local[ms] ? { id: local[ms].id, ...local[ms] } : events.find((e) => e.type === "shape" && (e.ms || 0) === ms));
  const [assign, setAssign] = useState(null); // { slotId: uid } at a sub moment
  const openMoment = (ms, base = slots, extra = evts) => {
    setPicked(null);
    setMoment(ms);
    setAssign(ms ? arrangementAt(base, extra, ms) : null);
  };
  const shown = moment ? slots.map((sl) => ({ ...sl, uid: assign?.[sl.id] || "" })) : slots;
  const pick = (sl) => {
    if (!picked) { setPicked(sl.id); return; }
    if (picked === sl.id) { setPicked(null); return; }
    if (moment) {
      setAssign((cur) => ({ ...cur, [picked]: cur[sl.id] || "", [sl.id]: cur[picked] || "" }));
    } else {
      setSlots((cur) => { const a = cur.find((x) => x.id === picked); const b = cur.find((x) => x.id === sl.id); return cur.map((x) => (x.id === a.id ? { ...x, uid: b.uid } : x.id === b.id ? { ...x, uid: a.uid } : x)); });
    }
    setPicked(null);
  };
  const changeFormation = (f) => { setFormation(f); setSlots(assignStarters(formationSlots(f), starters, posOf)); setPicked(null); };
  const save = async () => {
    setBusy(true);
    try {
      let nextLocal = local;
      if (!moment) {
        await updateDoc(doc(db, "games", game.id), { formation, slots });
      } else {
        const clean = Object.fromEntries(Object.entries(assign || {}).filter(([, u]) => u));
        const existing = shapeAt(moment);
        let id = existing?.id && !String(existing.id).startsWith("local") ? existing.id : null;
        if (id) await updateDoc(doc(db, "gameEvents", id), { assign: clean });
        else id = (await addDoc(collection(db, "gameEvents"), { teamId: game.teamId, gameId: game.id, type: "shape", ms: moment, half: minuteOf(moment) > HALF_MIN ? 2 : 1, assign: clean, ts: nowMs(), createdAt: serverTimestamp(), fixedAfter: true })).id;
        nextLocal = { ...local, [moment]: { id, assign: clean } };
        setLocal(nextLocal);
      }
      toast(moment ? `Positions at ${minuteOf(moment)}′ saved.` : "Positions saved.", "success");
      // Move on to the next sub moment so the whole game can be fixed in order.
      const next = moments.find((m) => m > moment);
      if (next != null) {
        const extra = [
          ...events.filter((e) => !(e.type === "shape" && nextLocal[e.ms || 0])),
          ...Object.entries(nextLocal).map(([ms, v]) => ({ id: v.id, type: "shape", ms: Number(ms), assign: v.assign, ts: Number.MAX_SAFE_INTEGER })),
        ];
        openMoment(next, slots, extra);
      } else onClose();
    } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
    setBusy(false);
  };
  const resetMoment = async () => {
    const existing = shapeAt(moment);
    if (!existing || !confirm(`Undo your position fixes at ${minuteOf(moment)}′?`)) return;
    try { await deleteDoc(doc(db, "gameEvents", existing.id)); toast("Back to the automatic positions.", "success"); onClose(); } catch (e) { toast("Couldn't reset — " + (e?.message || "")); }
  };
  return (
    <Sheet title="Formation & positions" onClose={onClose}>
      {moments.length > 0 && (
        <>
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">Positions at</div>
          <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
            {[0, ...moments].map((m) => (
              <button key={m} onClick={() => openMoment(m)} className={`flex-shrink-0 h-9 px-3 rounded-full text-xs font-bold border ${moment === m ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={moment === m ? { backgroundColor: "#0f172a" } : undefined}>
                {m === 0 ? "Start" : `${minuteOf(m)}′`}{m && shapeAt(m) ? " ✓" : ""}
              </button>
            ))}
          </div>
        </>
      )}
      {!moment && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
          {Object.keys(FORMATIONS).map((f) => (
            <button key={f} onClick={() => changeFormation(f)} className={`flex-shrink-0 h-9 px-3 rounded-full text-xs font-bold border ${formation === f ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={formation === f ? { backgroundColor: RED } : undefined}>{f}</button>
          ))}
        </div>
      )}
      <p className="text-[12px] text-slate-500 mb-2">{picked ? "Now tap the spot to swap with." : moment ? `Who was on the field right after the ${minuteOf(moment)}′ subs. Tap a player, then another, to put them in the spots they really played.` : "Starting spots. Tap a player, then another, to swap. Then fix each sub minute above in order."}</p>
      <div className="max-w-[340px] mx-auto">
        <FormationPitch slots={shown} picked={picked} onPick={pick} renderSpot={(sl) => (
          <>
            <span className={`rounded-full ${picked === sl.id ? "ring-4 ring-yellow-300" : "ring-2 ring-white/70"}`}><Face p={playerById[sl.uid] || { initials: "–" }} size={30} /></span>
            <span className="mt-0.5 text-[9px] font-black text-white/80">{sl.label}</span>
            <span className="text-[10px] font-bold text-white leading-tight drop-shadow">{sl.uid ? shortName(playerById[sl.uid]?.name) : "Empty"}</span>
          </>
        )} />
      </div>
      <button onClick={save} disabled={busy} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-50" style={{ backgroundColor: RED }}>
        {busy ? "…" : moment ? `Save ${minuteOf(moment)}′${moments.find((m) => m > moment) != null ? " & next" : ""}` : moments.length ? "Save start & next" : "Save positions"}
      </button>
      {moment > 0 && shapeAt(moment) && <button onClick={resetMoment} className="w-full mt-2 text-xs font-bold text-slate-500 py-2">Undo fixes at {minuteOf(moment)}′</button>}
    </Sheet>
  );
}

// Read-only: the starting formation with each spot's starter and the subs
// who took that spot after them.
function FormationCard({ game, events, playerById, onEdit }) {
  if (!Array.isArray(game.slots) || !game.slots.length) return null;
  const { bySlot } = slotTimeline(game.slots, events, clockMs(game.clock));
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 sheet-keep">
      <div className="flex items-center justify-between mb-2">
        <h4 className="font-bold text-sm text-slate-900">Formation · {game.formation || "Custom"}</h4>
        {onEdit && <button onClick={onEdit} className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-600">Edit positions</button>}
      </div>
      <div className="max-w-[360px] mx-auto">
        <FormationPitch slots={game.slots} renderSpot={(sl) => {
          const spells = bySlot[sl.id] || [];
          const first = spells[0];
          return (
            <>
              <span className="text-[9px] font-black text-white/80">{sl.label}</span>
              <span className="text-[11px] font-black text-white leading-tight drop-shadow">{first ? shortName(playerById[first.uid]?.name) || "?" : "—"}</span>
              {spells.slice(1).map((sp, i) => (
                <span key={i} className={`text-[9px] font-semibold leading-tight drop-shadow ${sp.moved ? "text-sky-200" : "text-yellow-200"}`}>{sp.moved ? "↔" : "↳"} {shortName(playerById[sp.uid]?.name) || "?"} {minuteOf(sp.from)}′</span>
              ))}
            </>
          );
        }} />
      </div>
      <p className="text-[10px] text-slate-400 mt-1.5">↳ = came on in that spot · ↔ = moved into that spot. Passes are read as forward / back / sideways from these spots.</p>
    </div>
  );
}

// A player grid split into position sections (Goalkeepers, Defenders,
// Midfielders, Forwards, then anyone without a position), using the roster
// positions on `players.groups`. renderItem(p) draws one tile.
const POS_SECTIONS = [["GK", "Goalkeepers"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["FWD", "Forwards"], ["NONE", "No position"]];
const ByPosition = ({ list, players, gridClass = "grid grid-cols-3 gap-2", children: renderItem }) => {
  const posOf = {};
  for (const [k] of POS_SECTIONS) for (const p of players?.groups?.[k] || []) posOf[p.id] = k;
  const sections = POS_SECTIONS.map(([k, label]) => [label, list.filter((p) => (posOf[p.id] || "NONE") === k)]).filter(([, l]) => l.length);
  if (!sections.length) return <p className="text-sm text-slate-400 text-center py-4">No players here.</p>;
  return sections.map(([label, l]) => (
    <div key={label} className="mb-2.5 last:mb-0">
      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 px-0.5">{label} <span className="text-slate-300">{l.length}</span></div>
      <div className={gridClass}>{l.map(renderItem)}</div>
    </div>
  ));
};

// Bottom sheet that sits above everything (incl. the live tracker).
const Sheet = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[70] bg-black/50 flex items-end justify-center" onClick={onClose} role="dialog" aria-label={title}>
    <div className="w-full max-w-md bg-white rounded-t-3xl p-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-base text-slate-900">{title}</h3>
        <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
      </div>
      {children}
    </div>
  </div>
);

// Attacking half of a pitch (goal at the top). Used to tap a shot location
// and to draw shot maps. x, y are 0..1 inside this half.
const HalfPitch = ({ onTap, shots = [], className = "" }) => {
  const ref = useRef(null);
  const tap = (e) => {
    if (!onTap) return;
    const r = ref.current.getBoundingClientRect();
    onTap({ x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  return (
    <svg ref={ref} viewBox="0 0 100 70" className={`w-full rounded-2xl ${onTap ? "cursor-crosshair" : ""} ${className}`} style={{ background: "linear-gradient(180deg,#2E7D46,#276b3c)", touchAction: "manipulation" }} onClick={tap}>
      <g fill="none" stroke="rgba(255,255,255,.7)" strokeWidth=".6">
        <rect x="2" y="2" width="96" height="66" />
        <rect x="22" y="2" width="56" height="20" />
        <rect x="38" y="2" width="24" height="7" />
        <path d="M40 22 A10 10 0 0 0 60 22" />
        <path d="M38 68 A12 12 0 0 1 62 68" />
        <rect x="44" y="0.4" width="12" height="1.6" fill="rgba(255,255,255,.85)" />
      </g>
      <circle cx="50" cy="15" r=".8" fill="rgba(255,255,255,.8)" />
      {shots.map((s, i) => (
        <circle key={s.id || i} cx={2 + s.x * 96} cy={2 + s.y * 66} r={s.type === "goal" ? 2.4 : 1.8}
          fill={s.type === "goal" ? "#facc15" : s.type === "shot_on" ? "#fff" : "rgba(255,255,255,.15)"}
          stroke={s.type === "goal" ? "#854d0e" : "#fff"} strokeWidth=".5" />
      ))}
    </svg>
  );
};

const ShotLegend = () => (
  <div className="flex justify-center gap-4 text-[11px] text-slate-500 mt-2">
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-yellow-400 border border-yellow-800" />Goal</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-400" />On target</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full border border-slate-400" />Off target</span>
  </div>
);

const TONE = {
  goal: "bg-yellow-400 text-yellow-950",
  good: "bg-emerald-50 text-emerald-800 border border-emerald-200",
  bad: "bg-slate-100 text-slate-700",
  plain: "bg-white text-slate-800 border border-slate-200",
  yellow: "bg-yellow-100 text-yellow-900 border border-yellow-300",
  red: "bg-red-100 text-red-800 border border-red-200",
};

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
      <p className="text-[12px] text-slate-500 mb-2">{single ? "Their replaced player's spot is picked. Tap another spot if they're playing somewhere else — whoever is there shifts over." : "Each sub starts in the spot of the player they replaced. Tap a different spot to switch."}</p>
      <div className="space-y-2.5">
        {pairs.map((pr) => (
          <div key={pr.inUid} className="rounded-2xl border border-slate-200 p-2.5">
            <div className="text-sm font-black text-slate-900 mb-1.5">{nm(pr.inUid)}{pr.outUid !== "__none__" && <span className="font-semibold text-slate-400"> for {nm(pr.outUid)}</span>}</div>
            <div className="flex flex-wrap gap-1.5">
              {options.map((sl) => {
                const on = assign[pr.inUid] === sl.id;
                return (
                  <button key={sl.id} onClick={() => pick(pr.inUid, sl.id)} className={`h-10 min-w-[44px] px-3 rounded-full text-xs font-black border ${on ? "text-white border-transparent" : "bg-white border-slate-200 text-slate-700"}`} style={on ? { backgroundColor: RED } : undefined}>{sl.label}</button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <button onClick={() => onConfirm(assign)} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black" style={{ backgroundColor: RED }}>{single ? "Make the sub" : `Make ${pairs.length} subs`}</button>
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

function LiveTracker({ game, events, players, playerById, gkIds = [], user, onClose }) {
  const [now, setNow] = useState(nowMs);
  const [who, setWho] = useState(null);         // player whose full action sheet is open
  const [spotFor, setSpotFor] = useState(null); // { uid, type, passer } waiting for a shot location
  const [assistFor, setAssistFor] = useState(null); // { scorer, passer } → pick assist
  const [subStep, setSubStep] = useState(null); // null | { out } (picking who comes on)
  const [massSub, setMassSub] = useState(null); // null | { off: [uid], on: [uid] } — several subs at once
  const [placeSubs, setPlaceSubs] = useState(null); // null | [{ outUid, inUid }] — picking each sub's spot
  const offline = useOffline();
  const [moreOpen, setMoreOpen] = useState(false);
  const [pickFor, setPickFor] = useState(false); // "More → stat for a player" picker
  const [startersOpen, setStartersOpen] = useState(false);
  const [formationOpen, setFormationOpen] = useState(false);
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
  ["GK", "DEF", "MID", "FWD", "NONE"].forEach((k, i) => (players.groups?.[k] || []).forEach((p) => { posRank[p.id] = i; }));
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
  const add = (type, extra = {}) => {
    buzz();
    addDoc(collection(db, "gameEvents"), {
      teamId: game.teamId, gameId: game.id, type, ms: clockMs(game.clock), half: game.clock?.half || 1,
      ts: nowMs(), by: user.uid, byName: user.name || "", createdAt: serverTimestamp(), ...extra,
    }).catch((e) => toast("Couldn't save — " + (e?.message || "")));
  };
  const hasSpots = Array.isArray(game.slots) && game.slots.length > 0;
  // Record one or several subs (with each one's spot when a formation is set).
  const makeSubs = (pairs, assign = {}) => {
    const batch = pairs.length > 1 ? `b${nowMs()}` : null;
    pairs.forEach((pr) => add("sub", { ...pr, ...(assign[pr.inUid] ? { slotId: assign[pr.inUid] } : {}), ...(batch ? { subBatch: batch } : {}) }));
    if (owner.uid && pairs.some((pr) => pr.outUid === owner.uid)) give("us", null, { auto: false }); // the player on the ball left
    const one = pairs[0];
    toast(pairs.length > 1 ? `${pairs.length} subs made` : one.outUid === "__none__" ? `${shortName(playerById[one.inUid]?.name)} on` : `${shortName(playerById[one.inUid]?.name)} on for ${shortName(playerById[one.outUid]?.name)}`, "success");
  };
  const startSubs = (pairs) => { if (hasSpots) setPlaceSubs(pairs); else makeSubs(pairs); };

  // Move the ball. `auto` = also record won/lost/pass for the change.
  const give = (side, uid = null, { auto = true } = {}) => {
    const t = nowMs();
    const next = { side, uid: side === "us" ? uid : null };
    if (next.side === owner.side && next.uid === owner.uid) return;
    // First tap = kick off; and after halftime the first tap restarts the
    // clock for the 2nd half (as the halftime message says).
    const startClock = !running && (clockMs(game.clock, t) === 0 || (game.clock?.half === 2 && !events.some((e) => e.half === 2)));
    const patch = { possession: takeBall(game.possession, side, uid, running || startClock, t) };
    if (startClock) patch.clock = { ...game.clock, running: true, startedAt: t };
    save(patch);
    if (auto) possessionEvents(owner, next).forEach(({ type, ...extra }) => add(type, extra));
    else buzz();
  };
  const tapPlayer = (p) => {
    if (!running && clockMs(game.clock) > 0) toast("Clock is paused — tap it to restart. The ball is marked anyway.", "info");
    give("us", p.id);
  };

  const toggleClock = () => {
    buzz();
    const t = nowMs();
    if (running) save({ clock: { ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t) }, possession: pausePossession(game.possession, t) });
    else save({ clock: { ...game.clock, running: true, startedAt: t }, possession: resumePossession(game.possession, t) });
  };
  const stopPossession = (t) => ({ ...switchPossession(game.possession, null, t), resume: null, carrier: null });
  const endHalf = () => {
    const t = nowMs();
    const half = game.clock?.half || 1;
    if (half >= 2) {
      if (!confirm(`End the game? Final score ${sc.us}–${sc.them}.`)) return;
      save({ status: "final", tracker: null, clock: { ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t) }, possession: stopPossession(t) });
      onClose();
      return;
    }
    if (!confirm(`Halftime? The clock stops at ${fmtClock(clockMs(game.clock, t))} and the 2nd half starts when you restart it.`)) return;
    save({ clock: { ...game.clock, running: false, startedAt: null, elapsedMs: clockMs(game.clock, t), half: 2 }, possession: { ...stopPossession(t), half: 2 } });
    toast("Halftime. Tap the player who kicks off, or the clock, to start the 2nd half.", "success");
  };
  // Mistake fixes (More sheet): back to the 1st half, set the clock.
  const backToFirstHalf = () => {
    if (!confirm("Go back to the 1st half? (Use this if Halftime was tapped by mistake.)")) return;
    save({ clock: { ...game.clock, half: 1 }, possession: { ...(game.possession || {}), half: 1 } });
    setMoreOpen(false);
    toast("Back in the 1st half. Tap the clock to keep going.", "success");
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
  const undo = () => {
    // Position fixes (made in Formation / Fix subs) are not plays to undo.
    const last = [...events].filter((e) => e.type !== "shape" && e.type !== "move").sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
    if (!last) return;
    buzz();
    const del = (e) => deleteDoc(doc(db, "gameEvents", e.id)).catch((err) => toast("Couldn't undo — " + (err?.message || "")));
    // Several subs made at once share a subBatch: undo them together.
    if (last.subBatch) {
      const group = events.filter((e) => e.subBatch === last.subBatch);
      group.forEach(del);
      toast(`Undid ${group.length} subs`, "success");
      return;
    }
    del(last);
    // A won/lost/pass tap also moved the ball: put it back.
    if (last.prevSide !== undefined) save({ possession: takeBall(game.possession, last.prevSide, last.prevUid, running) });
    const p = playerById[last.uid];
    toast(`Undid: ${ACTION_LABEL[last.type] || last.type}${p ? ` — ${shortName(p.name)}` : ""}`, "success");
  };

  // Shots / goals by the player on the ball (or anyone, from their sheet).
  const shoot = (uid, type) => {
    setWho(null);
    setSpotFor({ uid, type, passer: lastPasserTo(events, uid) });
  };
  const placeShot = (spot) => {
    const { uid, type, passer } = spotFor;
    setSpotFor(null);
    add(type, { uid, ...(spot || {}) });
    if (type === "goal") { setAssistFor({ scorer: uid, passer }); return; }
    if (passer) { add("key_pass", { uid: passer }); toast(`Key pass: ${shortName(playerById[passer]?.name)}`, "success"); }
    give("them", null, { auto: false }); // goal kick / keeper's ball — not a turnover
  };
  const pickAssist = (uid) => {
    if (uid) add("assist", { uid });
    setAssistFor(null);
    give("them", null, { auto: false }); // they kick off
  };
  const pickAction = (a) => {
    const uid = who.id;
    if (a.needsSpot) { shoot(uid, a.id); return; }
    setWho(null);
    add(a.id, { uid });
  };
  const oppGoal = () => {
    if (!confirm(`Goal for ${game.opponent || "the opponent"}?`)) return;
    add("opp_goal");
    give("us", null, { auto: false }); // our kick off: tap who takes it
  };
  const oppShot = () => add("opp_shot");
  const save_ = () => {
    if (!keeper) { setPickFor("save"); return; }
    add("save", { uid: keeper.id });
    give("us", keeper.id, { auto: false });
    toast(`Save: ${shortName(keeper.name)}`, "success");
  };

  const half = game.clock?.half || 1;
  const spotTimeline = useMemo(() => (Array.isArray(game.slots) && game.slots.length ? slotTimeline(game.slots, events) : null), [game.slots, events]);
  const spotLabelOf = (uid) => spotTimeline?.slotAt(uid, clockMs(game.clock, now))?.label || "";
  const tile = (p) => {
    const l = lines[p.id];
    const spot = spotLabelOf(p.id);
    const bits = l ? [l.goal && `${l.goal}G`, l.assist && `${l.assist}A`, l.shots && `${l.shots}Sh`, l.pass && `${l.pass}P`].filter(Boolean).join(" · ") : "";
    const has = carrier?.id === p.id;
    return (
      <button key={p.id} onClick={() => tapPlayer(p)} onContextMenu={(e) => { e.preventDefault(); setWho(p); }}
        className={`relative rounded-2xl border shadow-sm active:scale-[.97] transition flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 min-h-[68px] ${has ? "border-transparent text-white" : "bg-white border-slate-200 active:bg-slate-50"}`}
        style={has ? { backgroundColor: RED } : undefined}>
        {has && <span className="absolute top-1 right-1.5 text-sm" aria-label="has the ball">⚽</span>}
        {spot && <span className={`absolute top-1 left-1.5 text-[9px] font-black ${has ? "text-white/80" : "text-slate-400"}`}>{spot}</span>}
        <span className={has ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={30} /></span>
        <span className={`text-[13px] font-bold leading-tight text-center break-words ${has ? "" : "text-slate-900"}`}>{shortName(p.name)}</span>
        <span className={`text-[10px] font-semibold h-3 leading-none ${has ? "text-white/80" : "text-slate-400"}`}>{bits}</span>
      </button>
    );
  };
  const oppHas = owner.side === "them";
  return (
    <div data-no-reload className="fixed inset-0 z-[60] bg-slate-50 flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      {lock !== "mine" && game.tracker?.uid && game.tracker.uid !== user.uid && game.status !== "final" && (
        <div className="absolute inset-0 z-[80] bg-slate-900/85 flex items-center justify-center p-6" role="dialog" aria-label="Someone else is tracking">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center text-white text-[11px] font-black animate-pulse" style={{ backgroundColor: RED }}>LIVE</div>
            <h3 className="font-black text-lg text-slate-900 leading-tight">
              {game.tracker?.from === user.uid ? `${game.tracker?.name || "Someone"} took over tracking` : lock === "free" ? `${game.tracker?.name || "Someone"} was tracking — their phone has gone quiet` : `${game.tracker?.name || "Someone"} is tracking this game`}
            </h3>
            <p className="text-[13px] text-slate-500 leading-snug">Only one phone records at a time so nothing gets counted twice. You can watch every stat come in live.</p>
            <button onClick={onClose} className="w-full h-12 rounded-2xl text-white font-black" style={{ backgroundColor: RED }}>Watch live</button>
            <button onClick={takeOver} className="w-full h-11 rounded-2xl font-bold text-slate-700 bg-slate-100">Take over tracking</button>
          </div>
        </div>
      )}
      {offline && <div role="status" className="bg-amber-400 text-slate-900 text-[12px] font-bold text-center px-3 py-1.5">No signal — keep tapping. Everything is saved on this phone and sent when you're back online.</div>}
      {/* Score + clock */}
      <div className="text-white px-3 pt-2 pb-2.5" style={{ backgroundColor: RED }}>
        <div className="flex items-center justify-between">
          <button onClick={onClose} aria-label="Close tracker" className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center"><ChevronLeft className="w-5 h-5" /></button>
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/80">{half === 1 ? "1st half" : "2nd half"}</div>
          <button onClick={endHalf} className="text-[11px] font-bold uppercase tracking-wider px-3 h-10 rounded-full bg-white/15">{half === 1 ? "Halftime" : "End game"}</button>
        </div>
        <div className="flex items-center justify-center gap-4 mt-0.5">
          <div className="text-center"><div className="text-[11px] font-bold text-white/80">BRO</div><div className="text-4xl font-black leading-none tabular-nums">{sc.us}</div></div>
          <button onClick={toggleClock} className="flex flex-col items-center px-4 py-1.5 rounded-2xl bg-white/15 active:bg-white/25 min-w-[112px]" aria-label={running ? "Pause clock" : "Start clock"}>
            <span className="text-2xl font-black tabular-nums leading-tight">{fmtClock(ms)}</span>
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-white/85">{running ? <><Pause className="w-3 h-3" /> Pause</> : <><Play className="w-3 h-3" /> {ms ? "Resume" : "Kick off"}</>}</span>
          </button>
          <div className="text-center"><div className="text-[11px] font-bold text-white/80">{abbr(game.opponent)}</div><div className="text-4xl font-black leading-none tabular-nums">{sc.them}</div></div>
        </div>
        <div className="h-1.5 rounded-full bg-white/25 mt-2 overflow-hidden"><div className="h-full bg-white" style={{ width: `${poss.usPct ?? 50}%` }} /></div>
        <div className="flex justify-between text-[10px] font-bold text-white/80 mt-1"><span>Possession {poss.usPct ?? "–"}%</span><span>{poss.usPct == null ? "–" : 100 - poss.usPct}%</span></div>
      </div>

      {/* Who has the ball — the Opponent tile stays put; players scroll if needed */}
      <div className="px-3 pt-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 pb-1.5">
          {carrier ? <>⚽ {shortName(carrier.name)} has the ball</> : oppHas ? <>{game.opponent || "Opponent"} has the ball</> : <>Tap who has the ball{ms === 0 ? " — that starts the clock" : ""}</>}
        </div>
        <button onClick={() => give("them")} className={`w-full h-12 mb-2 rounded-2xl font-black uppercase tracking-wide text-sm flex items-center justify-center gap-2 active:scale-[.99] transition ${oppHas ? "text-white shadow" : "bg-white text-slate-600 border border-slate-200"}`} style={oppHas ? { backgroundColor: "#334155" } : undefined}>
          {oppHas && <span>⚽</span>}{game.opponent || "Opponent"}{oppHas ? "" : " — tap when they have it"}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-2">
        <div className="grid grid-cols-3 gap-1.5">
          {fieldPlayers.map(tile)}
          {fieldPlayers.length === 0 && <p className="col-span-3 text-sm text-slate-400 text-center py-6">No starters set. Use Sub to put players on.</p>}
        </div>
        <p className="text-[10px] text-slate-400 text-center mt-2">Won/lost ball and passes are counted automatically. Press and hold a player for more stats.</p>
      </div>

      {/* Actions for whoever has the ball */}
      <div className="bg-white border-t border-slate-200 px-2 pt-2">
        {carrier ? (
          <div className="grid grid-cols-4 gap-1.5">
            <button onClick={() => shoot(carrier.id, "goal")} className={`h-14 rounded-xl text-sm font-black ${TONE.goal}`}>⚽ Goal</button>
            <button onClick={() => shoot(carrier.id, "shot_on")} className={`h-14 rounded-xl text-[12px] font-bold leading-tight ${TONE.good}`}>Shot on<br />target</button>
            <button onClick={() => shoot(carrier.id, "shot_off")} className={`h-14 rounded-xl text-[12px] font-bold leading-tight ${TONE.plain}`}>Shot off<br />target</button>
            <button onClick={() => setWho(carrier)} className="h-14 rounded-xl text-[12px] font-bold bg-slate-100 text-slate-700 leading-tight">More<br />stats</button>
          </div>
        ) : oppHas ? (
          <div className="grid grid-cols-4 gap-1.5">
            <button onClick={oppShot} className="h-14 rounded-xl text-[12px] font-bold bg-slate-100 text-slate-700 leading-tight">Opp<br />shot</button>
            <button onClick={oppGoal} className="h-14 rounded-xl text-[12px] font-black bg-slate-800 text-white leading-tight">Opp<br />goal</button>
            <button onClick={save_} className={`h-14 rounded-xl text-[12px] font-bold leading-tight ${TONE.good}`}>Save{keeper ? <><br />{shortName(keeper.name)}</> : ""}</button>
            <button onClick={() => add("opp_corner")} className="h-14 rounded-xl text-[12px] font-bold bg-slate-100 text-slate-700 leading-tight">Their<br />corner</button>
          </div>
        ) : (
          <p className="h-14 flex items-center justify-center text-sm text-slate-400">Tap the player on the ball (or {game.opponent || "Opponent"})</p>
        )}
        <div className="grid grid-cols-3 gap-1.5 pt-1.5 pb-[calc(8px+env(safe-area-inset-bottom))]">
          <button onClick={undo} disabled={!events.length} className="h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold disabled:opacity-40"><Undo2 className="w-4 h-4" />Undo</button>
          <button onClick={() => setSubStep({})} className="h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold"><ArrowLeftRight className="w-4 h-4" />Sub</button>
          <button onClick={() => setMoreOpen(true)} className="h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold"><Flag className="w-4 h-4" />More</button>
        </div>
      </div>

      {who && (
        <Sheet title={who.name} onClose={() => setWho(null)}>
          <button onClick={() => pickAction(PLAYER_ACTIONS[0])} className={`w-full h-16 rounded-2xl text-lg font-black mb-2 active:scale-[.98] ${TONE.goal}`}>⚽ Goal</button>
          <div className="grid grid-cols-2 gap-2">
            {PLAYER_ACTIONS.slice(1).map((a) => (
              <button key={a.id} onClick={() => pickAction(a)} className={`h-14 rounded-2xl text-[15px] font-bold active:scale-[.98] ${TONE[a.tone]}`}>{a.label}</button>
            ))}
          </div>
        </Sheet>
      )}

      {spotFor && (
        <Sheet title={`Where was the ${spotFor.type === "goal" ? "goal" : "shot"} from?`} onClose={() => placeShot(null)}>
          <HalfPitch onTap={placeShot} />
          <button onClick={() => placeShot(null)} className="w-full h-12 mt-3 rounded-2xl text-sm font-bold text-slate-500 bg-slate-100">Skip</button>
        </Sheet>
      )}

      {assistFor && (
        <Sheet title="Assist by?" onClose={() => pickAssist(null)}>
          {assistFor.passer && playerById[assistFor.passer] && (
            <button onClick={() => pickAssist(assistFor.passer)} className="w-full h-14 mb-2 rounded-2xl text-white font-black flex items-center justify-center gap-2" style={{ backgroundColor: RED }}>
              <Face p={playerById[assistFor.passer]} size={30} /> {shortName(playerById[assistFor.passer].name)} <span className="font-semibold text-white/80 text-xs">passed it</span>
            </button>
          )}
          <div className="grid grid-cols-3 gap-2">
            {fieldPlayers.filter((p) => p.id !== assistFor.scorer && p.id !== assistFor.passer).map((p) => (
              <button key={p.id} onClick={() => pickAssist(p.id)} className="rounded-2xl border border-slate-200 py-2 flex flex-col items-center gap-1 active:bg-slate-50">
                <Face p={p} size={34} /><span className="text-xs font-bold text-slate-800 text-center leading-tight">{shortName(p.name)}</span>
              </button>
            ))}
          </div>
          <button onClick={() => pickAssist(null)} className="w-full h-12 mt-3 rounded-2xl text-sm font-bold text-slate-500 bg-slate-100">No assist</button>
        </Sheet>
      )}

      {pickFor && (
        <Sheet title={pickFor === "save" ? "Who made the save?" : "Stat for which player?"} onClose={() => setPickFor(false)}>
          <ByPosition list={fieldPlayers} players={players}>
            {(p) => (
              <button key={p.id} onClick={() => {
                setPickFor(false);
                if (pickFor === "save") { add("save", { uid: p.id }); give("us", p.id, { auto: false }); return; }
                setWho(p);
              }} className="rounded-2xl border border-slate-200 py-2 flex flex-col items-center gap-1 active:bg-slate-50">
                <Face p={p} size={34} /><span className="text-xs font-bold text-slate-800 text-center leading-tight">{shortName(p.name)}</span>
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
              }} className="rounded-2xl border border-slate-200 py-2 flex flex-col items-center gap-1 active:bg-slate-50">
                <Face p={p} size={34} /><span className="text-xs font-bold text-slate-800 text-center leading-tight">{shortName(p.name)}</span>
              </button>
            )}
          </ByPosition>
          {!subStep.out && (
            <button onClick={() => { setSubStep(null); setMassSub({ off: [], on: [] }); }} className="w-full h-12 mt-3 rounded-2xl text-sm font-black text-white" style={{ backgroundColor: RED }}>Several subs at once</button>
          )}
          {!subStep.out && bench.length > 0 && fieldPlayers.length < 11 && (
            <button onClick={() => setSubStep({ out: "__none__" })} className="w-full h-12 mt-3 rounded-2xl text-sm font-bold text-slate-600 bg-slate-100">Just add a player (no one off)</button>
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
            <button key={p.id} onClick={() => toggle(key, p.id)} className={`relative rounded-2xl border py-2 flex flex-col items-center gap-1 ${sel ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={sel ? { backgroundColor: key === "off" ? "#475569" : RED } : undefined}>
              {sel && <span className="absolute top-1 right-1.5 text-[10px] font-black">{n}</span>}
              <Face p={p} size={30} /><span className="text-[11px] font-bold text-center leading-tight">{shortName(p.name)}</span>
            </button>
          );
        };
        const confirmSubs = () => {
          startSubs(on.map((inUid, i) => ({ outUid: off[i] || "__none__", inUid })));
          setMassSub(null);
        };
        return (
          <Sheet title="Several subs at once" onClose={() => setMassSub(null)}>
            <p className="text-[12px] text-slate-500 mb-2">Tap everyone coming <b>off</b>, then everyone coming <b>on</b>. They're paired in the order you tap (1 for 1, 2 for 2…).</p>
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">Coming off · {off.length}</div>
            <ByPosition list={fieldPlayers} players={players}>{(p) => tile(p, "off", off.indexOf(p.id) + 1)}</ByPosition>
            <div className="text-[11px] font-black uppercase tracking-wider mt-3 mb-1" style={{ color: RED }}>Coming on · {on.length}</div>
            <ByPosition list={bench} players={players}>{(p) => tile(p, "on", on.indexOf(p.id) + 1)}</ByPosition>
            {on.length > 0 && on.length < off.length && <p className="text-[12px] text-amber-700 font-semibold mt-2">Pick {off.length - on.length} more coming on.</p>}
            {on.length - off.length > room && <p className="text-[12px] text-amber-700 font-semibold mt-2">That would put more than 11 on the field — pick who's coming off.</p>}
            <button onClick={confirmSubs} disabled={!ok} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-40" style={{ backgroundColor: RED }}>
              {ok ? (hasSpots ? "Next: positions" : `Make ${on.length} sub${on.length === 1 ? "" : "s"}`) : "Pick players"}
            </button>
          </Sheet>
        );
      })()}

      {placeSubs && <PlaceSubsSheet game={game} events={events} pairs={placeSubs} playerById={playerById} onClose={() => setPlaceSubs(null)} onConfirm={(assign) => { makeSubs(placeSubs, assign); setPlaceSubs(null); }} />}
      {startersOpen && <EditStartersSheet game={game} players={players} onClose={() => setStartersOpen(false)} />}
      {formationOpen && <FormationSheet game={game} events={events} players={players} playerById={playerById} onClose={() => setFormationOpen(false)} />}
      {moreOpen && (
        <Sheet title="More" onClose={() => setMoreOpen(false)}>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <button onClick={setClock} className="h-11 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Set the clock</button>
            {half === 2 ? <button onClick={backToFirstHalf} className="h-11 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Back to 1st half</button> : <span />}
            <button onClick={() => { setMoreOpen(false); setStartersOpen(true); }} className="h-11 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Fix the starting 11</button>
            <button onClick={() => { setMoreOpen(false); setFormationOpen(true); }} className="h-11 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Formation & positions</button>
            {game.shareId && <button onClick={() => { setMoreOpen(false); shareGamecast(game); }} className="col-span-2 h-11 rounded-2xl text-sm font-bold text-white" style={{ backgroundColor: RED }}>Share the gamecast link</button>}
          </div>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <button onClick={() => { setMoreOpen(false); setPickFor("stat"); }} className="col-span-2 h-12 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Stat for any player (foul, card, save…)</button>
            <button onClick={() => { add("corner"); setMoreOpen(false); }} className="h-12 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Our corner</button>
            <button onClick={() => { add("opp_corner"); setMoreOpen(false); }} className="h-12 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700">Their corner</button>
            <button onClick={() => { oppShot(); setMoreOpen(false); }} className="h-12 rounded-2xl bg-slate-100 text-sm font-bold text-slate-700 leading-tight">Opponent shot<span className="block text-[10px] font-semibold text-slate-400">missed or blocked (a Save counts itself)</span></button>
            <button onClick={() => { setMoreOpen(false); oppGoal(); }} className="h-12 rounded-2xl bg-slate-800 text-sm font-bold text-white">Opponent goal</button>
          </div>
          <EventFeed events={events} playerById={playerById} canDelete people={players} />
        </Sheet>
      )}
    </div>
  );
}

// ─── Event list (newest first) ─────────────────────────────────────────────
// Tap a row (when you can edit) to put the stat on a different player.
const EDITABLE_PLAYER_STAT = new Set(["goal", "shot_on", "shot_off", "assist", "key_pass", "won", "lost", "save", "foul", "yellow", "red"]);
function EventFeed({ events, playerById, canDelete, people = [] }) {
  const [fixing, setFixing] = useState(null);
  const list = [...events].filter((e) => e.type !== "shape").sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (!list.length) return <p className="text-sm text-slate-400 text-center py-4">Nothing recorded yet.</p>;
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
    try { await deleteDoc(doc(db, "gameEvents", e.id)); } catch (err) { toast("Couldn't delete — " + (err?.message || "")); }
  };
  return (
    <ul className="divide-y divide-slate-100">
      {list.map((e) => {
        const who = e.type === "sub"
          ? `${shortName(playerById[e.inUid]?.name) || "?"} on${e.outUid && e.outUid !== "__none__" ? ` for ${shortName(playerById[e.outUid]?.name) || "?"}` : ""}`
          : e.type === "pass" ? `${shortName(playerById[e.uid]?.name) || "?"} → ${shortName(playerById[e.toUid]?.name) || "?"}`
            : (playerById[e.uid] ? shortName(playerById[e.uid].name) : "");
        return (
          <li key={e.id} className="flex items-center gap-2 py-2">
            <span className="w-9 text-[11px] font-bold text-slate-400 tabular-nums">{minuteOf(e.ms || 0)}′</span>
            <button type="button" disabled={!canFix(e)} onClick={() => setFixing(e)} className="flex-1 min-w-0 text-left text-sm text-slate-800 disabled:cursor-default"><span className="font-semibold">{ACTION_LABEL[e.type] || e.type}</span>{who ? <span className={canFix(e) ? "text-slate-500 underline decoration-dotted" : "text-slate-500"}> · {who}</span> : null}</button>
            {canDelete && <button onClick={() => del(e)} aria-label="Delete" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 active:bg-slate-100"><Trash2 className="w-4 h-4" /></button>}
          </li>
        );
      })}
      {fixing && (
        <Sheet title={fixing.type === "pass" ? "Fix this pass" : `${ACTION_LABEL[fixing.type]} — who was it?`} onClose={() => setFixing(null)}>
          {(fixing.type === "pass" ? [["uid", "Passed by"], ["toUid", "Passed to"]] : [["uid", null]]).map(([field, label]) => (
            <div key={field} className={label ? "mb-3" : ""}>
              {label && <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">{label}</div>}
              <div className="grid grid-cols-3 gap-2">
                {people.map((p) => {
                  const cur = p.id === fixing[field];
                  return (
                    <button key={p.id} onClick={() => reassign(field, p.id)} className={`rounded-2xl border py-2 flex flex-col items-center gap-1 ${cur ? "border-transparent text-white" : "border-slate-200 active:bg-slate-50"}`} style={cur ? { backgroundColor: RED } : undefined}>
                      <Face p={p} size={30} /><span className="text-xs font-bold text-center leading-tight">{shortName(p.name)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </Sheet>
      )}
    </ul>
  );
}

// ─── Stats table ───────────────────────────────────────────────────────────
const COLS = [
  ["games", "GP"], ["minutes", "Min"], ["goal", "G"], ["assist", "A"], ["shots", "Sh"], ["shot_on", "SOT"],
  ["pass", "Pas"], ["key_pass", "KP"], ["won", "Won"], ["lost", "Lost"], ["save", "Sv"], ["yellow", "YC"],
];
function StatsTable({ lines, playerById, season = false, highlightUid = null, print = false, onPick }) {
  const [sort, setSort] = useState("goal");
  const cols = season ? COLS : COLS.filter(([k]) => k !== "games");
  const rows = Object.entries(lines)
    .map(([uid, l]) => ({ uid, p: playerById[uid], l }))
    .filter((r) => r.p)
    .sort((a, b) => (b.l[sort] - a.l[sort]) || String(a.p.name).localeCompare(String(b.p.name)));
  if (!rows.length) return <p className="text-sm text-slate-400 text-center py-4">No player stats yet.</p>;
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-slate-400">
            <th className={`text-left font-bold py-2 pl-1 bg-white ${print ? "" : "sticky left-0"}`}>Player</th>
            {cols.map(([k, label]) => (
              <th key={k} className="font-bold px-1.5 py-2">
                {print ? label : <button onClick={() => setSort(k)} className={sort === k ? "text-slate-900 underline" : ""}>{label}</button>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ uid, p, l }) => (
            <tr key={uid} className={`border-t border-slate-100 ${uid === highlightUid ? "bg-yellow-50" : ""}`}>
              <td onClick={onPick ? () => onPick(uid) : undefined} className={`py-2 pl-1 pr-2 font-semibold whitespace-nowrap ${onPick ? "text-slate-900 underline decoration-slate-300 cursor-pointer" : "text-slate-800"} ${print ? "" : "sticky left-0"} ${uid === highlightUid ? "bg-yellow-50" : "bg-white"}`}>{print ? p.name : shortName(p.name)}{uid === highlightUid ? <span className="ml-1 text-[10px] font-black text-yellow-700">YOU</span> : null}</td>
              {cols.map(([k]) => <td key={k} className={`text-center px-1.5 ${l[k] ? "text-slate-900" : "text-slate-300"}`}>{l[k]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Bar = ({ label, us, them, pct = false }) => {
  const total = (us || 0) + (them || 0);
  const w = pct ? us : total ? Math.round((us / total) * 100) : 50;
  return (
    <div className="py-1.5">
      <div className="flex justify-between text-sm font-bold text-slate-800 tabular-nums"><span>{pct ? `${us}%` : us}</span><span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">{label}</span><span>{pct ? `${100 - us}%` : them}</span></div>
      <div className="h-1.5 rounded-full bg-slate-200 mt-1 overflow-hidden"><div className="h-full" style={{ width: `${w}%`, backgroundColor: RED }} /></div>
    </div>
  );
};

// ─── Report: printable sheet (→ PDF) ───────────────────────────────────────
// Same pipeline as practice PDFs (lib/sharePdf renders #print-sheet page by
// page). highlightUid = a player viewing their own report.
// A plain, printable timeline (oldest first) for the PDF.
function PrintTimeline({ events, playerById }) {
  const nm = (u) => shortName(playerById[u]?.name) || "?";
  const list = [...events].filter((e) => e.type !== "shape").sort((a, b) => (a.ms || 0) - (b.ms || 0) || (a.ts || 0) - (b.ts || 0));
  if (!list.length) return <p className="text-sm text-slate-400">Nothing recorded.</p>;
  return (
    <ol className="text-[11px] leading-snug" style={{ columnCount: 2, columnGap: "1.5rem" }}>
      {list.map((e) => {
        const who = e.type === "sub" ? `${nm(e.inUid)} on${e.outUid && e.outUid !== "__none__" ? ` for ${nm(e.outUid)}` : ""}`
          : e.type === "pass" ? `${nm(e.uid)} → ${nm(e.toUid)}` : e.uid ? nm(e.uid) : "";
        return (
          <li key={e.id} className="break-inside-avoid py-0.5 border-b border-slate-100">
            <span className="tabular-nums text-slate-400 inline-block w-8">{minuteOf(e.ms || 0)}′</span>
            <b>{ACTION_LABEL[e.type] || e.type}</b>{who ? <span className="text-slate-600"> · {who}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function GameReportSheet({ game, events, playerById, highlightUid, isCoach = false, onClose }) {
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
                <div className="text-[11px] font-black tracking-[0.2em] text-slate-400">GAME REPORT</div>
                <div className="text-xl font-black">{gameTitle(game)}</div>
                <div className="text-xs text-slate-500">{game.date} · {game.homeAway === "away" ? "Away" : "Home"}</div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-4xl font-black tabular-nums">{sc.us}–{sc.them}</div>
              <div className="text-xs font-black tracking-wider" style={{ color: RED }}>{game.status === "final" ? ({ W: "WIN", L: "LOSS", D: "DRAW" })[resultLetter(sc)] : "IN PROGRESS"}</div>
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
                  {[["Possession", t.possession == null ? "–" : `${t.possession}%`, t.possession == null ? "–" : `${100 - t.possession}%`], ["Shots", t.shots, t.oppShots], ["On target", t.shotsOn, t.oppShotsOn], ["Corners", t.corners, t.oppCorners], ["Fouls", t.fouls, ""], ["Cards", `${t.yellow}Y ${t.red}R`, ""]].map(([k, a, b]) => (
                    <tr key={k} className="border-b border-slate-100"><td className="py-1 text-slate-600">{k}</td><td className="py-1 text-right font-bold">{a}</td><td className="py-1 text-right text-slate-500 w-14">{b}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-slate-400 mt-1">Brophy · {game.opponent}</p>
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
            <StatsTable lines={lines} playerById={playerById} highlightUid={highlightUid} print />
          </div>

          <div className="mt-5 sheet-keep">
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
                        <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: sec.title === "Work on" ? RED : sec.title === "Keep doing" ? "#047857" : "#64748b" }}>{sec.title}</div>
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
          <div className="mt-4 pt-2 border-t border-slate-200 text-[10px] text-slate-400 sheet-footer">Brophy Soccer · recorded live in the team app</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ─── Report card image (posted to team chat) ───────────────────────────────
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
async function renderReportCard(game, events, playerById) {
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
  const res = game.status === "final" ? ({ W: "WIN", L: "LOSS", D: "DRAW" })[resultLetter(sc)] : "IN PROGRESS";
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
  // Top performers: goals + assists, then shots.
  const top = Object.entries(lines).filter(([u]) => playerById[u])
    .map(([u, l]) => ({ u, l, k: l.goal * 3 + l.assist * 2 + l.shot_on + l.key_pass + l.save }))
    .filter((r) => r.k > 0).sort((a, b) => b.k - a.k).slice(0, 3);
  if (top.length && y < H - 260) {
    y += 90; x.textAlign = "left"; x.font = font(800, 30); x.fillStyle = "#64748b"; x.fillText("STANDOUTS", 70, y);
    for (const r of top) {
      y += 54; x.font = font(700, 34); x.fillStyle = "#0f172a"; x.fillText(playerById[r.u].name, 70, y);
      const bits = [r.l.goal && `${r.l.goal}G`, r.l.assist && `${r.l.assist}A`, r.l.shot_on && `${r.l.shot_on} SOT`, r.l.key_pass && `${r.l.key_pass} KP`, r.l.save && `${r.l.save} save${r.l.save > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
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
        <button key={d.id} onClick={() => onPick(d, line)} className="h-8 px-3 rounded-full bg-white border border-red-200 text-[11px] font-bold text-slate-800 flex items-center gap-1 active:bg-red-50">
          <Plus className="w-3 h-3" style={{ color: RED }} />{d.title || d.name}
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
      <p className="text-[12px] text-slate-500 mb-3">{[drill.cat, drill.dur && `${parseInt(drill.dur, 10) || drill.dur} min`].filter(Boolean).join(" · ")}{drill.desc ? ` — ${String(drill.desc).slice(0, 140)}` : ""}</p>
      <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">Add this drill to</div>
      <button onClick={createNew} disabled={busy} className="w-full h-12 rounded-2xl text-white text-sm font-black mb-2 disabled:opacity-50" style={{ backgroundColor: RED }}>A new practice for these work-ons</button>
      <div className="space-y-1.5">
        {recent.map((p) => (
          <button key={p.id} onClick={() => addTo(p)} disabled={busy} className="w-full min-h-[44px] rounded-2xl bg-slate-100 px-3 py-2 text-left text-sm font-bold text-slate-800 disabled:opacity-50">
            {p.name || "Practice"}<span className="block text-[10px] font-semibold text-slate-400">{(p.blocks || []).length} drill{(p.blocks || []).length === 1 ? "" : "s"}</span>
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
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h4 className="font-bold text-sm text-slate-900">Game analysis</h4>
        {saved && <button onClick={run} disabled={busy} className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-600 disabled:opacity-50">{busy ? "…" : "Regenerate"}</button>}
      </div>
      {!saved ? (
        <>
          <p className="text-[12px] text-slate-500 mb-2">A plain-language breakdown of this game from the stats: result, standouts, attack, passing, turnovers, possession, subs and what to work on.</p>
          <button onClick={run} disabled={busy} className="w-full h-12 rounded-2xl text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60" style={{ backgroundColor: RED }}>
            <BarChart3 className="w-4 h-4" /> {busy ? "Analyzing…" : "Analyze game"}
          </button>
        </>
      ) : (
        <div className="space-y-3">
          {(saved.sections || []).map((sec) => sec.title === "Summary" ? (
            <p key={sec.title} className="text-[15px] font-black text-slate-900 leading-snug">{sec.lines[0]}</p>
          ) : (sec.title === "Keep doing" || sec.title === "Work on") ? (
            <div key={sec.title} className={`rounded-xl p-3 ${sec.title === "Keep doing" ? "bg-emerald-50" : "bg-red-50"}`}>
              <div className={`text-[10px] font-black uppercase tracking-wider mb-1 ${sec.title === "Keep doing" ? "text-emerald-700" : ""}`} style={sec.title === "Work on" ? { color: RED } : undefined}>{sec.title === "Keep doing" ? "✓ Keep doing" : "→ Work on"}</div>
              <ul className="space-y-2">{sec.lines.map((l, i) => (
                <li key={i} className="text-[13px] text-slate-800 leading-snug">{l}
                  {sec.title === "Work on" && <WorkOnDrills line={l} drills={drills} onPick={(drill, line) => setAddDrill({ drill, line })} />}
                </li>
              ))}</ul>
              {sec.title === "Work on" && drills.length > 0 && sec.lines.some((l) => drillsForWorkOn(l, drills).length) && <p className="text-[10px] text-slate-500 mt-2">Tap a drill to add it to a practice.</p>}
            </div>
          ) : (
            <div key={sec.title}>
              <div className="text-[10px] font-black uppercase tracking-wider mb-0.5 text-slate-500">{sec.title}</div>
              <ul className="space-y-0.5">{sec.lines.map((l, i) => <li key={i} className="text-[13px] text-slate-800 leading-snug">{l}</li>)}</ul>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button onClick={() => shareAnalysis(game, saved.text)} className="h-10 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"><Send className="w-3.5 h-3.5" /> Share</button>
            <button onClick={() => copyAnalysis(saved.text)} className="h-10 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">Copy text</button>
          </div>
          {addDrill && <AddDrillToPracticeSheet drill={addDrill.drill} line={addDrill.line} game={game} practices={practices} userUid={userUid} userName={userName} onClose={() => setAddDrill(null)} />}
          {saved.createdAt && <p className="text-[10px] text-slate-400">Analyzed {new Date(saved.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · from the tracked stats only</p>}
        </div>
      )}
    </div>
  );
}

function GameSummary({ game, events, playerById, isCoach, canRecord = isCoach, onTrack, onBack, highlightUid = null, onSendReport, people = [], userUid = "", userName = "", season = {} }) {
  const sc = score(events);
  const t = teamTotals(game, events);
  const lines = playerLines(game, events);
  const shots = events.filter((e) => isShot(e.type) && e.x != null);
  const [reportOpen, setReportOpen] = useState(false);
  const [startersOpen, setStartersOpen] = useState(false);
  const [formationOpen, setFormationOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // After the game, fixes made here flow to the public copy too. (During a
  // live game the tracking phone keeps it current.)
  usePublicGameSync(game, events, playerById, canRecord);
  const exportCsv = () => shareOrDownload(`${fileSafe(`${gameTitle(game)} ${game.date}`)}.csv`, gameCsv(game, events, playerById), "text/csv")
    .catch((e) => toast("Couldn't export — " + (e?.message || "")));
  const send = async () => {
    if (!onSendReport) return;
    if (!confirm(`Post the game report to team chat? Everyone gets a notification${game.reportSentAt ? " (it was already sent once)" : ""}.`)) return;
    setSending(true);
    try {
      const blob = await renderReportCard(game, events, playerById);
      await onSendReport(blob, reportText(game, events, playerById), `${fileSafe(gameTitle(game))}.jpg`);
      await updateDoc(doc(db, "games", game.id), { reportSentAt: new Date().toISOString() });
      toast("Report sent to the team chat.", "success");
    } catch (e) { toast("Couldn't send — " + (e?.message || "")); }
    setSending(false);
  };
  const del = async () => {
    if (!confirm(`Delete the game vs ${game.opponent} and all its stats?`)) return;
    try {
      await Promise.all(events.map((e) => deleteDoc(doc(db, "gameEvents", e.id))));
      if (game.shareId) await deleteDoc(doc(db, "publicGames", game.shareId)).catch(() => {});
      await deleteDoc(doc(db, "games", game.id));
      onBack();
    } catch (e) { toast("Couldn't delete — " + (e?.message || "")); }
  };
  return (
    <div className="px-5 pt-3 pb-8 space-y-4">
      {onBack && <button onClick={onBack} className="text-xs font-semibold text-slate-500 flex items-center gap-1"><ChevronLeft className="w-3 h-3" /> All games</button>}
      <div className="rounded-2xl text-white p-4 text-center" style={{ backgroundColor: RED }}>
        <div className="text-[11px] font-bold uppercase tracking-wider text-white/80">{game.status === "final" ? "Final" : "🔴 Live"} · {game.date} · {game.homeAway === "away" ? "Away" : "Home"}</div>
        {game.status !== "final" && (trackerStatus(game.tracker, "", nowMs()) !== "free" || game.createdByName) && (
          <div className="text-[11px] font-semibold text-white/75 mt-0.5">
            {trackerStatus(game.tracker, "", nowMs()) !== "free" ? `${game.tracker.name || "Someone"} is tracking` : `Started by ${game.createdByName}`} · updates live
          </div>
        )}
        <div className="flex items-center justify-center gap-5 mt-1">
          <div><div className="text-[11px] font-bold text-white/80">Brophy</div><div className="text-4xl font-black tabular-nums">{sc.us}</div></div>
          <div className="text-white/60 font-bold">–</div>
          <div><div className="text-[11px] font-bold text-white/80 max-w-[120px] truncate">{game.opponent}</div><div className="text-4xl font-black tabular-nums">{sc.them}</div></div>
        </div>
        {canRecord && (
          <button onClick={onTrack} className="mt-3 h-11 px-5 rounded-full bg-white text-sm font-black inline-flex items-center gap-2" style={{ color: RED }}>
            <Play className="w-4 h-4" /> {game.status === "final" ? "Edit stats" : "Open live tracker"}
          </button>
        )}
        {canRecord && game.status === "final" && (
          <button onClick={async () => {
            if (!confirm("Reopen this game as LIVE? (Use this if End game was tapped by mistake.)")) return;
            try { await updateDoc(doc(db, "games", game.id), { status: "live" }); toast("Game reopened — tap the clock to keep going.", "success"); onTrack(); } catch (e) { toast("Couldn't reopen — " + (e?.message || "")); }
          }} className="block mx-auto mt-2 text-[12px] font-bold text-white/85 underline">Ended by mistake? Reopen game</button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setReportOpen(true)} className="h-12 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-800 flex items-center justify-center gap-1.5"><FileDown className="w-4 h-4" /> PDF report</button>
        <button onClick={exportCsv} className="h-12 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-800 flex items-center justify-center gap-1.5"><SheetIcon className="w-4 h-4" /> Export CSV</button>
        {isCoach && <div className="col-span-2"><GamecastCard game={game} events={events} playerById={playerById} /></div>}
        {isCoach && onSendReport && (
          <button onClick={send} disabled={sending} className="col-span-2 h-14 rounded-2xl text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60" style={{ backgroundColor: RED }}>
            <Send className="w-4 h-4" /> {sending ? "Sending…" : game.reportSentAt ? "Send report again" : "Send report to team"}
          </button>
        )}
        {isCoach && game.reportSentAt && <p className="col-span-2 text-[11px] text-slate-400 text-center -mt-1">Sent to team chat {new Date(game.reportSentAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>}
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        {t.possession != null && <Bar label="Possession" us={t.possession} pct />}
        <Bar label="Shots" us={t.shots} them={t.oppShots} />
        <Bar label="On target" us={t.shotsOn} them={t.oppShotsOn} />
        <Bar label="Corners" us={t.corners} them={t.oppCorners} />
      </div>
      <FormationCard game={game} events={events} playerById={playerById} onEdit={canRecord && people.length > 0 ? () => setFormationOpen(true) : null} />
      {canRecord && people.length > 0 && !(Array.isArray(game.slots) && game.slots.length) && (
        <button onClick={() => setFormationOpen(true)} className="w-full h-11 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-700">Set the formation & positions (for pass direction)</button>
      )}
      {formationOpen && <FormationSheet game={game} events={events} players={people} playerById={playerById} onClose={() => setFormationOpen(false)} />}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <h4 className="font-bold text-sm text-slate-900 mb-2">Shot map</h4>
        <HalfPitch shots={shots} />
        <ShotLegend />
      </div>
      <GameInsights game={game} events={events} playerById={playerById} />
      {isCoach && game.status === "final" && <GameAnalysisCard game={game} events={events} playerById={playerById} userUid={userUid} userName={userName} season={season} />}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <h4 className="font-bold text-sm text-slate-900 mb-1">Players</h4>
        <StatsTable lines={lines} playerById={playerById} highlightUid={highlightUid} />
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <h4 className="font-bold text-sm text-slate-900 mb-1">Timeline</h4>
        <p className="text-[11px] text-slate-400 -mt-0.5 mb-1">{canRecord ? "Wrong player? Tap the name. Wrong stat? Tap the bin." : ""}</p>
        <EventFeed events={events} playerById={playerById} canDelete={canRecord} people={people} />
      </div>
      {canRecord && people.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setFormationOpen(true)} className="h-11 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-700">{Array.isArray(game.slots) && game.slots.length ? "Formation" : "Set formation"}</button>
          <button onClick={() => setSubsOpen(true)} className="h-11 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-700">Fix subs</button>
        </div>
      )}
      {subsOpen && <SubsEditorSheet game={game} events={events} players={people} playerById={playerById} onClose={() => setSubsOpen(false)} />}
      {canRecord && people.length > 0 && <button onClick={() => setStartersOpen(true)} className="w-full h-11 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-700">Fix the starting 11</button>}
      {startersOpen && <EditStartersSheet game={game} players={people} onClose={() => setStartersOpen(false)} />}
      {isCoach && <button onClick={del} className="w-full text-xs font-bold text-red-500 py-2">Delete this game</button>}
      {reportOpen && <GameReportSheet game={game} events={events} playerById={playerById} highlightUid={highlightUid} isCoach={isCoach} onClose={() => setReportOpen(false)} />}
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
const HALF_MIN = 40; // high-school halves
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
          <span className="text-sm font-bold text-slate-700">Minute</span>
          <input type="number" min="1" max="120" inputMode="numeric" value={form.minute} onChange={(e) => setForm((f) => ({ ...f, minute: e.target.value }))} className="w-20 h-11 border border-slate-200 rounded-xl px-3 text-base" />
        </label>
        <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">Player who moved {cur ? `· was ${cur.label}` : ""}</div>
        <ByPosition list={on} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => (
          <button key={p.id} onClick={() => setForm((f) => ({ ...f, uid: p.id, slotId: "" }))} className={`rounded-xl py-2 px-1 flex flex-col items-center gap-1 border ${form.uid === p.id ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={form.uid === p.id ? { backgroundColor: RED } : undefined}>
            <Face p={p} size={28} /><span className="text-[11px] font-bold leading-tight text-center">{shortName(p.name)}</span>
          </button>
        )}</ByPosition>
        {form.uid && (
          <>
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mt-3 mb-1">Moved to</div>
            <div className="flex flex-wrap gap-1.5">
              {game.slots.filter((sl) => !cur || sl.id !== cur.id).map((sl) => {
                const who = occupant(sl.id); const sel = form.slotId === sl.id;
                return <button key={sl.id} onClick={() => setForm((f) => ({ ...f, slotId: sl.id }))} className={`h-9 px-3 rounded-full text-xs font-bold border ${sel ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={sel ? { backgroundColor: RED } : undefined}>{sl.label}{who ? ` · ${shortName(playerById[who]?.name)}` : ""}</button>;
              })}
            </div>
            {form.slotId && <p className="text-[11px] text-slate-500 mt-1">{nm(form.uid)} moves to {game.slots.find((x) => x.id === form.slotId)?.label}{occupant(form.slotId) ? `; ${nm(occupant(form.slotId))} swaps to ${cur?.label || "their old spot"}` : ""}.</p>}
          </>
        )}
        <button onClick={saveMove} disabled={busy || !form.uid || !form.slotId} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-40" style={{ backgroundColor: RED }}>{busy ? "…" : "Save position change"}</button>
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
      <button key={p.id} onClick={() => pick(key, p.id)} className={`rounded-xl py-2 px-1 flex flex-col items-center gap-1 border ${form[key] === p.id ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={form[key] === p.id ? { backgroundColor: key === "outUid" ? "#475569" : RED } : undefined}>
        <Face p={p} size={28} /><span className="text-[11px] font-bold leading-tight text-center">{shortName(p.name)}</span>
      </button>
    );
    return (
      <Sheet title={form.id ? "Edit sub" : "Add a sub"} onClose={() => setForm(null)}>
        <label className="flex items-center gap-2 mb-3">
          <span className="text-sm font-bold text-slate-700">Minute</span>
          <input type="number" min="1" max="120" inputMode="numeric" value={form.minute} onChange={(e) => setForm((f) => ({ ...f, minute: e.target.value, outUid: "", inUid: f.inUid }))} className="w-20 h-11 border border-slate-200 rounded-xl px-3 text-base" />
          <span className="text-[11px] text-slate-400">({Number(form.minute) > HALF_MIN ? "2nd" : "1st"} half)</span>
        </label>
        <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">Coming off {form.outUid ? `· ${nm(form.outUid)}` : "· tap one (or none)"}</div>
        <ByPosition list={offList} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => pickTile(p, "outUid")}</ByPosition>
        <div className="text-[11px] font-black uppercase tracking-wider mt-3 mb-1" style={{ color: RED }}>Coming on {form.inUid ? `· ${nm(form.inUid)}` : ""}</div>
        <ByPosition list={benchList} players={players} gridClass="grid grid-cols-3 gap-1.5">{(p) => pickTile(p, "inUid")}</ByPosition>
        {hasSpots && (() => {
          // Spots as they were just before this sub (ignoring the sub being edited).
          const before = slotTimeline(game.slots, events.filter((e) => e.id !== form.id && (e.ms || 0) < msFor(form.minute)));
          const offSpot = form.outUid ? before.slotAt(form.outUid, msFor(form.minute) - 1) : null;
          return (
            <div className="mt-3">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">Plays in</div>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setForm((f) => ({ ...f, slotId: "" }))} className={`h-9 px-3 rounded-full text-xs font-bold border ${!form.slotId ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={!form.slotId ? { backgroundColor: RED } : undefined}>{offSpot ? `Same spot (${offSpot.label})` : "Same spot"}</button>
                {game.slots.filter((sl) => !offSpot || sl.id !== offSpot.id).map((sl) => {
                  const who = Object.entries(before.bySlot).find(([k]) => k === sl.id)?.[1]?.slice(-1)[0]?.uid;
                  const on = form.slotId === sl.id;
                  return <button key={sl.id} onClick={() => setForm((f) => ({ ...f, slotId: sl.id }))} className={`h-9 px-3 rounded-full text-xs font-bold border ${on ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={on ? { backgroundColor: RED } : undefined}>{sl.label}{who ? ` · ${shortName(playerById[who]?.name)}` : ""}</button>;
                })}
              </div>
              {form.slotId && <p className="text-[11px] text-slate-500 mt-1">{nm(form.inUid) || "The sub"} plays {game.slots.find((x) => x.id === form.slotId)?.label}; {(() => { const w = before.bySlot[form.slotId]?.slice(-1)[0]?.uid; return w ? `${nm(w)} moves to ${offSpot?.label || "the open spot"}.` : "that spot was open."; })()}</p>}
            </div>
          );
        })()}
        <button onClick={save} disabled={busy || !form.inUid} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-40" style={{ backgroundColor: RED }}>{busy ? "…" : form.id ? "Save sub" : "Add sub"}</button>
      </Sheet>
    );
  }
  return (
    <Sheet title={`Subs & position changes (${subs.length})`} onClose={onClose}>
      <p className="text-[12px] text-slate-500 mb-2">Fix a sub's minute, players or spot, record a player switching positions mid-game, delete one, or add one you missed. Minutes, plus/minus, the formation and pass direction update automatically. (Starting spots: the Formation button.)</p>
      {subs.length === 0 && <p className="text-sm text-slate-400 text-center py-4">No subs recorded.</p>}
      <ul className="divide-y divide-slate-100 mb-3">
        {subs.map((e) => (
          <li key={e.id} className="flex items-center gap-2 py-2">
            <span className="w-10 text-sm font-black tabular-nums text-slate-500">{minuteOf(e.ms || 0)}′</span>
            {e.type === "move" ? (
              <span className="flex-1 min-w-0 text-sm text-slate-800">↔ <b>{nm(e.uid)}</b> moves to {hasSpots ? game.slots.find((x) => x.id === e.slotId)?.label || "?" : "?"}</span>
            ) : (
              <span className="flex-1 min-w-0 text-sm text-slate-800"><b>{nm(e.inUid)}</b> on{e.outUid && e.outUid !== "__none__" ? <> for <b>{nm(e.outUid)}</b></> : ""}{e.slotId && hasSpots ? <span className="text-slate-500"> · plays {game.slots.find((x) => x.id === e.slotId)?.label}</span> : null}</span>
            )}
            <button onClick={() => setForm(e.type === "move" ? { kind: "move", id: e.id, minute: String(minuteOf(e.ms || 0)), uid: e.uid, slotId: e.slotId } : { id: e.id, minute: String(minuteOf(e.ms || 0)), outUid: e.outUid === "__none__" ? "" : e.outUid || "", inUid: e.inUid || "", slotId: e.slotId || "" })} className="text-[11px] font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-700">Edit</button>
            <button onClick={() => remove(e)} aria-label="Delete sub" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400"><Trash2 className="w-4 h-4" /></button>
          </li>
        ))}
      </ul>
      <div className={`grid gap-2 ${hasSpots ? "grid-cols-2" : ""}`}>
        <button onClick={() => setForm({ minute: String(subs.length ? minuteOf(subs[subs.length - 1].ms || 0) : HALF_MIN), outUid: "", inUid: "" })} className="h-12 rounded-2xl text-white text-sm font-black" style={{ backgroundColor: RED }}>+ Add a sub</button>
        {hasSpots && <button onClick={() => setForm({ kind: "move", minute: String(HALF_MIN), uid: "", slotId: "" })} className="h-12 rounded-2xl bg-slate-800 text-white text-sm font-black">+ Position change</button>}
      </div>
      {!hasSpots && <p className="text-[11px] text-slate-400 mt-2">Set the formation first to record position changes.</p>}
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
      <p className="text-[12px] text-slate-500 mb-2">Fix who started. Minutes and plus/minus update automatically. (For changes during the game, use Sub.)</p>
      <div className="max-h-[50vh] overflow-y-auto">
        <ByPosition list={players} players={players} gridClass="grid grid-cols-3 gap-1.5">
        {(p) => {
          const on = starters.includes(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)} className={`rounded-xl py-2 px-1 flex flex-col items-center gap-1 border ${on ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={on ? { backgroundColor: RED } : undefined}>
              <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={30} /></span><span className="text-[11px] font-bold leading-tight text-center">{shortName(p.name)}</span>
            </button>
          );
        }}
        </ByPosition>
      </div>
      <button onClick={saveIt} disabled={busy} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-50" style={{ backgroundColor: RED }}>{busy ? "…" : "Save starting 11"}</button>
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
        <input value={opponent} onChange={(e) => setOpponent(e.target.value)} placeholder="Opponent (e.g. Jesuit)" className="w-full h-12 border border-slate-200 rounded-xl px-3 text-base" autoFocus />
        <div className="flex gap-2">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="flex-1 h-12 border border-slate-200 rounded-xl px-3 text-base bg-white" />
          <div className="flex rounded-xl bg-slate-100 p-1">
            {["home", "away"].map((h) => (
              <button key={h} onClick={() => setHomeAway(h)} className={`px-3 rounded-lg text-sm font-bold capitalize ${homeAway === h ? "bg-white shadow text-slate-900" : "text-slate-500"}`}>{h}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Formation</div>
          <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
            {Object.keys(FORMATIONS).map((f) => (
              <button key={f} onClick={() => { setFormation(f); setLineupSlots(null); }} className={`flex-shrink-0 h-9 px-3 rounded-full text-xs font-bold border ${formation === f ? "text-white border-transparent" : "bg-white text-slate-700 border-slate-200"}`} style={formation === f ? { backgroundColor: RED } : undefined}>{f}</button>
            ))}
          </div>
          <p className="px-1 text-[10px] text-slate-400">{lineupSlots ? "Positions from the line-up." : "Players are placed by roster position — fix spots later in More → Formation & positions."}</p>
        </div>
        <div>
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Starters ({starters.length}/11)</span>
            {starters.length > 0 && <button onClick={() => setStarters([])} className="text-[11px] font-semibold text-slate-400">Clear</button>}
          </div>
          {lineups.length > 0 && (
            <div className="flex gap-2 overflow-x-auto py-2 -mx-1 px-1">
              {lineups.map((l) => (
                <button key={l.id} onClick={() => fromLineup(l)} className="flex-shrink-0 h-9 px-3 rounded-full border border-slate-200 text-xs font-bold text-slate-700 bg-white">Use “{l.name || l.formation || "Line-up"}”</button>
              ))}
            </div>
          )}
          <div className="max-h-[38vh] overflow-y-auto">
            <ByPosition list={players} players={players} gridClass="grid grid-cols-3 gap-1.5">
            {(p) => {
              const on = starters.includes(p.id);
              return (
                <button key={p.id} onClick={() => toggle(p.id)} className={`rounded-xl py-2 px-1 flex flex-col items-center gap-1 border ${on ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={on ? { backgroundColor: RED } : undefined}>
                  <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={30} /></span><span className="text-[11px] font-bold leading-tight text-center">{shortName(p.name)}</span>
                </button>
              );
            }}
            </ByPosition>
          </div>
        </div>
        <button onClick={create} disabled={busy} className="w-full h-14 rounded-2xl text-white text-base font-black disabled:opacity-50" style={{ backgroundColor: RED }}>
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
  <div className="bg-white rounded-2xl border border-slate-100 shadow-sm py-3 text-center">
    <div className="text-2xl font-black tabular-nums text-slate-900">{value}</div>
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    {sub ? <div className="text-[10px] text-slate-400">{sub}</div> : null}
  </div>
);
const Meter = ({ label, value, hint }) => value == null ? null : (
  <div className="py-1.5">
    <div className="flex justify-between text-sm"><span className="font-semibold text-slate-700">{label}</span><span className="font-black tabular-nums">{value}%</span></div>
    <div className="h-2 rounded-full bg-slate-200 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${value}%`, backgroundColor: RED }} /></div>
    {hint ? <div className="text-[10px] text-slate-400 mt-0.5">{hint}</div> : null}
  </div>
);

// A player's season from the data already recorded: totals, per-80 rates,
// percentages, plus/minus, passing partners, their shot map and a game log.
function PlayerProfile({ uid, games, eventsByGame, playerById, onOpenGame, isMe = false }) {
  const pr = useMemo(() => playerProfile(uid, games, eventsByGame), [uid, games, eventsByGame]);
  const p = playerById[uid] || { name: "Player", initials: "?" };
  const t = pr.totals; const r = pr.rates;
  if (!t.games) {
    return (
      <div className="px-5 pt-6 pb-10 text-center">
        <Face p={p} size={64} />
        <p className="font-bold text-slate-900 mt-3">{p.name}</p>
        <p className="text-sm text-slate-500 mt-1">{isMe ? "Your stats show up here after your first tracked game." : "No tracked games yet."}</p>
      </div>
    );
  }
  const nm = (u) => shortName(playerById[u]?.name) || "Teammate";
  return (
    <div className="px-5 pt-4 pb-10 space-y-4">
      <div className="rounded-2xl text-white p-4 flex items-center gap-3" style={{ backgroundColor: RED }}>
        <span className="rounded-full ring-2 ring-white"><Face p={p} size={52} /></span>
        <div className="min-w-0">
          <div className="text-[10px] font-black tracking-[0.2em] text-white/75">{isMe ? "MY STATS" : "PLAYER STATS"} · SEASON</div>
          <div className="text-xl font-black truncate">{p.name}</div>
          <div className="text-xs text-white/80">{t.games} game{t.games === 1 ? "" : "s"} · {t.starts} start{t.starts === 1 ? "" : "s"} · {t.minutes} min</div>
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
        {(t.yellow + t.red) > 0 && <Big label="Cards" value={`${t.yellow}Y ${t.red}R`} />}
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <h4 className="font-bold text-sm text-slate-900 mb-1">Percentages</h4>
        <Meter label="Shot accuracy" value={r.shotAccuracy} hint="Shots on target out of all shots" />
        <Meter label="Goals per shot" value={r.conversion} hint="How many shots went in" />
        <Meter label="Pass completion" value={r.passCompletion} hint="Passes completed vs. balls lost" />
        {t.save > 0 && <Meter label="Save %" value={r.savePct} hint="Saves vs. goals conceded (games in goal)" />}
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div><div className="text-lg font-black tabular-nums">{r.involvementPer80 ?? "–"}</div><div className="text-[10px] font-bold text-slate-500 uppercase">G+A per 80</div></div>
          <div><div className="text-lg font-black tabular-nums">{r.shotsPer80 ?? "–"}</div><div className="text-[10px] font-bold text-slate-500 uppercase">Shots per 80</div></div>
          <div><div className="text-lg font-black tabular-nums">{r.minutesPerGame ?? "–"}</div><div className="text-[10px] font-bold text-slate-500 uppercase">Min per game</div></div>
        </div>
      </div>
      {(pr.passTo.length > 0 || pr.passFrom.length > 0) && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 grid grid-cols-2 gap-3">
          <div>
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">{isMe ? "You pass most to" : "Passes most to"}</h4>
            {pr.passTo.length ? pr.passTo.map((x) => <div key={x.uid} className="text-sm"><b>{nm(x.uid)}</b> <span className="text-slate-400">· {x.n}</span></div>) : <div className="text-sm text-slate-400">–</div>}
          </div>
          <div>
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1">{isMe ? "Gets you the ball" : "Gets the ball from"}</h4>
            {pr.passFrom.length ? pr.passFrom.map((x) => <div key={x.uid} className="text-sm"><b>{nm(x.uid)}</b> <span className="text-slate-400">· {x.n}</span></div>) : <div className="text-sm text-slate-400">–</div>}
          </div>
        </div>
      )}
      {pr.shots.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
          <h4 className="font-bold text-sm text-slate-900 mb-2">{isMe ? "My shots" : "Shot map"}</h4>
          <HalfPitch shots={pr.shots} />
          <ShotLegend />
        </div>
      )}
      <PlayerInsights uid={uid} games={games} eventsByGame={eventsByGame} />
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <h4 className="font-bold text-sm text-slate-900 mb-1">Game by game</h4>
        <ul className="divide-y divide-slate-100">
          {pr.log.map(({ game: g, line: l, pm, score: sc, started }) => {
            const res = g.status !== "final" ? "LIVE" : resultLetter(sc);
            return (
              <li key={g.id}>
                <button onClick={onOpenGame ? () => onOpenGame(g.id) : undefined} className="w-full flex items-center gap-2 py-2 text-left">
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center text-[11px] font-black ${res === "W" ? "bg-emerald-100 text-emerald-700" : res === "L" ? "bg-red-100 text-red-700" : res === "LIVE" ? "text-white" : "bg-slate-100 text-slate-600"}`} style={res === "LIVE" ? { backgroundColor: RED } : undefined}>{res}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-slate-900 truncate">{g.homeAway === "away" ? "@ " : "vs "}{g.opponent} <span className="text-slate-400 font-semibold">{sc.us}–{sc.them}</span></span>
                    <span className="block text-[11px] text-slate-500">{g.date} · {started ? "Started" : "Sub"} · {l.minutes} min · {pm.diff > 0 ? `+${pm.diff}` : pm.diff}</span>
                  </span>
                  <span className="text-[12px] font-bold tabular-nums text-slate-700 text-right whitespace-nowrap">{[l.goal && `${l.goal}G`, l.assist && `${l.assist}A`, l.shots && `${l.shots}Sh`, l.pass && `${l.pass}P`, l.save && `${l.save}Sv`].filter(Boolean).join(" ") || "–"}</span>
                  {onOpenGame && <ChevronRight className="w-4 h-4 text-slate-300" />}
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
      <p className="text-[13px] text-slate-500 leading-snug mb-3">They can record games from their phone (start games, tap stats, undo, subs). Only coaches can delete games or send reports. Coaches can always record.</p>
      <div className="grid grid-cols-2 gap-1.5 max-h-[50vh] overflow-y-auto">
        {people.map((p) => {
          const on = sel.includes(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)} className={`flex items-center gap-2 px-2 py-2 rounded-xl border text-left ${on ? "border-transparent text-white" : "border-slate-200 bg-white text-slate-800"}`} style={on ? { backgroundColor: RED } : undefined}>
              <span className={on ? "rounded-full ring-2 ring-white" : ""}><Face p={p} size={28} /></span>
              <span className="text-[13px] font-bold leading-tight min-w-0 break-words">{p.name}</span>
            </button>
          );
        })}
      </div>
      <button disabled={busy} onClick={async () => { setBusy(true); await onSave(sel); setBusy(false); }} className="w-full h-14 mt-3 rounded-2xl text-white text-base font-black disabled:opacity-50" style={{ backgroundColor: RED }}>
        {busy ? "…" : `Save${sel.length ? ` (${sel.length})` : ""}`}
      </button>
    </Sheet>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────
export default function GameStatsPage({ user, activeTeamId, allUsers = [], lineups = [], positionsByUid, isCoach = false, canRecord = isCoach, statKeepers = null, setStatKeepers, onSendReport, startGameId = null, startProfileUid = null }) {
  const gamesRaw = useCollection(activeTeamId ? "games" : null, where("teamId", "==", activeTeamId), orderBy("date", "desc"));
  const allEventsRaw = useCollection(activeTeamId ? "gameEvents" : null, where("teamId", "==", activeTeamId));
  const [tab, setTab] = useState("games");
  const [seasonView, setSeasonView] = useState("players");
  const [openId, setOpenId] = useState(startGameId);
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
    const roster = Object.fromEntries(players.map((p) => [p.id, { name: p.name || "", initials: p.initials || "", photoURL: p.photoURL || "" }]));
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
        {!startProfileUid && <div className="px-5 pt-3"><button onClick={() => setProfileUid(null)} className="text-xs font-semibold text-slate-500 flex items-center gap-1"><ChevronLeft className="w-3 h-3" /> Season</button></div>}
        <PlayerProfile uid={profileUid} games={games} eventsByGame={eventsByGame} playerById={playerById} onOpenGame={setOpenId} isMe={profileUid === user?.uid} />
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
    <div className="px-5 pt-3 pb-8 space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">Game Stats</h3>
          <p className="text-xs text-slate-500 mt-0.5">Record {rec.w}–{rec.d}–{rec.l} (W–D–L)</p>
          {isCoach && setStatKeepers && (
            <button onClick={() => setKeepersOpen(true)} className="mt-1.5 text-[11px] font-bold px-2.5 h-7 rounded-full border border-slate-200 bg-white text-slate-700 inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> Stat keepers{keeperUids.length ? ` (${keeperUids.length})` : ""}
            </button>
          )}
          {!isCoach && canRecord && <p className="text-[11px] font-bold mt-1" style={{ color: RED }}>You're a stat keeper</p>}
        </div>
        <div className="flex rounded-xl bg-slate-100 p-1">
          {[["games", "Games"], ["season", "Season"]].map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className={`px-3 h-8 rounded-lg text-xs font-bold ${tab === id ? "bg-white shadow text-slate-900" : "text-slate-500"}`}>{label}</button>
          ))}
        </div>
      </div>

      {tab === "games" ? (
        <>
          {canRecord && (
            <button onClick={() => setNewOpen(true)} className="w-full rounded-2xl p-4 text-white flex items-center gap-3 shadow-sm" style={{ backgroundColor: RED }}>
              <span className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center"><Plus className="w-6 h-6" /></span>
              <span className="text-left"><span className="block font-black text-base">New game</span><span className="block text-xs text-white/75">Track it live from your phone</span></span>
            </button>
          )}
          {isCoach && !isLoading(games) && <SeasonCastCard teamId={activeTeamId} games={games} eventsByGame={eventsByGame} playerById={playerById} />}
          {isLoading(games) ? (
            <p className="text-sm text-slate-400 text-center py-6">Loading…</p>
          ) : games.length === 0 ? (
            <div className="rounded-2xl p-6 border border-dashed border-slate-200 bg-white text-center">
              <BarChart3 className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-600 mt-2">No games yet</p>
              <p className="text-xs text-slate-400">Start one at kickoff: tap a player, then what they did.</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {games.map((g) => {
                const s = score(eventsByGame[g.id] || []);
                const result = g.status !== "final" ? "LIVE" : s.us > s.them ? "W" : s.us < s.them ? "L" : "D";
                return (
                  <li key={g.id}>
                    <button onClick={() => (g.status === "live" && canRecord && trackerStatus(g.tracker, user.uid, nowMs()) !== "other" ? (setOpenId(g.id), setTracking(g.id)) : setOpenId(g.id))} className="w-full bg-white rounded-2xl border border-slate-100 shadow-sm px-4 py-3 flex items-center gap-3 text-left">
                      <span className={`w-11 h-11 rounded-xl flex items-center justify-center text-sm font-black ${result === "LIVE" ? "text-white animate-pulse" : result === "W" ? "bg-emerald-100 text-emerald-700" : result === "L" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`} style={result === "LIVE" ? { backgroundColor: RED, fontSize: 10 } : undefined}>{result}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-bold text-slate-900 truncate">{g.homeAway === "away" ? "@ " : "vs "}{g.opponent}</span>
                        <span className="block text-xs text-slate-500">{g.date}</span>
                      </span>
                      <span className="text-lg font-black tabular-nums text-slate-900">{s.us}–{s.them}</span>
                      <ChevronRight className="w-4 h-4 text-slate-300" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <>
          <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
            {[["players", "Players"], ["team", "Team"], ["attack", "Attack"], ["passing", "Passing"], ["lineups", "Line-ups"]].map(([id, label]) => (
              <button key={id} onClick={() => setSeasonView(id)} className={`flex-shrink-0 h-9 px-3.5 rounded-full text-xs font-bold ${seasonView === id ? "text-white" : "bg-white border border-slate-200 text-slate-600"}`} style={seasonView === id ? { backgroundColor: RED } : undefined}>{label}</button>
            ))}
          </div>
          {seasonView === "players" ? (
            <>
          <button onClick={() => shareOrDownload(`Brophy-season-stats-${teamDateKey()}.csv`, seasonCsv(games, eventsByGame, playerById), "text/csv").catch((e) => toast("Couldn't export — " + (e?.message || "")))}
            className="w-full h-12 rounded-2xl bg-white border border-slate-200 text-sm font-bold text-slate-800 flex items-center justify-center gap-1.5"><SheetIcon className="w-4 h-4" /> Export season (CSV)</button>
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <h4 className="font-bold text-sm text-slate-900 mb-1 flex items-center gap-1.5"><Users className="w-4 h-4" /> Season — players</h4>
            <p className="text-[11px] text-slate-400 mb-1">Tap a column to sort · tap a name for their profile.</p>
            <StatsTable lines={season} playerById={playerById} season highlightUid={isCoach ? null : user.uid} onPick={setProfileUid} />
          </div>
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
            <h4 className="font-bold text-sm text-slate-900 mb-2">Season shot map</h4>
            <HalfPitch shots={seasonShots} />
            <ShotLegend />
          </div>
            </>
          ) : (
            <SeasonAnalytics view={seasonView} games={games} eventsByGame={eventsByGame} playerById={playerById} groups={players.groups} />
          )}
        </>
      )}

      {keepersOpen && <StatKeepersSheet allUsers={allUsers} activeTeamId={activeTeamId} players={players} current={keeperUids} onSave={async (uids) => {
        const roster = Object.fromEntries(players.map((p) => [p.id, { name: p.name || "", initials: p.initials || "", photoURL: p.photoURL || "" }]));
        try { await setStatKeepers(uids, roster); toast(uids.length ? "Stat keepers saved." : "No stat keepers now.", "success"); setKeepersOpen(false); } catch (e) { toast("Couldn't save — " + (e?.message || "")); }
      }} onClose={() => setKeepersOpen(false)} />}
      {newOpen && <NewGameSheet players={players} lineups={lineups} onCreate={createGame} onClose={() => setNewOpen(false)} />}
    </div>
  );
}

// ─── Player Home: latest game report ───────────────────────────────────────
// Shows the most recent finished game with the player's own line; tap to
// open the full report (their row highlighted) and their season stats.
export function LatestGameCard({ user, activeTeamId, allUsers = [], positionsByUid, isStatKeeper = false, statKeepers = null, lineups = [] }) {
  const gamesRaw = useCollection(activeTeamId ? "games" : null, where("teamId", "==", activeTeamId), orderBy("date", "desc"));
  const allEventsRaw = useCollection(activeTeamId ? "gameEvents" : null, where("teamId", "==", activeTeamId));
  // Stats recorded before this player joined the app (under their sheet
  // name) count as theirs.
  const uid = user?.uid, uname = user?.name, uemail = user?.email;
  const myAlias = useMemo(() => (uid ? sheetAliases(groupByPosition([{ id: uid, name: uname, email: uemail }], activeTeamId).groups) : {}), [uid, uname, uemail, activeTeamId]);
  const { games, events: allEvents } = useMemo(() => applyAliases(gamesRaw, allEventsRaw, myAlias), [gamesRaw, allEventsRaw, myAlias]);
  const [open, setOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const game = games.find((g) => g.status === "final");
  if (!game && !isStatKeeper) return null;
  const myStatsButton = game && (
    <button onClick={() => setStatsOpen(true)} className="w-full mt-2 bg-white rounded-2xl border border-slate-100 shadow-sm px-4 py-3 flex items-center gap-3 text-left">
      <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-slate-100"><BarChart3 className="w-5 h-5" style={{ color: RED }} /></span>
      <span className="flex-1"><span className="block font-bold text-slate-900">My stats</span><span className="block text-xs text-slate-500">Season totals, percentages, shot map, every game</span></span>
      <ChevronRight className="w-4 h-4 text-slate-300" />
    </button>
  );
  const statsOverlay = statsOpen && createPortal(
    <div className="fixed inset-0 z-[60] bg-slate-50 overflow-y-auto" role="dialog" aria-label="My stats" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <span className="font-bold text-slate-900">My stats</span>
        <button onClick={() => setStatsOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
      </div>
      <div className="max-w-md mx-auto">
        <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} statKeepers={statKeepers} startProfileUid={user.uid} />
      </div>
    </div>,
    document.body,
  );
  const live = games.find((g) => g.status === "live");
  const keeperButton = isStatKeeper && (
    <button onClick={() => setRecordOpen(true)} className="w-full rounded-2xl p-4 text-white flex items-center gap-3 shadow-sm mb-2" style={{ backgroundColor: RED }}>
      <span className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center"><BarChart3 className="w-6 h-6" /></span>
      <span className="flex-1 text-left"><span className="block font-black text-base">Record game stats</span><span className="block text-xs text-white/75">{live ? `Live now: vs ${live.opponent} — tap to keep tracking` : "You're a stat keeper"}</span></span>
      <ChevronRight className="w-5 h-5 text-white/70" />
    </button>
  );
  const recordOverlay = recordOpen && createPortal(
    <div className="fixed inset-0 z-[60] bg-slate-50 overflow-y-auto" role="dialog" aria-label="Game Stats" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <span className="font-bold text-slate-900">Game Stats</span>
        <button onClick={() => setRecordOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
      </div>
      <div className="max-w-md mx-auto">
        <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} lineups={lineups} positionsByUid={positionsByUid} canRecord statKeepers={statKeepers} />
      </div>
    </div>,
    document.body,
  );
  if (!game) return <div className="px-5 pt-4 -mb-1">{keeperButton}{recordOverlay}</div>;
  const events = allEvents.filter((e) => e.gameId === game.id);
  const sc = score(events);
  const me = playerLines(game, events)[user.uid];
  const mine = me ? [me.goal && `${me.goal} goal${me.goal > 1 ? "s" : ""}`, me.assist && `${me.assist} assist${me.assist > 1 ? "s" : ""}`, me.shots && `${me.shots} shot${me.shots > 1 ? "s" : ""}`, me.save && `${me.save} save${me.save > 1 ? "s" : ""}`, me.minutes && `${me.minutes} min`].filter(Boolean).join(" · ") : "";
  const res = resultLetter(sc);
  return (
    <div className="px-5 pt-4 -mb-1">
      {keeperButton}
      {recordOverlay}
      <button onClick={() => setOpen(true)} className="w-full bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex items-center gap-3 text-left">
        <span className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-black ${res === "W" ? "bg-emerald-100 text-emerald-700" : res === "L" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`}>{res}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[10px] font-black tracking-wider text-slate-400">GAME REPORT · {game.date}</span>
          <span className="block font-bold text-slate-900 truncate">{gameTitle(game)} · {sc.us}–{sc.them}</span>
          <span className="block text-xs text-slate-500 truncate">{mine ? `You: ${mine}` : "Tap to see the team's stats"}</span>
        </span>
        <ChevronRight className="w-4 h-4 text-slate-300" />
      </button>
      {myStatsButton}
      {statsOverlay}
      {open && createPortal(
        <div className="fixed inset-0 z-[60] bg-slate-50 overflow-y-auto" role="dialog" aria-label="Game report" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between">
            <span className="font-bold text-slate-900">Game report</span>
            <button onClick={() => setOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
          </div>
          <div className="max-w-md mx-auto">
            <GameStatsPage user={user} activeTeamId={activeTeamId} allUsers={allUsers} positionsByUid={positionsByUid} startGameId={game.id} />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
