// ─── Public gamecast page (/live/<shareId>) ────────────────────────────────
// A small standalone page — no login, none of the team app. It listens to
// ONE public document (publicGames/{shareId}, built by lib/gamecast.js) and
// shows the score, clock, the formation with the ball moving between
// players (red = Brophy, black = opponent), team stats and play-by-play.
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, onSnapshot, getDocFromServer, getDoc } from "firebase/firestore";
import "../index.css";
import { feedText, seasonView, recapGoals, boxFromFeed, seasonPlayers, rankRows, LEADER_CATS, summaryResult, seasonRecord, upcomingGames, settleStale, recentForm } from "../lib/gamecast.js";
import { getTeam } from "../data/teams.js";
import { Target, ArrowUpRight, ArrowDownRight, ShieldCheck, Hand, Flag, ArrowLeftRight, MapPin } from "lucide-react";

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

const seasonIdFromUrl = () => (window.location.pathname.match(/\/live\/t\/([A-Za-z0-9_-]+)/) || [])[1] || "";
const shareIdFromUrl = () => (seasonIdFromUrl() ? "" : (window.location.pathname.match(/\/live\/([A-Za-z0-9_-]+)/) || [])[1] || new URLSearchParams(window.location.search).get("g") || "");
const fmt = (ms) => { const s = Math.floor(Math.max(0, ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const lastName = (n = "") => { const p = String(n).trim().split(/\s+/); return p.length > 1 ? p.slice(1).join(" ") : p[0] || ""; };

// Viewers who ask their phone for less motion get no sliding ball or pulses.
const REDUCED_MOTION = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();

function useGame(shareId, coll = "publicGames") {
  const [state, setState] = useState({ loading: Boolean(shareId), game: null });
  useEffect(() => {
    if (!shareId) return undefined;
    const ref = doc(db, coll, shareId);
    // (No "newer than" check on timestamps: they come from different phones'
    // clocks, and a phone running fast would freeze every viewer.)
    const apply = (snap) => setState({ loading: false, game: snap.exists() ? snap.data() : null });
    let unsub = onSnapshot(ref, apply, () => setState((cur) => (cur.game ? cur : { loading: false, game: null })));
    // Phones pause pages in the background and the live connection can stall:
    // re-connect when the page is shown again, and re-check every 15 seconds.
    const reconnect = () => { if (document.hidden) return; unsub(); unsub = onSnapshot(ref, apply, () => {}); };
    document.addEventListener("visibilitychange", reconnect);
    window.addEventListener("online", reconnect);
    const poll = setInterval(() => { if (!document.hidden) getDocFromServer(ref).then(apply).catch(() => {}); }, 15000);
    return () => { unsub(); clearInterval(poll); document.removeEventListener("visibilitychange", reconnect); window.removeEventListener("online", reconnect); };
  }, [shareId, coll]);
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
  return clock.running && clock.startedAt ? Math.min(clock.elapsedMs + Math.max(0, now - clock.startedAt), Math.max(clock.elapsedMs, 120 * 60000)) : clock.elapsedMs;
}

const Ball = ({ color }) => (
  <svg viewBox="0 0 32 32" className="w-full h-full drop-shadow-md">
    <circle cx="16" cy="16" r="14" fill={color} stroke="#fff" strokeWidth="2.5" />
    <path d="M16 9l6 4.4-2.3 7H12.3L10 13.4z" fill="rgba(255,255,255,.9)" />
  </svg>
);
// One small mark per play type: the ball for goals, real card shapes for
// cards, line icons for the rest (emoji render differently on every phone).
const LINE_ICON = { shot_on: Target, shot_off: ArrowUpRight, opp_shot: ArrowDownRight, save: ShieldCheck, corner: Flag, opp_corner: Flag, foul: Hand, opp_foul: Hand, sub: ArrowLeftRight };
const CARD_COLOR = { yellow: "#facc15", opp_yellow: "#facc15", red: "#ef4444", opp_red: "#ef4444" };
const FeedIcon = ({ t }) => {
  if (t === "goal" || t === "opp_goal") return <span aria-hidden="true" className="inline-flex w-4 h-4 shrink-0"><Ball color={t === "goal" ? RED : "#334155"} /></span>;
  if (CARD_COLOR[t]) return <span aria-hidden="true" className="inline-flex w-4 h-4 shrink-0 items-center justify-center"><span className="w-2.5 h-3.5 rounded-[2px]" style={{ backgroundColor: CARD_COLOR[t] }} /></span>;
  const I = LINE_ICON[t];
  return I ? <I aria-hidden="true" className="w-4 h-4 shrink-0 text-slate-400" strokeWidth={1.75} /> : <span aria-hidden="true" className="inline-flex w-4 h-4 shrink-0 items-center justify-center text-slate-400">•</span>;
};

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
    <div className="relative w-full rounded-2xl overflow-hidden" style={{ aspectRatio: "68 / 100", background: "repeating-linear-gradient(#2f8f46 0 10%, #2a8641 10% 20%)" }}>
      <svg viewBox="0 0 68 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        {[["rect", { x: 2, y: 2, width: 64, height: 96 }], ["line", { x1: 2, y1: 50, x2: 66, y2: 50 }], ["circle", { cx: 34, cy: 50, r: 9 }], ["rect", { x: 14, y: 2, width: 40, height: 16 }], ["rect", { x: 14, y: 82, width: 40, height: 16 }], ["rect", { x: 25, y: 2, width: 18, height: 6 }], ["rect", { x: 25, y: 92, width: 18, height: 6 }]].map(([T, a], i) => <T key={i} {...a} fill="none" stroke="rgba(255,255,255,.7)" strokeWidth=".5" />)}
      </svg>
      <div className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-white/75">{game.opponent} goal</div>
      <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-white/75">Brophy goal</div>
      {slots.map((sl) => {
        const has = ball.side === "us" && ball.slot === sl.id && !flash?.to;
        return (
          <div key={sl.id} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center text-center" style={{ left: `${sl.x * 100}%`, top: `${sl.y * 100}%`, width: "24%" }}>
            <div className={`w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-black text-white border-2 motion-safe:transition-transform motion-safe:duration-300 ${has ? "scale-125 border-yellow-300" : "border-white/80"}`} style={{ backgroundColor: RED }}>{sl.num || sl.label}</div>
            <div className="mt-0.5 text-[10px] font-bold text-white leading-tight drop-shadow truncate w-full">{lastName(sl.name) || sl.label}</div>
          </div>
        );
      })}
      {pos && (
        <div className="absolute w-6 h-6 -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transition: REDUCED_MOTION ? "none" : "left .7s cubic-bezier(.3,.7,.3,1), top .7s cubic-bezier(.3,.7,.3,1)" }} role="img" aria-label={ball.side === "them" ? `${game.opponent} has the ball` : "Brophy has the ball"}>
          <Ball color={color} />
        </div>
      )}
      {ball.side === "them" && !flash?.to && <div className="absolute left-1/2 -translate-x-1/2 text-[10px] font-black text-white bg-black/60 rounded-full px-2 py-0.5" style={{ top: "31%" }}>{game.opponent} ball</div>}
    </div>
  );
}

// Team stat row, FotMob style: Brophy left, label centered, opponent right;
// whoever leads gets their number in a colored pill.
const StatRow = ({ label, us, them, pct, lowerBetter = false }) => {
  const f = (v) => (v == null ? "–" : `${v}${pct ? "%" : ""}`);
  const both = typeof us === "number" && typeof them === "number" && us !== them;
  const usLead = both && (lowerBetter ? us < them : us > them);
  const pill = "inline-flex min-w-[40px] justify-center px-2.5 py-1 rounded-full text-[14px] font-black tabular-nums";
  return (
    <div className="py-2.5 flex items-center gap-2">
      <span className="w-16"><span className={pill} style={usLead ? { backgroundColor: RED } : undefined}>{f(us)}</span></span>
      <span className="flex-1 text-center text-[13px] font-semibold text-slate-300">{label}</span>
      <span className="w-16 text-right"><span className={`${pill} ${both && !usLead ? "bg-slate-200 text-slate-900" : ""}`}>{f(them)}</span></span>
    </div>
  );
};
const PossessionBar = ({ us }) => (
  <div className="py-2">
    <div className="text-center text-[13px] font-semibold text-slate-300 mb-1.5">Ball possession</div>
    <div className="flex h-8 rounded-full overflow-hidden text-[13px] font-black tabular-nums">
      <div className="flex items-center pl-3" style={{ width: `${Math.min(86, Math.max(us, 14))}%`, backgroundColor: RED }}>{us}%</div>
      <div className="flex-1 flex items-center justify-end pr-3 bg-slate-200 text-slate-900">{100 - us}%</div>
    </div>
  </div>
);

// Top row on every gamecast screen: a back button and a way into the team
// app. (Opened from the installed app there is no browser bar, so without
// these there would be no way out.)
// Did this page open from the team app (its "Open" link, the installed app,
// or a link tapped inside it)? Only then are the app buttons shown — parents
// on a shared link never see them. Remembered for this browser tab.
const FROM_APP = (() => {
  try {
    const hit = new URLSearchParams(window.location.search).get("app") === "1"
      || window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true
      || (document.referrer && new URL(document.referrer).origin === window.location.origin && !new URL(document.referrer).pathname.startsWith("/live"));
    if (hit) window.sessionStorage.setItem("gc_from_app", "1");
    return hit || window.sessionStorage.getItem("gc_from_app") === "1";
  } catch { return false; }
})();
const TopBar = ({ onBack = null, backLabel = "Back" }) => {
  // Back: to the games list when there is one, else (from the app) to the app.
  const back = onBack || (FROM_APP ? () => { window.location.href = "/"; } : null);
  if (!back && !FROM_APP) return <div style={{ paddingTop: "env(safe-area-inset-top)", backgroundColor: "#0b1220" }} />;
  return (
    <div className="flex items-center justify-between px-3 py-2" style={{ backgroundColor: "#0b1220", paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
      {back ? <button onClick={back} className="h-11 px-4 rounded-full bg-slate-800 text-[13px] font-bold text-slate-100 active:bg-slate-700">← {onBack ? backLabel : "Back to app"}</button> : <span />}
      {FROM_APP && onBack && <a href="/" className="h-11 px-4 rounded-full bg-slate-800 text-[13px] font-bold text-slate-100 flex items-center active:bg-slate-700">Team app →</a>}
    </div>
  );
};

const shareResult = async (text) => {
  const url = window.location.href;
  if (navigator.share) { try { await navigator.share({ title: text, text, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); alert("Copied — paste it anywhere."); } catch { /* nothing to do */ }
};

// Final whistle: the result, who scored, and a share button.
function Recap({ game }) {
  const us = game.score?.us ?? 0; const them = game.score?.them ?? 0;
  const pk = game.pens && us === them && game.pens.us !== game.pens.them ? (game.pens.us > game.pens.them ? 1 : -1) : 0;
  const word = us > them ? "Brophy win" : us < them ? "" : pk > 0 ? "Brophy win on penalties" : pk < 0 ? "" : "Draw";
  const goals = recapGoals(game.feed, game.opponent);
  const line = `Final: Brophy ${us}–${them} ${game.opponent}${game.pens ? ` (${game.pens.us}–${game.pens.them} on penalties)` : ""}`;
  return (
    <div className="rounded-2xl p-4" style={{ background: `linear-gradient(160deg, ${RED}, #4a0000)` }}>
      <div className="text-[13px] font-semibold text-white/80">Full time{word ? ` · ${word}` : ""}</div>
      <div className="text-2xl font-black mt-0.5 leading-tight">Brophy {us}–{them} {game.opponent}</div>
      {goals.length > 0 && (
        <ul className="mt-2 space-y-1">
          {goals.map((g, i) => (
            <li key={i} className={`text-sm flex gap-2 ${g.us ? "text-white font-bold" : "text-white/70"}`}>
              <span className="w-9 tabular-nums shrink-0">{g.min}′</span>
              <span className="flex items-start gap-1.5"><span className="mt-0.5"><FeedIcon t={g.us ? "goal" : "opp_goal"} /></span><span>{g.us && g.num ? `#${g.num} ` : ""}{g.name}{g.assist ? <span className="font-normal text-white/75"> (assist {g.assist})</span> : null}</span></span>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => shareResult(line)} className="w-full h-11 mt-3 rounded-xl bg-white text-sm font-black" style={{ color: RED }}>Share the result</button>
    </div>
  );
}

// ─── Season link (/live/t/<seasonId>) ─────────────────────────────────────
// The team's public page, laid out like a pro team page (FotMob / ESPN):
// a compact header with the record and recent form, tabs across the top,
// then Home (overview), Schedule (by month) and Stats (leaders with tied
// ranks + the full sortable player table). Names + jersey numbers only.
const todayKey = () => { try { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Phoenix" }); } catch { return new Date().toISOString().slice(0, 10); } };
const dayLabel = (key, opts = { weekday: "short", month: "short", day: "numeric" }) => { const [y, m, d] = String(key || "").split("-").map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString("en-US", opts) : ""; };
const timeLabel = (hhmm) => { const [h, m] = String(hhmm || "").split(":").map(Number); if (!Number.isFinite(h)) return ""; return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const daysUntil = (key) => { const [y, m, d] = String(key).split("-").map(Number); const [ty, tm, td] = todayKey().split("-").map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000); };
const whenLabel = (key) => { const n = daysUntil(key); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 && n < 7 ? `In ${n} days` : dayLabel(key, { weekday: "long" }); };
const initials = (n = "") => String(n).trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const per = (a, b) => (b ? (a / b).toFixed(1) : "0.0");
const pctOf = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const RES = { W: "bg-emerald-500 text-white", L: "bg-red-600 text-white", D: "bg-slate-500 text-white", LIVE: "bg-white text-red-700" };
const INK = "#0b1220";

const Card = ({ title, action, children, flush = false }) => (
  <section className="rounded-2xl bg-slate-900 ring-1 ring-white/10 overflow-hidden">
    {(title || action) && <div className="flex items-center justify-between px-4 pt-3.5 pb-2"><h2 className="text-[13px] font-black text-white">{title}</h2>{action}</div>}
    <div className={flush ? "" : "px-4 pb-4"}>{children}</div>
  </section>
);
const More = ({ onClick, children }) => <button onClick={onClick} className="h-11 -my-3 -mr-2 px-2 text-[13px] font-bold text-slate-400 active:text-white">{children} ›</button>;
const ResBadge = ({ r, size = "w-7 h-7 text-[11px]" }) => <span className={`${size} rounded-md flex items-center justify-center font-black shrink-0 ${RES[r]}`}>{r === "LIVE" ? "•" : r}</span>;
// Jersey number in a circle; initials when the number isn't known.
const Jersey = ({ num, name, lead = false, size = "w-9 h-9 text-[13px]" }) => (
  <span className={`${size} rounded-full flex items-center justify-center font-black shrink-0 ${lead ? "text-white" : "bg-slate-800 text-slate-100"}`} style={lead ? { backgroundColor: RED } : undefined}>{num || <span className="text-[11px] text-slate-300">{initials(name)}</span>}</span>
);
const Empty = ({ children }) => <p className="text-sm text-slate-400 py-3">{children}</p>;

const ResultRow = ({ g, onOpen }) => {
  const r = summaryResult(g);
  const scorers = (g.box || []).filter((p) => p.g > 0).sort((a, b) => b.g - a.g).map((p) => `${lastName(p.n)}${p.g > 1 ? ` ${p.g}` : ""}`).join(", ");
  return (
    <button onClick={onOpen} className="w-full px-4 py-3 flex items-center gap-3 text-left active:bg-white/5">
      <ResBadge r={r} />
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-bold truncate">{g.homeAway === "away" ? "at " : "vs "}{g.opponent}</span>
        <span className="block text-[12px] text-slate-400 truncate">{dayLabel(g.date)}{g.pens ? ` · PK ${g.pens.us}–${g.pens.them}` : ""}{scorers ? ` · Goals: ${scorers}` : ""}</span>
      </span>
      <span className="text-lg font-black tabular-nums">{g.us}–{g.them}</span>
    </button>
  );
};
const FixtureRow = ({ e }) => (
  <div className="px-4 py-3 flex items-center gap-3">
    <span className="w-11 shrink-0 text-center leading-none rounded-lg bg-slate-800 py-1.5"><span className="block text-[10px] font-black text-red-300 uppercase">{dayLabel(e.date, { month: "short" })}</span><span className="block text-lg font-black mt-0.5">{Number(String(e.date).slice(8, 10))}</span></span>
    <span className="flex-1 min-w-0">
      <span className="block text-[15px] font-bold truncate">{e.title}</span>
      <span className="block text-[12px] text-slate-400 truncate">{[dayLabel(e.date, { weekday: "short" }), timeLabel(e.start), e.location].filter(Boolean).join(" · ")}</span>
    </span>
  </div>
);
// Rows grouped under month headings (newest first for results).
const byMonth = (items, key) => {
  const out = [];
  for (const it of items) {
    const m = dayLabel(key(it), { month: "long", year: "numeric" });
    if (!out.length || out[out.length - 1].m !== m) out.push({ m, items: [] });
    out[out.length - 1].items.push(it);
  }
  return out;
};

function Home({ list, liveGame, upcoming, record, players, open, go }) {
  const next = upcoming[0];
  const last = list.find((g) => g.status !== "live");
  const lead = (k) => rankRows(players, k, 1).rows[0];
  return (
    <div className="space-y-3">
      {liveGame && (
        <button onClick={() => open(liveGame.shareId)} className="w-full text-left rounded-2xl p-4 ring-1 ring-white/15 active:opacity-90" style={{ background: `linear-gradient(150deg, ${RED}, #4a0000)` }}>
          <div className="flex items-center gap-2 text-[13px] font-bold"><span className="w-2 h-2 rounded-full bg-white motion-safe:animate-pulse" />Live now</div>
          <div className="mt-2 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-lg font-black leading-tight">Brophy <span className="text-white/60 font-bold">{liveGame.homeAway === "away" ? "at" : "vs"}</span> {liveGame.opponent}</span>
            <span className="text-4xl font-black tabular-nums">{liveGame.us}–{liveGame.them}</span>
          </div>
          <div className="mt-3 h-10 rounded-xl bg-white text-sm font-black flex items-center justify-center" style={{ color: RED }}>Watch the gamecast</div>
        </button>
      )}
      <Card title="Next match" action={upcoming.length > 1 && <More onClick={() => go("schedule")}>Schedule</More>}>
        {next ? (
          <div>
            <div className="text-[13px] font-bold text-red-300">{whenLabel(next.date)}</div>
            <div className="text-xl font-black leading-tight mt-0.5">{next.title}</div>
            <div className="text-[13px] text-slate-400 mt-1">{[dayLabel(next.date), timeLabel(next.start)].filter(Boolean).join(" · ")}</div>
            {next.location && <div className="text-[13px] text-slate-400 flex items-center gap-1"><MapPin aria-hidden="true" className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />{next.location}</div>}
          </div>
        ) : <Empty>No upcoming games on the schedule yet.</Empty>}
      </Card>
      <Card title="Latest result" action={list.length > 1 && <More onClick={() => go("schedule")}>All results</More>} flush>
        {last ? <ResultRow g={last} onOpen={() => open(last.shareId)} /> : <div className="px-4"><Empty>Results show up here after the first game.</Empty></div>}
      </Card>
      <Card title="Season so far">
        <div className="grid grid-cols-4 gap-2 text-center">
          {[["Record", `${record.w}-${record.l}-${record.d}`, "W-L-D"], ["Scored", record.gf, `${per(record.gf, record.gp)} / game`], ["Conceded", record.ga, `${per(record.ga, record.gp)} / game`], ["Clean sheets", record.cs, `of ${record.gp}`]].map(([k, v, sub]) => (
            <div key={k} className="rounded-xl bg-slate-800/70 py-2.5 px-1">
              <div className="text-xl font-black tabular-nums leading-none">{v}</div>
              <div className="text-[10px] font-bold text-slate-300 mt-1 leading-tight">{k}</div>
              <div className="text-[10px] text-slate-400">{sub}</div>
            </div>
          ))}
        </div>
      </Card>
      {players.length > 0 && (
        <Card title="Team leaders" action={<More onClick={() => go("stats")}>All stats</More>}>
          <div className="grid grid-cols-3 gap-2">
            {["g", "a", "pts"].map((k) => {
              const r = lead(k); const cat = LEADER_CATS.find((c) => c.k === k);
              return (
                <button key={k} onClick={() => go("stats", k)} className="rounded-xl bg-slate-800/70 p-2.5 text-center active:bg-slate-800">
                  <div className="text-[12px] font-semibold text-slate-400">{cat.label}</div>
                  {r ? (<>
                    <div className="flex justify-center mt-2"><Jersey num={r.num} name={r.name} lead /></div>
                    <div className="text-[12px] font-bold truncate mt-1.5">{lastName(r.name)}</div>
                    <div className="text-2xl font-black tabular-nums leading-none mt-0.5">{r[k]}</div>
                  </>) : <div className="text-sm text-slate-400 py-6">–</div>}
                </button>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}

function Schedule({ list, upcoming, open }) {
  const [view, setView] = useState(upcoming.length ? "upcoming" : "results");
  const groups = view === "upcoming" ? byMonth(upcoming, (e) => e.date) : byMonth(list, (g) => g.date);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-900 ring-1 ring-white/10">
        {[["upcoming", `Upcoming · ${upcoming.length}`], ["results", `Results · ${list.length}`]].map(([k, label]) => (
          <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={`h-11 rounded-lg text-[13px] font-black ${view === k ? "bg-white text-slate-900" : "text-slate-400"}`}>{label}</button>
        ))}
      </div>
      {groups.length === 0 && <Card><Empty>{view === "upcoming" ? "No upcoming games on the schedule yet." : "Results show up here after the first game."}</Empty></Card>}
      {groups.map(({ m, items }) => (
        <Card key={m} title={m} flush>
          <div className="divide-y divide-white/5">
            {view === "upcoming" ? items.map((e, i) => <FixtureRow key={`${e.date}${e.start}${i}`} e={e} />) : items.map((g) => <ResultRow key={g.shareId} g={g} onOpen={() => open(g.shareId)} />)}
          </div>
        </Card>
      ))}
    </div>
  );
}

// The line under a leader's name: context the number needs.
const leaderNote = (k, r) => {
  if (k === "g") return `${r.gp} GP · ${per(r.g, r.gp)} per game`;
  if (k === "pts") return `${r.g} G · ${r.a} A · ${r.gp} GP`;
  if (k === "sh") return [r.on != null ? `${r.on} on target` : "", `${pctOf(r.g, r.sh)} scored`].filter(Boolean).join(" · ");
  return `${r.gp} GP`;
};
const TABLE_COLS = [["gp", "GP"], ["g", "G"], ["a", "A"], ["pts", "Pts"], ["sh", "Sh"], ["on", "SOT"], ["sv", "Sv"]];

function Stats({ players, loading, games, updatedAt, cat, setCat, teamShots }) {
  const [sort, setSort] = useState("pts");
  const { rows, more } = rankRows(players, cat, 5);
  const c = LEADER_CATS.find((x) => x.k === cat);
  const table = [...players].sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || b.pts - a.pts || String(a.name || "").localeCompare(String(b.name || "")));
  if (loading) return <p className="text-center text-sm text-slate-400 py-10">Adding up the season…</p>;
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-400 px-1">Through {games} game{games === 1 ? "" : "s"}{updatedAt ? ` · Updated ${new Date(updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Phoenix" })}` : ""}</p>
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 no-scrollbar">
        {LEADER_CATS.map(({ k, label }) => (
          <button key={k} onClick={() => setCat(k)} aria-pressed={cat === k} className={`h-11 px-4 rounded-full text-[13px] font-black whitespace-nowrap ${cat === k ? "bg-white text-slate-900" : "bg-slate-900 ring-1 ring-white/10 text-slate-300"}`}>{label}</button>
        ))}
      </div>
      <Card title={c.label} action={c.hint && <span className="text-[11px] text-slate-400">{c.hint}</span>} flush>
        {rows.length === 0 ? <div className="px-4"><Empty>None yet.</Empty></div> : (
          <ol className="divide-y divide-white/5">
            {rows.map((r) => {
              const top = r.rank === 1;
              return (
                <li key={`${r.num}|${r.name}`} className={`px-4 py-3 flex items-center gap-3 ${top ? "bg-white/[0.03]" : ""}`}>
                  <span className={`w-7 text-[13px] font-black tabular-nums ${top ? "text-yellow-300" : "text-slate-400"}`}>{r.tied ? `T${r.rank}` : r.rank}</span>
                  <Jersey num={r.num} name={r.name} lead={top} />
                  <span className="flex-1 min-w-0">
                    <span className={`block truncate text-[15px] ${top ? "font-black" : "font-semibold text-slate-100"}`}>{r.name}</span>
                    <span className="block text-[11px] text-slate-400 truncate">{leaderNote(cat, r)}</span>
                  </span>
                  <span className={`tabular-nums font-black ${top ? "text-2xl" : "text-lg text-slate-100"}`}>{r[cat]}</span>
                </li>
              );
            })}
          </ol>
        )}
        {more > 0 && <p className="px-4 py-2.5 text-[12px] text-slate-400 border-t border-white/5">+{more} more tied at {rows[rows.length - 1][cat]}</p>}
      </Card>
      <Card title="Team">
        <div className="grid grid-cols-4 gap-2 text-center">
          {[["Goals / game", per(teamShots.g, games)], ["Shots / game", per(teamShots.sh, games)], ["On target", teamShots.onShots ? pctOf(teamShots.on, teamShots.onShots) : "–"], ["Conversion", pctOf(teamShots.g, teamShots.sh)]].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-800/70 py-2.5 px-1"><div className="text-lg font-black tabular-nums leading-none">{v}</div><div className="text-[10px] font-bold text-slate-400 mt-1 leading-tight">{k}</div></div>
          ))}
        </div>
      </Card>
      <Card title="Player stats" action={<span className="text-[11px] text-slate-400">Tap a column to sort</span>} flush>
        {table.length === 0 ? <div className="px-4"><Empty>No player stats yet.</Empty></div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-[11px] text-slate-400 border-b border-white/10">
                  <th className="sticky left-0 bg-slate-900 text-left font-bold pl-4 pr-2 py-2">Player</th>
                  {TABLE_COLS.map(([k, label]) => (
                    <th key={k} aria-sort={sort === k ? "descending" : "none"} className="px-0.5 font-bold"><button onClick={() => setSort(k)} className={`min-w-9 h-11 px-1.5 ${sort === k ? "text-white underline underline-offset-4 decoration-2" : ""}`} style={sort === k ? { textDecorationColor: "#ff5c5c" } : undefined}>{label}</button></th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {table.map((r) => (
                  <tr key={`${r.num}|${r.name}`}>
                    <td className="sticky left-0 bg-slate-900 pl-4 pr-2 py-2.5 max-w-[150px]">
                      <span className="flex items-center gap-2"><span className="w-6 text-right text-[11px] font-black text-slate-400">{r.num || ""}</span><span className="truncate font-semibold">{r.name}</span></span>
                    </td>
                    {TABLE_COLS.map(([k]) => <td key={k} className={`px-2 py-2.5 text-center ${sort === k ? "font-black text-white bg-white/[0.04]" : "text-slate-300"}`}>{r[k] ?? "–"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11px] text-slate-400 px-1 leading-relaxed">GP games played · G goals · A assists · Pts points (2 per goal, 1 per assist) · Sh shots · SOT shots on target (– for games before it was kept) · Sv saves. From games recorded live in the team app.</p>
    </div>
  );
}

// Box scores for the stats: from each game's line on the season page, or
// (older lines) read once from that game's public page.
function useBoxes(list) {
  const [extra, setExtra] = useState({});
  const need = list.filter((g) => g.status !== "live" && !g.box).map((g) => g.shareId).join(",");
  useEffect(() => {
    if (!need) return undefined;
    let live = true;
    Promise.all(need.split(",").map((id) => getDoc(doc(db, "publicGames", id)).then((s) => [id, s.exists() ? s.data().box || boxFromFeed(s.data().feed) : []], () => [id, []])))
      .then((pairs) => { if (live) setExtra(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [need]);
  const finals = list.filter((g) => g.status !== "live");
  const loading = finals.some((g) => !g.box && !(g.shareId in extra));
  return { boxes: finals.map((g) => g.box || extra[g.shareId] || []), loading, games: finals.length };
}

const TABS = [["home", "Overview"], ["schedule", "Schedule"], ["stats", "Stats"]];
const STICKY_TOP = { top: "env(safe-area-inset-top)" };

function Season() {
  const seasonId = seasonIdFromUrl();
  const { loading, game: team } = useGame(seasonId, "publicTeams");
  // The open game is a history entry, so the phone's back gesture returns
  // to the team page instead of leaving it.
  const [pick, setPick] = useState(() => { try { return window.history.state?.gc || ""; } catch { return ""; } });
  useEffect(() => {
    const onPop = (e) => setPick(e.state?.gc || "");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const openGame = (id) => {
    if (!id) return;
    try { window.history.pushState({ gc: id }, ""); } catch { /* still opens */ }
    setPick(id);
    window.scrollTo(0, 0);
  };
  const closeGame = () => { if (window.history.state?.gc) window.history.back(); else setPick(""); };
  const [tab, setTab] = useState(() => (["schedule", "stats"].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : "home"));
  const [cat, setCat] = useState("g");
  // (While a game is open, its page sets the title; this puts it back after.)
  useEffect(() => { if (!pick) document.title = team?.teamId ? `Brophy ${getTeam(team.teamId).name} Soccer` : "Brophy Soccer"; }, [team?.teamId, pick]);
  const { list } = seasonView(team?.games || {}, todayKey());
  const box = useBoxes(list);
  const players = seasonPlayers(box.boxes);
  if (loading) return <Shell><p className="text-center text-slate-400 py-20">Loading…</p></Shell>;
  if (!team) return <Shell><TopBar /><div className="text-center py-20 px-6"><p className="text-lg font-black">This link isn't available</p><p className="text-sm text-slate-400 mt-1">It may have been turned off. Ask the coach for a new one.</p></div></Shell>;
  if (pick) return <Gamecast key={pick} shareId={pick} onBack={closeGame} backLabel="Team page" />;
  const info = getTeam(team.teamId);
  const liveGame = list.find((g) => g.status === "live");
  const upcoming = upcomingGames(team.schedule || [], list, todayKey());
  const record = seasonRecord(list);
  const form = recentForm(list, 5);
  const teamShots = box.boxes.flat().reduce((t, r) => ({ g: t.g + (r.g || 0), sh: t.sh + (r.sh || 0), on: t.on + (r.on || 0), onShots: t.onShots + (r.on != null ? r.sh || 0 : 0) }), { g: 0, sh: 0, on: 0, onShots: 0 });
  const go = (t, k) => { if (k) setCat(k); setTab(t); try { window.history.replaceState(null, "", t === "home" ? window.location.pathname : `#${t}`); } catch { /* fine */ } window.scrollTo(0, 0); };
  return (
    <Shell>
      <TopBar />
      <header className="relative overflow-hidden px-4 pt-4 pb-4" style={{ background: `linear-gradient(165deg, ${RED} 0%, #5c0000 75%, #2a0000 100%)` }}>
        <div className="relative flex items-center gap-3">
          <img src="/brand/logo-white.png" alt="Brophy College Preparatory" className="h-10 w-auto" />
        </div>
        <h1 className="relative text-[26px] font-black leading-tight mt-3">{info.level} Soccer</h1>
        <div className="relative flex items-center gap-3 mt-2">
          <span className="text-[15px] font-black tabular-nums">{record.w}-{record.l}-{record.d}</span>
          <span className="text-[12px] text-white/70">{record.gp} played</span>
          {form.length > 0 && <span className="flex gap-1 ml-auto" aria-label="Last results, newest first">{form.map(({ r, g }) => <ResBadge key={g.shareId} r={r} size="w-6 h-6 text-[10px]" />)}</span>}
        </div>
      </header>
      <nav className="sticky z-30 border-b border-white/10" style={{ ...STICKY_TOP, backgroundColor: INK }}>
        <div className="grid grid-cols-3">
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => go(k)} aria-current={tab === k ? "page" : undefined} className={`h-12 text-[14px] font-black relative ${tab === k ? "text-white" : "text-slate-400"}`}>
              {label}{k === "home" && liveGame && <span aria-label="live" className="absolute top-3 ml-1 w-1.5 h-1.5 rounded-full bg-red-500 motion-safe:animate-pulse" />}
              {tab === k && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-[3px] rounded-full" style={{ backgroundColor: "#ff5c5c" }} />}
            </button>
          ))}
        </div>
      </nav>
      <main className="px-4 pt-4" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        {tab === "home" && <Home list={list} liveGame={liveGame} upcoming={upcoming} record={record} players={players} open={openGame} go={go} />}
        {tab === "schedule" && <Schedule list={list} upcoming={upcoming} open={openGame} />}
        {tab === "stats" && <Stats players={players} loading={box.loading} games={box.games} updatedAt={team.updatedAt} cat={cat} setCat={setCat} teamShots={teamShots} />}
        <p className="text-center text-[11px] text-slate-400 pt-6">Brophy College Preparatory · Phoenix, AZ</p>
      </main>
    </Shell>
  );
}

// ─── One game (/live/<shareId>) ───────────────────────────────────────────
// Scoreboard with scorers, then Summary (recap / live pitch / key moments),
// Stats and Play-by-play tabs.
const KEY_TYPES = new Set(["goal", "opp_goal", "yellow", "red", "opp_yellow", "opp_red", "sub"]);
function KeyMoments({ game }) {
  const rows = (game.feed || []).filter((r) => KEY_TYPES.has(r.t));
  if (!rows.length) return <Empty>Goals, cards and subs show up here.</Empty>;
  let half = 1;
  const out = [];
  for (const r of rows) {
    if ((r.half || 1) > half) { half = r.half; out.push(<li key={`h${half}`} className="py-1.5 text-center text-[12px] font-semibold text-slate-400">{half === 2 ? "Half time" : half === 3 ? "Overtime" : "Overtime 2"}</li>); }
    const them = r.t.startsWith("opp_");
    const main = r.t === "sub" ? `${r.on?.name || "Player"}` : them ? game.opponent : r.how === "own" ? "Own goal" : r.p?.name || "Brophy";
    const sub = r.t === "sub" ? (r.off ? `for ${r.off.name}` : "on") : r.t === "goal" && r.a ? `assist ${r.a.name}` : r.how === "pen" ? "penalty" : r.how === "fk" ? "free kick" : r.how === "corner" ? "from a corner" : "";
    const big = r.t === "goal" || r.t === "opp_goal";
    const side = (
      <span className={`flex-1 min-w-0 flex items-center gap-2 ${them ? "flex-row-reverse text-right" : ""}`}>
        <FeedIcon t={r.t} />
        <span className="min-w-0"><span className={`block truncate text-[14px] ${big ? "font-black" : "font-semibold text-slate-200"}`}>{main}</span>{sub && <span className="block truncate text-[11px] text-slate-400">{sub}</span>}</span>
      </span>
    );
    out.push(
      <li key={r.id} className="py-2.5 flex items-center gap-2">
        {them ? <span className="flex-1" /> : side}
        <span className={`shrink-0 w-11 h-7 rounded-full flex items-center justify-center text-[12px] font-black tabular-nums ${big ? "text-white" : "bg-slate-800 text-slate-300"}`} style={big ? { backgroundColor: them ? "#475569" : RED } : undefined}>{r.min}′</span>
        {them ? side : <span className="flex-1" />}
      </li>,
    );
  }
  return <ul className="divide-y divide-white/5">{out}</ul>;
}

function Gamecast({ shareId = shareIdFromUrl(), onBack = null, backLabel = "Back" }) {
  const { loading, game } = useGame(shareId);
  const ms = useClock(game?.clock);
  const [tab, setTab] = useState("summary");
  useEffect(() => {
    if (game) document.title = `Brophy ${game.score?.us ?? 0}–${game.score?.them ?? 0} ${game.opponent}${game.status === "final" ? " (Final)" : " — live"}`;
  }, [game]);
  // Goal / shot moments: when a new one arrives (not on first load), send the
  // ball at the goal and flash a banner.
  // Every play id seen so far: an undo makes an older play the last one
  // again, and that must not replay its animation.
  const seen = useRef(null);
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    if (!game) return undefined;
    const feed = game.feed || [];
    const last = feed[feed.length - 1];
    const first = seen.current === null;
    const isNew = Boolean(last?.id) && !first && !seen.current.has(last.id);
    seen.current = new Set([...(seen.current || []), ...feed.map((r) => r.id)]);
    if (!isNew) return undefined;
    const us = ["goal", "shot_on", "shot_off"].includes(last.t); const them = ["opp_goal", "opp_shot"].includes(last.t);
    if (!us && !them) return undefined;
    const goal = last.t === "goal" || last.t === "opp_goal";
    const next = { to: { x: last.t === "shot_off" ? 0.7 : 0.5, y: us ? 0.035 : 0.965 }, color: us ? RED : "#111827", banner: goal ? (us ? `Goal, Brophy${last.how !== "own" && last.p?.name ? ` · ${last.p.name}` : ""}` : `Goal, ${game.opponent}`) : null, us };
    setTimeout(() => setFlash(next), 0);
    return undefined;
  }, [game]);
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(null), flash.banner ? 4500 : 1600);
    return () => clearTimeout(t);
  }, [flash]);

  if (loading) return <Shell><TopBar onBack={onBack} backLabel={backLabel} /><p className="text-center text-slate-400 py-20">Loading the game…</p></Shell>;
  if (!game) return <Shell><TopBar onBack={onBack} backLabel={backLabel} /><div className="text-center py-20 px-6"><p className="text-lg font-black">This gamecast isn't available</p><p className="text-sm text-slate-400 mt-1">The link may have been turned off, or the game hasn't been shared yet. Ask the coach for a new link.</p></div></Shell>;

  const live = settleStale(game, todayKey()).status !== "final";
  const s = game.stats || {};
  const feed = [...(game.feed || [])].reverse();
  const period = ({ 1: "1st half", 2: "2nd half", 3: "Overtime 1", 4: "Overtime 2" })[game.clock?.half] || "1st half";
  const status = !live ? "Full time" : game.clock?.running ? period : ms === 0 ? "Pre-game" : (game.clock?.half || 1) >= 2 ? `${period} · paused` : "Half time / paused";
  const goals = recapGoals(game.feed, game.opponent);
  const usGoals = goals.filter((g) => g.us); const themGoals = goals.filter((g) => !g.us);
  return (
    <Shell>
      <TopBar onBack={onBack} backLabel={backLabel} />
      <div className="text-white px-4 pt-3 pb-4" style={{ background: `linear-gradient(180deg, ${RED}, #5c0000)` }}>
        <div className="flex items-center justify-between text-[12px] font-semibold text-white/80">
          <span className="flex items-center gap-1.5">{live && <span className="w-2 h-2 rounded-full bg-white motion-safe:animate-pulse" />}{live ? "Live" : "Final"}</span>
          <span>{dayLabel(game.date)} · {game.homeAway === "away" ? "Away" : "Home"}</span>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 mt-3">
          <div className="text-center min-w-0"><div className="text-[15px] font-black truncate">Brophy</div></div>
          <div className="text-5xl font-black tabular-nums leading-none">{game.score?.us ?? 0}<span className="text-white/50 text-3xl align-middle mx-2">–</span>{game.score?.them ?? 0}</div>
          <div className="text-center min-w-0"><div className="text-[15px] font-black truncate">{game.opponent}</div></div>
        </div>
        <div className="text-center mt-2 text-[12px] font-bold text-white/85">{live ? <><span className="text-lg font-black tabular-nums mr-2">{fmt(ms)}</span>{status}</> : status}{game.pens ? ` · Penalties ${game.pens.us}–${game.pens.them}` : ""}</div>
        {goals.length > 0 && (
          <div className="grid grid-cols-2 gap-6 mt-2 text-[11px] font-semibold text-white/85 leading-snug">
            <div className="text-right">{usGoals.map((g, i) => <div key={i}>{g.name === "Own goal" ? "Own goal" : lastName(g.name)} {g.min}′</div>)}</div>
            <div>{themGoals.map((g, i) => <div key={i}>{g.min}′</div>)}</div>
          </div>
        )}
      </div>
      <nav className="sticky z-30 border-b border-white/10 grid grid-cols-3" style={{ ...STICKY_TOP, backgroundColor: INK }}>
        {[["summary", "Summary"], ["stats", "Stats"], ["pbp", "Play-by-play"]].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined} className={`h-12 text-[14px] font-black relative ${tab === k ? "text-white" : "text-slate-400"}`}>
            {label}{tab === k && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-[3px] rounded-full" style={{ backgroundColor: "#ff5c5c" }} />}
          </button>
        ))}
      </nav>

      {flash?.banner && <div role="status" className="mx-4 mt-3 rounded-2xl px-4 py-3 flex items-center justify-center gap-2 text-xl font-black text-white" style={{ backgroundColor: flash.us ? RED : "#1e293b" }}><span className="w-6 h-6 shrink-0"><Ball color={flash.us ? RED : "#475569"} /></span><span className="truncate">{flash.banner}</span></div>}

      <div className="px-4 py-4 space-y-3" style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}>
        {tab === "summary" && (<>
          {!live && <Recap game={game} />}
          {live && game.ball?.side && (
            <div className="flex items-center justify-center gap-2 text-sm font-bold">
              <span className="w-5 h-5 inline-block"><Ball color={game.ball.side === "them" ? "#111827" : RED} /></span>
              {game.ball.side === "them" ? `${game.opponent} has the ball` : game.ball.name ? `${game.ball.num ? `#${game.ball.num} ` : ""}${game.ball.name} has the ball` : "Brophy has the ball"}
            </div>
          )}
          {live && game.slots?.length > 0 && <Pitch game={game} flash={flash} />}
          <Card title="Key moments">
            <div className="flex justify-between text-[12px] font-semibold text-slate-400 pb-1"><span>Brophy</span><span className="truncate max-w-[50%]">{game.opponent}</span></div>
            <KeyMoments game={game} />
          </Card>
        </>)}
        {tab === "stats" && (
          <Card title="Team stats">
            <div className="flex justify-between text-[12px] font-semibold text-slate-400"><span>Brophy</span><span className="truncate max-w-[50%]">{game.opponent}</span></div>
            {s.possession != null && <PossessionBar us={s.possession} />}
            <div className="divide-y divide-white/5">
              <StatRow label="Shots" us={s.shots} them={s.oppShots} />
              <StatRow label="Shots on target" us={s.shotsOn} them={s.oppShotsOn ?? null} />
              <StatRow label="Corners" us={s.corners} them={s.oppCorners} />
              <StatRow label="Fouls" us={s.fouls} them={s.oppFouls ?? null} lowerBetter />
              <StatRow label="Yellow cards" us={s.yellow || 0} them={s.oppYellow ?? null} lowerBetter />
              <StatRow label="Red cards" us={s.red || 0} them={s.oppRed ?? null} lowerBetter />
            </div>
          </Card>
        )}
        {tab === "pbp" && (
          <Card title="Play-by-play" flush>
            {feed.length === 0 ? <div className="px-4"><Empty>Nothing yet. Plays show up here as they happen.</Empty></div> : (
              <ul className="divide-y divide-white/5">
                {feed.map((r) => {
                  const big = r.t === "goal" || r.t === "opp_goal";
                  return (
                    <li key={r.id} className={`flex items-start gap-3 px-4 py-2.5 ${big ? "font-black" : ""}`}>
                      <span className="w-9 text-sm font-black tabular-nums text-slate-400 shrink-0">{r.min}′</span>
                      <span className="shrink-0 mt-0.5"><FeedIcon t={r.t} /></span>
                      <span className={`text-sm leading-snug ${big ? "text-white" : "text-slate-200"}`} style={r.t === "goal" ? { color: "#ff8a8a" } : undefined}>{feedText(r, game.opponent)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
        <p className="text-center text-[11px] text-slate-400 pt-2">Brophy Soccer gamecast · updated live by the team's stat keeper</p>
      </div>
    </Shell>
  );
}

// Page frame. The strip under the phone's clock/battery stays solid so
// nothing scrolls behind it.
const Shell = ({ children }) => (
  <div className="min-h-screen text-white" style={{ backgroundColor: INK }}>
    <div className="fixed top-0 inset-x-0 z-50 pointer-events-none" style={{ height: "env(safe-area-inset-top)", backgroundColor: INK }} />
    <div className="max-w-md mx-auto">{children}</div>
  </div>
);

createRoot(document.getElementById("root")).render(<StrictMode>{seasonIdFromUrl() ? <Season /> : <Gamecast />}</StrictMode>);
