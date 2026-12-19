import { useEffect, useRef, useState } from "react";
import { doc, updateDoc, deleteDoc, setDoc, onSnapshot, deleteField, getDocFromServer } from "firebase/firestore";
import { ChevronRight } from "lucide-react";
import { db } from "../../firebase";
import { toast } from "../../lib/toast";
import { jerseyFor } from "../../data/rosterPositions";
import { buildPublicGame, newShareId, publicGameSummary } from "../../lib/gamecast";
import { RED, nowMs, copyText } from "./common";

// ─── Public gamecast (anyone with the link can watch) ──────────────────────
// A shared game has game.shareId; its public copy lives at
// publicGames/{shareId} (see lib/gamecast.js for exactly what's in it).
export const gamecastUrl = (shareId) => `${window.location.origin}/live/${shareId}`;
// Public pages are seen by anyone: a name that is really an email username
// (no real name on the account) is shown as "Player" instead.
const emailUser = (p) => String(p.email || "").split("@")[0].toLowerCase();
export const publicPerson = (playerById, teamId) => (uid) => {
  const p = playerById[uid] || {};
  const raw = String(p.name || "").trim();
  const name = !raw || raw.includes("@") || (emailUser(p) && raw.toLowerCase() === emailUser(p)) ? "Player" : raw;
  return { name, num: jerseyFor(p, teamId) };
};
export const writePublicGame = (game, events, playerById, shareId = game.shareId) =>
  setDoc(doc(db, "publicGames", shareId), buildPublicGame(game, events, publicPerson(playerById, game.teamId), nowMs()));
// Keep the public copy current while this screen is open (debounced).
// Every phone that can record and has this game open does it (tracker or
// summary), so the gamecast keeps going if the tracking phone is on an old
// version, asleep, or hands over. Identical content isn't written twice.
// The team's season gamecast link (appConfig/gamecast_<team>.seasonId →
// publicTeams/{seasonId}): one link that always shows the current game.
export const seasonUrl = (seasonId) => `${window.location.origin}/live/t/${seasonId}`;
export function useSeasonCast(teamId) {
  // Remember which team the id was read for: right after a team switch the
  // old team's id must not be used (it would publish this team's games onto
  // the other team's season page).
  const [state, setState] = useState({ teamId: "", seasonId: "" });
  useEffect(() => {
    if (!teamId) return undefined;
    return onSnapshot(doc(db, "appConfig", `gamecast_${teamId}`), (snap) => setState({ teamId, seasonId: snap.data()?.seasonId || "" }), () => setState({ teamId, seasonId: "" }));
  }, [teamId]);
  return teamId && state.teamId === teamId ? state.seasonId : "";
}
export const writeSeasonEntry = (seasonId, shareId, summary) =>
  updateDoc(doc(db, "publicTeams", seasonId), { [`games.${shareId}`]: summary, updatedAt: nowMs() });

export function usePublicGameSync(game, events, playerById, active) {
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
export const shareGamecast = async (game) => {
  const url = gamecastUrl(game.shareId);
  const title = `Brophy ${game.homeAway === "away" ? "@" : "vs"} ${game.opponent} — live gamecast`;
  if (navigator.share) { try { await navigator.share({ title, text: title, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  copyText(url);
};
// Coach card on the game summary: turn sharing on/off, copy or send the link.
export function GamecastCard({ game, events, playerById }) {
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
          <button onClick={start} disabled={busy} className="w-full h-12 rounded-2xl bg-white border-2 text-sm font-black disabled:opacity-60" style={{ borderColor: RED, color: RED }}>{busy ? "…" : "Turn on & get the link"}</button>
        </>
      ) : (
        <>
          <p className="text-[12px] text-emerald-700 font-semibold mt-0.5">On — anyone with the link can watch.</p>
          <p className="text-[11px] text-slate-500 break-all bg-slate-50 rounded-lg px-2 py-1.5 my-2 font-mono">{gamecastUrl(game.shareId)}</p>
          <div className="grid grid-cols-3 gap-2">
            <button onClick={() => shareGamecast(game)} className="h-11 rounded-xl text-white text-xs font-black" style={{ backgroundColor: RED }}>Share link</button>
            <button onClick={() => copyText(gamecastUrl(game.shareId))} className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">Copy</button>
            <a href={`${gamecastUrl(game.shareId)}?app=1`} target="_blank" rel="noopener noreferrer" className="h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center">Open</a>
          </div>
          <button onClick={stop} disabled={busy} className="w-full h-11 mt-1 text-[13px] font-bold text-slate-600">Stop sharing</button>
        </>
      )}
    </div>
  );
}

// Coach card on the games list: ONE link (and QR code) for the whole season.
// While it's on, every new game is shared automatically and the link always
// shows the game being played, or the results when there isn't one.
export function SeasonCastCard({ teamId, games, eventsByGame, playerById, ready = true }) {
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
  // While the season link is on, EVERY game belongs on it: games recorded
  // before it was turned on (or never shared) are shared here, once, and all
  // results are written to the season page. A game whose sharing a coach
  // turned off (shareId === "") stays off.
  const backfilled = useRef("");
  useEffect(() => {
    if (!seasonId || !ready || backfilled.current === seasonId) return;
    backfilled.current = seasonId;
    (async () => {
      const entries = {};
      for (const g of games) {
        let shareId = g.shareId;
        if (shareId === "") continue;
        const ev = eventsByGame[g.id] || [];
        const pub = buildPublicGame(g, ev, publicPerson(playerById, teamId), nowMs());
        if (!shareId) {
          // This phone's copy may be old: ask the server before making a
          // second link for a game that already has one (no signal = skip).
          const fresh = await getDocFromServer(doc(db, "games", g.id));
          if (!fresh.exists() || fresh.data().shareId === "") continue;
          shareId = fresh.data().shareId;
        }
        if (!shareId) {
          shareId = newShareId();
          await setDoc(doc(db, "publicGames", shareId), pub);
          await updateDoc(doc(db, "games", g.id), { shareId });
        }
        entries[`games.${shareId}`] = publicGameSummary(pub);
      }
      if (Object.keys(entries).length) await updateDoc(doc(db, "publicTeams", seasonId), { ...entries, updatedAt: nowMs() });
    })().catch((e) => { backfilled.current = ""; console.warn("season backfill failed", e?.code || e); });
  }, [seasonId, ready, games, eventsByGame, playerById, teamId]);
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
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full min-h-11 flex items-center justify-between text-left">
        <span><span className="block font-bold text-sm text-slate-900">Season gamecast link</span><span className={`block text-[11px] font-semibold ${seasonId ? "text-emerald-700" : "text-slate-500"}`}>{seasonId ? "On — every game, past and live" : "One link + QR code for parents, all season"}</span></span>
        <ChevronRight className={`w-4 h-4 text-slate-500 motion-safe:transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (!seasonId ? (
        <>
          <p className="text-[12px] text-slate-500 mt-2 mb-2">Post it once. It always shows the game being played — score, clock, play-by-play — and every past result the rest of the time. All games are shared automatically. Names and numbers only, no photos.</p>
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
          <a href={`${seasonUrl(seasonId)}?app=1`} target="_blank" rel="noopener noreferrer" className="mt-2 h-11 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center">Open the season page</a>
          <button onClick={stop} disabled={busy} className="w-full h-11 mt-1 text-[13px] font-bold text-slate-600">Turn off the season link</button>
        </>
      ))}
    </div>
  );
}
