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
import { feedText, seasonView, recapGoals, boxFromFeed, seasonLeaders, LEADER_CATS, summaryResult, seasonRecord, upcomingGames, settleStale } from "../lib/gamecast.js";
import { getTeam } from "../data/teams.js";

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

const FEED_ICON = { goal: "⚽", opp_goal: "⚽", shot_on: "🎯", shot_off: "↗", opp_shot: "↘", save: "🧤", corner: "⛳", opp_corner: "⛳", yellow: "🟨", red: "🟥", foul: "✋", opp_foul: "✋", opp_yellow: "🟨", opp_red: "🟥", sub: "🔁" };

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
      {typeof us === "number" && typeof them === "number" && <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-700 mt-1"><div style={{ width: `${w}%`, backgroundColor: RED }} /><div className="flex-1 bg-slate-300" /></div>}
    </div>
  );
};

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
      {back ? <button onClick={back} className="h-9 px-3 rounded-full bg-slate-800 text-xs font-bold text-slate-100 active:bg-slate-700">← {onBack ? backLabel : "Back to app"}</button> : <span />}
      {FROM_APP && onBack && <a href="/" className="h-9 px-3 rounded-full bg-slate-800 text-xs font-bold text-slate-100 flex items-center active:bg-slate-700">Team app →</a>}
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
  const word = us > them ? "Brophy win" : us < them ? "Final" : pk > 0 ? "Brophy win on penalties" : pk < 0 ? "Final" : "Draw";
  const goals = recapGoals(game.feed, game.opponent);
  const line = `Final: Brophy ${us}–${them} ${game.opponent}${game.pens ? ` (${game.pens.us}–${game.pens.them} on penalties)` : ""}`;
  return (
    <div className="rounded-2xl p-4" style={{ background: `linear-gradient(160deg, ${RED}, #4a0000)` }}>
      <div className="text-[11px] font-black tracking-widest text-white/75">FULL TIME · {String(word).toUpperCase()}</div>
      <div className="text-2xl font-black mt-0.5 leading-tight">Brophy {us}–{them} {game.opponent}</div>
      {goals.length > 0 && (
        <ul className="mt-2 space-y-1">
          {goals.map((g, i) => (
            <li key={i} className={`text-sm flex gap-2 ${g.us ? "text-white font-bold" : "text-white/70"}`}>
              <span className="w-9 tabular-nums shrink-0">{g.min}′</span>
              <span>⚽ {g.us && g.num ? `#${g.num} ` : ""}{g.name}{g.assist ? <span className="font-normal text-white/75"> (assist {g.assist})</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => shareResult(line)} className="w-full h-11 mt-3 rounded-xl bg-white text-sm font-black" style={{ color: RED }}>Share the result</button>
    </div>
  );
}

// ─── Season link (/live/t/<seasonId>) ─────────────────────────────────────
// The team's public page: a welcome screen, the schedule with results, and
// season leaders. Names + jersey numbers only. Tap any game for its gamecast.
const todayKey = () => { try { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Phoenix" }); } catch { return new Date().toISOString().slice(0, 10); } };
const dayLabel = (key, opts = { weekday: "short", month: "short", day: "numeric" }) => { const [y, m, d] = String(key || "").split("-").map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString("en-US", opts) : ""; };
const timeLabel = (hhmm) => { const [h, m] = String(hhmm || "").split(":").map(Number); if (!Number.isFinite(h)) return ""; return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const RES_STYLE = { LIVE: "bg-red-600 text-white", W: "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30", L: "bg-red-500/15 text-red-300 ring-1 ring-red-400/30", D: "bg-slate-500/20 text-slate-200 ring-1 ring-slate-400/30" };

const Card = ({ title, action, children, className = "" }) => (
  <section className={`rounded-2xl bg-slate-900/70 ring-1 ring-white/10 ${className}`}>
    {(title || action) && <div className="flex items-center justify-between px-4 pt-3.5 pb-1"><h2 className="text-[11px] font-black tracking-[0.14em] text-slate-400 uppercase">{title}</h2>{action}</div>}
    <div className="px-4 pb-4 pt-1">{children}</div>
  </section>
);
const LinkBtn = ({ onClick, children }) => <button onClick={onClick} className="text-[11px] font-bold text-red-300 active:text-red-200">{children} ›</button>;

const ResultRow = ({ g, onOpen }) => {
  const r = summaryResult(g);
  return (
    <button onClick={onOpen} className="w-full py-2.5 flex items-center gap-3 text-left active:opacity-70">
      <span className={`w-9 h-9 rounded-lg flex items-center justify-center text-[11px] font-black shrink-0 ${RES_STYLE[r]} ${r === "LIVE" ? "animate-pulse" : ""}`}>{r}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold truncate">{g.homeAway === "away" ? "at " : "vs "}{g.opponent}</span>
        <span className="block text-xs text-slate-400">{dayLabel(g.date)}{g.pens ? ` · PK ${g.pens.us}–${g.pens.them}` : ""}</span>
      </span>
      <span className="text-lg font-black tabular-nums">{g.us}–{g.them}</span>
      <span className="text-slate-500">›</span>
    </button>
  );
};
const FixtureRow = ({ e }) => (
  <div className="py-2.5 flex items-center gap-3">
    <span className="w-9 shrink-0 text-center leading-tight"><span className="block text-[10px] font-black text-red-300 uppercase">{dayLabel(e.date, { month: "short" })}</span><span className="block text-lg font-black">{Number(String(e.date).slice(8, 10))}</span></span>
    <span className="flex-1 min-w-0">
      <span className="block font-bold truncate">{e.title}</span>
      <span className="block text-xs text-slate-400 truncate">{[dayLabel(e.date, { weekday: "long" }), timeLabel(e.start), e.location].filter(Boolean).join(" · ")}</span>
    </span>
  </div>
);

function Welcome({ team, list, liveGame, upcoming, record, leaders, open, go }) {
  const next = upcoming[0];
  const last = list.find((g) => g.status !== "live");
  const scorer = leaders?.g?.[0];
  return (
    <div className="space-y-3">
      {liveGame && (
        <button onClick={() => open(liveGame.shareId)} className="w-full text-left rounded-2xl p-4 ring-1 ring-white/15 shadow-xl active:opacity-90" style={{ background: `linear-gradient(150deg, ${RED}, #4a0000)` }}>
          <div className="flex items-center gap-2 text-[11px] font-black tracking-[0.14em]"><span className="w-2 h-2 rounded-full bg-white animate-pulse" />LIVE NOW</div>
          <div className="mt-2 flex items-center gap-3">
            <span className="flex-1 min-w-0 text-lg font-black leading-tight">Brophy <span className="text-white/60 font-bold">{liveGame.homeAway === "away" ? "at" : "vs"}</span> {liveGame.opponent}</span>
            <span className="text-4xl font-black tabular-nums">{liveGame.us}–{liveGame.them}</span>
          </div>
          <div className="mt-3 h-10 rounded-xl bg-white text-sm font-black flex items-center justify-center" style={{ color: RED }}>Watch the gamecast</div>
        </button>
      )}
      <div className="grid grid-cols-3 gap-2">
        {[["Record", `${record.w}-${record.l}-${record.d}`, "W-L-D"], ["Goals for", record.gf, "season"], ["Against", record.ga, "season"]].map(([k, v, sub]) => (
          <div key={k} className="rounded-2xl bg-slate-900/70 ring-1 ring-white/10 p-3 text-center">
            <div className="text-2xl font-black tabular-nums">{v}</div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</div>
            <div className="text-[9px] text-slate-500">{sub}</div>
          </div>
        ))}
      </div>
      <Card title="Next game" action={upcoming.length > 1 && <LinkBtn onClick={() => go("schedule")}>Full schedule</LinkBtn>}>
        {next ? <FixtureRow e={next} /> : <p className="text-sm text-slate-400 py-2">No upcoming games on the schedule yet.</p>}
      </Card>
      <Card title="Latest result" action={list.length > 1 && <LinkBtn onClick={() => go("schedule")}>All results</LinkBtn>}>
        {last ? <ResultRow g={last} onOpen={() => open(last.shareId)} /> : <p className="text-sm text-slate-400 py-2">Results show up here after the first game.</p>}
      </Card>
      {scorer && (
        <Card title="Top scorer" action={<LinkBtn onClick={() => go("stats")}>Team leaders</LinkBtn>}>
          <div className="flex items-center gap-3 py-1">
            <span className="w-11 h-11 rounded-full flex items-center justify-center font-black text-white" style={{ backgroundColor: RED }}>{scorer.num || "–"}</span>
            <span className="flex-1 min-w-0 font-bold truncate">{scorer.name}</span>
            <span className="text-2xl font-black tabular-nums">{scorer.g}<span className="text-xs font-bold text-slate-400 ml-1">goals</span></span>
          </div>
        </Card>
      )}
      <p className="text-center text-[11px] text-slate-500 pt-1">{team.name} · Brophy College Preparatory · Phoenix, AZ</p>
    </div>
  );
}

function Schedule({ list, upcoming, open }) {
  return (
    <div className="space-y-3">
      <Card title={`Upcoming${upcoming.length ? ` · ${upcoming.length}` : ""}`}>
        {upcoming.length === 0 ? <p className="text-sm text-slate-400 py-2">No upcoming games on the schedule yet.</p> : <div className="divide-y divide-white/5">{upcoming.map((e, i) => <FixtureRow key={`${e.date}${e.start}${i}`} e={e} />)}</div>}
      </Card>
      <Card title={`Results${list.length ? ` · ${list.length}` : ""}`}>
        {list.length === 0 ? <p className="text-sm text-slate-400 py-2">Results show up here after the first game.</p> : <div className="divide-y divide-white/5">{list.map((g) => <ResultRow key={g.shareId} g={g} onOpen={() => open(g.shareId)} />)}</div>}
      </Card>
    </div>
  );
}

function Stats({ leaders, loading, games }) {
  return (
    <div className="space-y-3">
      {loading && <p className="text-center text-sm text-slate-400 py-6">Adding up the season…</p>}
      {!loading && LEADER_CATS.map(({ k, label, hint }) => {
        const rows = leaders[k] || [];
        return (
          <Card key={k} title={label} action={hint && <span className="text-[10px] text-slate-500">{hint}</span>}>
            {rows.length === 0 ? <p className="text-sm text-slate-400 py-1">None yet.</p> : (
              <ol className="divide-y divide-white/5">
                {rows.map((r, i) => (
                  <li key={`${r.num}|${r.name}`} className="py-2 flex items-center gap-3">
                    <span className={`w-5 text-center text-xs font-black ${i === 0 ? "text-yellow-300" : "text-slate-500"}`}>{i + 1}</span>
                    <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black shrink-0" style={i === 0 ? { backgroundColor: RED } : { backgroundColor: "#1e293b" }}>{r.num || "–"}</span>
                    <span className={`flex-1 min-w-0 truncate ${i === 0 ? "font-black" : "font-semibold text-slate-200"}`}>{r.name}</span>
                    <span className={`tabular-nums font-black ${i === 0 ? "text-xl" : "text-base text-slate-200"}`}>{r[k]}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        );
      })}
      {!loading && <p className="text-center text-[11px] text-slate-500 px-6">From the {games} game{games === 1 ? "" : "s"} recorded live in the team app this season.</p>}
    </div>
  );
}

// Box scores for the leaders: from each game's line on the season page, or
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

const TABS = [["home", "Home"], ["schedule", "Schedule"], ["stats", "Stats"]];

function Season() {
  const seasonId = seasonIdFromUrl();
  const { loading, game: team } = useGame(seasonId, "publicTeams");
  const [pick, setPick] = useState("");
  const [tab, setTab] = useState(() => (["schedule", "stats"].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : "home"));
  useEffect(() => { document.title = team?.teamId ? `${getTeam(team.teamId).name} Soccer` : "Brophy Soccer"; }, [team?.teamId]);
  const { list } = seasonView(team?.games || {}, todayKey());
  const box = useBoxes(list);
  const leaders = seasonLeaders(box.boxes);
  if (loading) return <Shell><p className="text-center text-slate-400 py-20">Loading…</p></Shell>;
  if (!team) return <Shell><TopBar /><div className="text-center py-20 px-6"><p className="text-lg font-black">This link isn't available</p><p className="text-sm text-slate-400 mt-1">It may have been turned off. Ask the coach for a new one.</p></div></Shell>;
  if (pick) return <Gamecast shareId={pick} onBack={() => setPick("")} backLabel="Team page" />;
  const info = getTeam(team.teamId);
  const liveGame = list.find((g) => g.status === "live");
  const upcoming = upcomingGames(team.schedule || [], list, todayKey());
  const record = seasonRecord(list);
  const go = (t) => { setTab(t); try { window.history.replaceState(null, "", t === "home" ? window.location.pathname : `#${t}`); } catch { /* fine */ } window.scrollTo(0, 0); };
  return (
    <Shell>
      <TopBar />
      <header className="relative overflow-hidden px-5 pt-6 pb-5" style={{ background: `linear-gradient(165deg, ${RED} 0%, #5c0000 70%, #2a0000 100%)` }}>
        <div className="absolute -right-10 -top-10 w-48 h-48 rounded-full bg-white/5" />
        <img src="/brand/logo-white.png" alt="Brophy" className="h-9 w-auto relative" />
        <div className="relative mt-4 text-[11px] font-black tracking-[0.18em] text-white/70 uppercase">{info.level} Soccer</div>
        <h1 className="relative text-3xl font-black leading-tight">{tab === "home" ? "Welcome, Broncos fans" : tab === "schedule" ? "Schedule & results" : "Season leaders"}</h1>
        <p className="relative text-sm text-white/75 mt-1">{tab === "home" ? "Live scores, the schedule and team stats — all in one place." : tab === "schedule" ? "Tap a result for the full gamecast." : "The top five in each category this season."}</p>
      </header>
      <main className="px-4 pt-4 pb-28">
        {tab === "home" && <Welcome team={info} list={list} liveGame={liveGame} upcoming={upcoming} record={record} leaders={leaders} open={setPick} go={go} />}
        {tab === "schedule" && <Schedule list={list} upcoming={upcoming} open={setPick} />}
        {tab === "stats" && <Stats leaders={leaders} loading={box.loading} games={box.games} />}
      </main>
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur border-t border-white/10" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="max-w-md mx-auto grid grid-cols-3">
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => go(k)} className={`h-14 text-xs font-black tracking-wider uppercase relative ${tab === k ? "text-white" : "text-slate-500"}`}>
              {label}{k === "home" && liveGame && <span className="absolute top-3 ml-1 w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />}
              {tab === k && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full" style={{ backgroundColor: "#ff5c5c" }} />}
            </button>
          ))}
        </div>
      </nav>
    </Shell>
  );
}

function Gamecast({ shareId = shareIdFromUrl(), onBack = null, backLabel = "Back" }) {
  const { loading, game } = useGame(shareId);
  const ms = useClock(game?.clock);
  // Browser tab / share-sheet title follows the game.
  useEffect(() => {
    if (game) document.title = `Brophy ${game.score?.us ?? 0}–${game.score?.them ?? 0} ${game.opponent}${game.status === "final" ? " (Final)" : " — live"}`;
  }, [game]);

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

  if (loading) return <Shell><TopBar onBack={onBack} backLabel={backLabel} /><p className="text-center text-slate-400 py-20">Loading the game…</p></Shell>;
  if (!game) return <Shell><TopBar onBack={onBack} backLabel={backLabel} /><div className="text-center py-20 px-6"><p className="text-lg font-black">This gamecast isn't available</p><p className="text-sm text-slate-400 mt-1">The link may have been turned off, or the game hasn't been shared yet. Ask the coach for a new link.</p></div></Shell>;

  const live = settleStale(game, todayKey()).status !== "final";
  const s = game.stats || {};
  const feed = [...(game.feed || [])].reverse();
  const usName = "Brophy"; const away = game.homeAway === "away";
  const period = ({ 1: "1ST HALF", 2: "2ND HALF", 3: "OVERTIME 1", 4: "OVERTIME 2" })[game.clock?.half] || "1ST HALF";
  const pens = game.pens ? `PENALTIES ${game.pens.us}–${game.pens.them}` : "";
  const status = pens ? (live ? pens : `FINAL · ${pens}`) : !live ? "FINAL" : game.clock?.running ? period : ms === 0 ? "PRE-GAME" : (game.clock?.half || 1) >= 2 && ms > 0 ? `${period} · PAUSED` : "PAUSED / HALFTIME";
  return (
    <Shell>
      <TopBar onBack={onBack} backLabel={backLabel} />
      {/* Scoreboard */}
      <div className="sticky top-0 z-20 text-white px-4 pt-3 pb-3 shadow-lg" style={{ background: `linear-gradient(180deg, ${RED}, #6e0000)` }}>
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
        {!live && <Recap game={game} />}
        {/* Ball status line */}
        {live && game.ball?.side && (
          <div className="flex items-center justify-center gap-2 text-sm font-bold">
            <span className="w-5 h-5 inline-block"><Ball color={game.ball.side === "them" ? "#111827" : RED} /></span>
            {game.ball.side === "them" ? `${game.opponent} has the ball` : game.ball.name ? `${game.ball.num ? `#${game.ball.num} ` : ""}${game.ball.name} has the ball` : "Brophy has the ball"}
          </div>
        )}

        {live && game.slots?.length > 0 && <Pitch game={game} flash={flash} />}

        <div className="bg-slate-800 rounded-2xl p-4">
          <div className="flex justify-between text-[11px] font-black tracking-wider text-slate-400 mb-1"><span style={{ color: "#ff8a8a" }}>BROPHY</span><span>TEAM STATS</span><span>{String(game.opponent).toUpperCase().slice(0, 14)}</span></div>
          <StatRow label="Possession" us={s.possession} them={s.possession == null ? null : 100 - s.possession} pct />
          <StatRow label="Shots" us={s.shots} them={s.oppShots} />
          <StatRow label="On target" us={s.shotsOn} them={s.oppShotsOn ?? null} />
          <StatRow label="Corners" us={s.corners} them={s.oppCorners} />
          <StatRow label="Fouls" us={s.fouls} them={s.oppFouls ?? null} />
          {(s.yellow > 0 || s.red > 0 || s.oppYellow > 0 || s.oppRed > 0) && <StatRow label="Cards" us={`${s.yellow || 0}🟨 ${s.red || 0}🟥`} them={s.oppYellow == null ? null : `${s.oppYellow}🟨 ${s.oppRed}🟥`} />}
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

createRoot(document.getElementById("root")).render(<StrictMode>{seasonIdFromUrl() ? <Season /> : <Gamecast />}</StrictMode>);
