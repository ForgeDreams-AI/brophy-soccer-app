// ─── Public gamecast page (/live/<shareId>) ────────────────────────────────
// A small standalone page — no login, none of the team app. It listens to
// ONE public document (publicGames/{shareId}, built by lib/gamecast.js) and
// shows the score, clock, the formation with the ball moving between
// players (red = Brophy, black = opponent), team stats and play-by-play.
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, onSnapshot, getDocFromServer } from "firebase/firestore";
import "../index.css";
import { feedText } from "../lib/gamecast.js";

const RED = "#980000";
// Same public web config as src/firebase.js (no auth / storage / messaging here).
const app = initializeApp({
  apiKey: "AIzaSyCsKiTGtjJmh9tCHCPQ82oUFLXnUcpUy6Q",
  authDomain: "brophy-soccer-app.firebaseapp.com",
  projectId: "brophy-soccer-app",
  storageBucket: "brophy-soccer-app.firebasestorage.app",
  messagingSenderId: "134702834848",
  appId: "1:134702834848:web:dc2c53a34cc542633995c5",
});
const db = getFirestore(app);

const shareIdFromUrl = () => (window.location.pathname.match(/\/live\/([A-Za-z0-9_-]+)/) || [])[1] || new URLSearchParams(window.location.search).get("g") || "";
const fmt = (ms) => { const s = Math.floor(Math.max(0, ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const lastName = (n = "") => { const p = String(n).trim().split(/\s+/); return p.length > 1 ? p.slice(1).join(" ") : p[0] || ""; };

const FEED_ICON = { goal: "⚽", opp_goal: "⚽", shot_on: "🎯", shot_off: "↗", opp_shot: "↘", save: "🧤", corner: "⛳", opp_corner: "⛳", yellow: "🟨", red: "🟥", foul: "✋", sub: "🔁" };

function useGame(shareId) {
  const [state, setState] = useState({ loading: Boolean(shareId), game: null });
  useEffect(() => {
    if (!shareId) return undefined;
    const ref = doc(db, "publicGames", shareId);
    const apply = (snap) => setState((cur) => {
      const g = snap.exists() ? snap.data() : null;
      // Never go backwards (a slow re-check can arrive after a live update).
      if (g && cur.game && (g.updatedAt || 0) < (cur.game.updatedAt || 0)) return cur;
      return { loading: false, game: g };
    });
    let unsub = onSnapshot(ref, apply, () => setState((cur) => (cur.game ? cur : { loading: false, game: null })));
    // Phones pause pages in the background and the live connection can stall:
    // re-connect when the page is shown again, and re-check every 15 seconds.
    const reconnect = () => { if (document.hidden) return; unsub(); unsub = onSnapshot(ref, apply, () => {}); };
    document.addEventListener("visibilitychange", reconnect);
    window.addEventListener("online", reconnect);
    const poll = setInterval(() => { if (!document.hidden) getDocFromServer(ref).then(apply).catch(() => {}); }, 15000);
    return () => { unsub(); clearInterval(poll); document.removeEventListener("visibilitychange", reconnect); window.removeEventListener("online", reconnect); };
  }, [shareId]);
  return state;
}

// Clock that ticks locally between updates.
function useClock(clock) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!clock?.running) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [clock?.running]);
  if (!clock) return 0;
  return clock.running && clock.startedAt ? clock.elapsedMs + Math.max(0, now - clock.startedAt) : clock.elapsedMs;
}

const Ball = ({ color }) => (
  <svg viewBox="0 0 32 32" className="w-full h-full drop-shadow-md">
    <circle cx="16" cy="16" r="14" fill={color} stroke="#fff" strokeWidth="2.5" />
    <path d="M16 9l6 4.4-2.3 7H12.3L10 13.4z" fill="rgba(255,255,255,.9)" />
  </svg>
);

function Pitch({ game, flash }) {
  const { slots = [], ball = {} } = game;
  // Where the ball sits: on the Brophy player's spot, in the opponent's half
  // when they have it, or flying at goal for a moment after a shot.
  let pos = null;
  if (flash?.to) pos = flash.to;
  else if (ball.side === "us") { const sl = slots.find((s) => s.id === ball.slot); pos = sl ? { x: sl.x + 0.055, y: sl.y - 0.03 } : { x: 0.5, y: 0.5 }; }
  else if (ball.side === "them") pos = { x: 0.5, y: 0.26 };
  const color = flash?.color || (ball.side === "them" ? "#111827" : RED);
  return (
    <div className="relative w-full rounded-2xl overflow-hidden shadow-lg" style={{ aspectRatio: "68 / 100", background: "repeating-linear-gradient(#2f8f46 0 10%, #2a8641 10% 20%)" }}>
      <svg viewBox="0 0 68 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        {[["rect", { x: 2, y: 2, width: 64, height: 96 }], ["line", { x1: 2, y1: 50, x2: 66, y2: 50 }], ["circle", { cx: 34, cy: 50, r: 9 }], ["rect", { x: 14, y: 2, width: 40, height: 16 }], ["rect", { x: 14, y: 82, width: 40, height: 16 }], ["rect", { x: 25, y: 2, width: 18, height: 6 }], ["rect", { x: 25, y: 92, width: 18, height: 6 }]].map(([T, a], i) => <T key={i} {...a} fill="none" stroke="rgba(255,255,255,.7)" strokeWidth=".5" />)}
      </svg>
      <div className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[9px] font-black tracking-widest text-white/60 uppercase">{game.opponent} goal</div>
      <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[9px] font-black tracking-widest text-white/60 uppercase">Brophy goal</div>
      {slots.map((sl) => {
        const has = ball.side === "us" && ball.slot === sl.id && !flash?.to;
        return (
          <div key={sl.id} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center text-center" style={{ left: `${sl.x * 100}%`, top: `${sl.y * 100}%`, width: "24%" }}>
            <div className={`w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-black text-white border-2 transition-all duration-300 ${has ? "scale-125 border-yellow-300" : "border-white/80"}`} style={{ backgroundColor: RED }}>{sl.num || sl.label}</div>
            <div className="mt-0.5 text-[10px] font-bold text-white leading-tight drop-shadow truncate w-full">{lastName(sl.name) || sl.label}</div>
          </div>
        );
      })}
      {pos && (
        <div className="absolute w-6 h-6 -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transition: "left .7s cubic-bezier(.3,.7,.3,1), top .7s cubic-bezier(.3,.7,.3,1)" }} aria-label={ball.side === "them" ? `${game.opponent} has the ball` : "Brophy has the ball"}>
          <Ball color={color} />
        </div>
      )}
      {ball.side === "them" && !flash?.to && <div className="absolute left-1/2 -translate-x-1/2 text-[10px] font-black text-white bg-black/60 rounded-full px-2 py-0.5" style={{ top: "31%" }}>{game.opponent} ball</div>}
    </div>
  );
}

const StatRow = ({ label, us, them, pct }) => {
  const a = Number(us) || 0; const b = Number(them) || 0; const tot = a + b;
  const w = tot ? Math.round((a / tot) * 100) : 50;
  return (
    <div className="py-1.5">
      <div className="flex justify-between text-sm font-black tabular-nums"><span>{us ?? "–"}{pct && us != null ? "%" : ""}</span><span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span><span>{them ?? "–"}{pct && them != null ? "%" : ""}</span></div>
      {us != null && them != null && <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-700 mt-1"><div style={{ width: `${w}%`, backgroundColor: RED }} /><div className="flex-1 bg-slate-300" /></div>}
    </div>
  );
};

function Gamecast() {
  const shareId = shareIdFromUrl();
  const { loading, game } = useGame(shareId);
  const ms = useClock(game?.clock);

  // Goal / shot moments: when a new one arrives (not on first load), send the
  // ball at the goal and flash a banner.
  const seen = useRef(null);
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    if (!game) return undefined;
    const last = game.feed?.[game.feed.length - 1];
    const prev = seen.current;
    seen.current = last?.id || "";
    if (prev === null || !last || last.id === prev) return undefined;
    const us = ["goal", "shot_on", "shot_off"].includes(last.t); const them = ["opp_goal", "opp_shot"].includes(last.t);
    if (!us && !them) return undefined;
    const goal = last.t === "goal" || last.t === "opp_goal";
    const next = { to: { x: last.t === "shot_off" ? 0.7 : 0.5, y: us ? 0.035 : 0.965 }, color: us ? RED : "#111827", banner: goal ? (us ? "GOAL — BROPHY!" : `Goal — ${game.opponent}`) : null, us };
    setTimeout(() => setFlash(next), 0);
    return undefined;
  }, [game]);
  // The flash clears itself, whatever else updates meanwhile.
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), flash.banner ? 4500 : 1600);
    return () => clearTimeout(t);
  }, [flash]);

  if (loading) return <Shell><p className="text-center text-slate-400 py-20">Loading the game…</p></Shell>;
  if (!game) return <Shell><div className="text-center py-20 px-6"><p className="text-lg font-black">This gamecast isn't available</p><p className="text-sm text-slate-400 mt-1">The link may have been turned off, or the game hasn't been shared yet. Ask the coach for a new link.</p></div></Shell>;

  const live = game.status !== "final";
  const s = game.stats || {};
  const feed = [...(game.feed || [])].reverse();
  const usName = "Brophy"; const away = game.homeAway === "away";
  const status = !live ? "FINAL" : game.clock?.running ? (game.clock.half === 2 ? "2ND HALF" : "1ST HALF") : ms === 0 ? "PRE-GAME" : game.clock?.half === 2 && ms > 0 ? "2ND HALF · PAUSED" : "PAUSED / HALFTIME";
  return (
    <Shell>
      {/* Scoreboard */}
      <div className="sticky top-0 z-20 text-white px-4 pt-3 pb-3 shadow-lg" style={{ background: `linear-gradient(180deg, ${RED}, #6e0000)`, paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
        <div className="flex items-center justify-between text-[10px] font-black tracking-widest text-white/75">
          <span className="flex items-center gap-1.5">{live && <span className="w-2 h-2 rounded-full bg-white animate-pulse" />}{live ? "LIVE" : "FINAL"}</span>
          <span>{game.date} · {away ? "AWAY" : "HOME"}</span>
        </div>
        <div className="flex items-center justify-center gap-4 mt-1">
          <div className="flex-1 text-right"><div className="text-sm font-black truncate">{usName}</div></div>
          <div className="text-5xl font-black tabular-nums leading-none">{game.score?.us ?? 0}<span className="text-white/50 mx-2">–</span>{game.score?.them ?? 0}</div>
          <div className="flex-1"><div className="text-sm font-black truncate">{game.opponent}</div></div>
        </div>
        <div className="text-center mt-1.5"><span className="text-xl font-black tabular-nums">{fmt(ms)}</span><span className="ml-2 text-[10px] font-black tracking-widest text-white/75">{status}</span></div>
      </div>

      {flash?.banner && <div className="mx-4 mt-3 rounded-2xl py-3 text-center text-xl font-black text-white animate-pulse" style={{ backgroundColor: flash.us ? RED : "#111827" }}>⚽ {flash.banner}</div>}

      <div className="px-4 py-4 space-y-4">
        {/* Ball status line */}
        {live && game.ball?.side && (
          <div className="flex items-center justify-center gap-2 text-sm font-bold">
            <span className="w-5 h-5 inline-block"><Ball color={game.ball.side === "them" ? "#111827" : RED} /></span>
            {game.ball.side === "them" ? `${game.opponent} has the ball` : game.ball.name ? `${game.ball.num ? `#${game.ball.num} ` : ""}${game.ball.name} has the ball` : "Brophy has the ball"}
          </div>
        )}

        {game.slots?.length > 0 && <Pitch game={game} flash={flash} />}

        <div className="bg-slate-800 rounded-2xl p-4">
          <div className="flex justify-between text-[11px] font-black tracking-wider text-slate-400 mb-1"><span style={{ color: "#ff8a8a" }}>BROPHY</span><span>TEAM STATS</span><span>{String(game.opponent).toUpperCase().slice(0, 14)}</span></div>
          <StatRow label="Possession" us={s.possession} them={s.possession == null ? null : 100 - s.possession} pct />
          <StatRow label="Shots" us={s.shots} them={s.oppShots} />
          <StatRow label="On target" us={s.shotsOn} them={s.oppShotsOn ?? null} />
          <StatRow label="Corners" us={s.corners} them={s.oppCorners} />
          {(s.fouls > 0 || s.yellow > 0 || s.red > 0) && <p className="text-[11px] text-slate-400 mt-1">Brophy: {s.fouls} fouls · {s.yellow} 🟨 · {s.red} 🟥</p>}
        </div>

        <div className="bg-slate-800 rounded-2xl p-4">
          <div className="text-[11px] font-black tracking-wider text-slate-400 mb-2">PLAY-BY-PLAY</div>
          {feed.length === 0 ? <p className="text-sm text-slate-400">Nothing yet — plays show up here as they happen.</p> : (
            <ul className="divide-y divide-slate-700">
              {feed.map((r) => {
                const big = r.t === "goal" || r.t === "opp_goal";
                return (
                  <li key={r.id} className={`flex items-start gap-3 py-2 ${big ? "font-black" : ""}`}>
                    <span className="w-9 text-sm font-black tabular-nums text-slate-400 shrink-0">{r.min}′</span>
                    <span className="shrink-0">{FEED_ICON[r.t] || "•"}</span>
                    <span className={`text-sm leading-snug ${big ? "text-white" : "text-slate-200"}`} style={r.t === "goal" ? { color: "#ff8a8a" } : undefined}>{feedText(r, game.opponent)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <p className="text-center text-[10px] text-slate-500 pb-6">Brophy Soccer gamecast · updates as the team's stat keeper records the game · the ball shows who has it, on their position</p>
      </div>
    </Shell>
  );
}

const Shell = ({ children }) => (
  <div className="min-h-screen text-white" style={{ backgroundColor: "#0f172a" }}>
    <div className="max-w-md mx-auto">{children}</div>
  </div>
);

createRoot(document.getElementById("root")).render(<StrictMode><Gamecast /></StrictMode>);
