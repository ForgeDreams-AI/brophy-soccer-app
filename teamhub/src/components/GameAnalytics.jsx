// ─── Game analytics screens ───────────────────────────────────────────────
// Season (Team / Attack / Passing / Line-ups), per-game insights, and the
// extra player numbers. All derived (lib/gameAnalytics.js) — nothing new to
// tap while tracking.
import { Fragment, useMemo } from "react";
import { goalHow, oppShotMarks, HOW_LABEL } from "../lib/gameStats";
import {
  shotZones, ZONE_LABEL, shotSources, chains, passCompletion, passNetwork, turnoverDamage, regainValue,
  possessionByHalf, goalsByPeriod, firstGoalImpact, scoreStates, pairPlusMinus, startRecords, subImpact,
  minutesLoad, teamSeason, seasonTotals, bestXI, gameTrends, playerTrends, trendDirection,
} from "../lib/gameAnalytics";
import { passTactics } from "../lib/formations";

const RED = "#980000";
const short = (name = "") => { const p = String(name).trim().split(/\s+/).filter(Boolean); return p.length < 2 ? p[0] || "" : `${p[0]} ${p[p.length - 1][0]}.`; };
const sign = (n) => (n > 0 ? `+${n}` : String(n));
const rec = (r) => `${r.w}–${r.d}–${r.l}`;

// These cards also sit inside the white printed game report (#print-sheet),
// so each dark surface / text color has a [#print-sheet_&] light twin.
export const Card = ({ title, hint, children }) => (
  <div className="bg-ink-850 rounded-2xl border border-line p-4 [#print-sheet_&]:bg-white [#print-sheet_&]:border-slate-200">
    {title && <h4 className="font-semibold text-[15px] text-white [#print-sheet_&]:text-slate-900">{title}</h4>}
    {hint && <p className="text-[12px] text-zinc-400 leading-snug mt-0.5 mb-2 [#print-sheet_&]:text-slate-500">{hint}</p>}
    <div className={title && !hint ? "mt-2" : ""}>{children}</div>
  </div>
);
const Row = ({ label, value, sub }) => (
  <div className="flex items-baseline justify-between gap-3 py-2 border-b border-line last:border-0 [#print-sheet_&]:border-slate-100">
    <span className="text-sm text-zinc-200 [#print-sheet_&]:text-slate-700">{label}{sub ? <span className="block text-[12px] text-zinc-400 [#print-sheet_&]:text-slate-500">{sub}</span> : null}</span>
    <span className="text-[15px] font-bold tabular-nums text-white text-right [#print-sheet_&]:text-slate-900">{value}</span>
  </div>
);
const Meter = ({ label, value, right }) => (
  <div className="py-1.5">
    <div className="flex justify-between text-sm"><span className="text-zinc-200 [#print-sheet_&]:text-slate-700">{label}</span><span className="font-bold tabular-nums text-white [#print-sheet_&]:text-slate-900">{value == null ? "–" : `${value}%`}{right ? <span className="text-zinc-400 font-normal [#print-sheet_&]:text-slate-500"> {right}</span> : null}</span></div>
    <div className="h-2 rounded-full bg-ink-700 mt-1.5 overflow-hidden [#print-sheet_&]:bg-slate-200"><div className="h-full rounded-full" style={{ width: `${value || 0}%`, backgroundColor: RED }} /></div>
  </div>
);
const Chip = ({ r }) => (
  <span className={`font-display w-9 h-9 rounded-lg inline-flex items-center justify-center text-[17px] ${r === "W" ? "bg-emerald-500/20 text-emerald-300" : r === "L" ? "bg-brand/25 text-brand-text" : "bg-ink-800 text-zinc-300"}`}>{r}</span>
);
const Empty = ({ children }) => <p className="text-sm text-zinc-400 text-center py-3 [#print-sheet_&]:text-slate-500">{children}</p>;
const Label = ({ children }) => <div className="text-[13px] font-semibold text-zinc-400 mt-3 mb-0.5 [#print-sheet_&]:text-slate-500">{children}</div>;

// One metric game by game: a bar per game (oldest → newest) with the latest
// value and whether the last 3 games are up or down on the ones before.
const TrendRow = ({ label, rows, field, unit = "", minDelta = 3, downIsGood = false }) => {
  const vals = rows.map((r) => r[field]);
  const have = vals.filter((v) => v != null);
  if (have.length < 2) return null;
  const max = Math.max(1, ...have);
  const tr = trendDirection(vals, minDelta);
  const good = tr && tr.dir !== "flat" ? (tr.dir === "up") !== downIsGood : null;
  return (
    <div className="py-2 border-b border-line last:border-0">
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-zinc-200">{label}</span>
        <span className="text-[15px] font-bold tabular-nums text-white">{have[have.length - 1]}{unit}
          {tr && tr.dir !== "flat" && <span className={`ml-1.5 text-[11px] font-bold ${good ? "text-emerald-400" : "text-red-400"}`}>{tr.dir === "up" ? "▲" : "▼"} {Math.abs(tr.delta)}{unit}</span>}
          {tr && tr.dir === "flat" && <span className="ml-1.5 text-[11px] font-bold text-zinc-400">steady</span>}
        </span>
      </div>
      <div className="flex items-end gap-1 h-9 mt-1" aria-hidden="true">
        {rows.map((r, i) => (
          <div key={r.id} title={`${r.opponent}: ${r[field] ?? "–"}${unit}`} className="flex-1 rounded-t" style={{ height: r[field] == null ? 2 : `${Math.max(6, (r[field] / max) * 100)}%`, backgroundColor: r[field] == null ? "#26262b" : i === rows.length - 1 ? RED : "#52525b" }} />
        ))}
      </div>
    </div>
  );
};
const TrendCard = ({ title, hint, rows, children }) => rows.length < 2 ? null : (
  <Card title={title} hint={hint}>
    {children}
    <div className="flex gap-1 mt-1.5">{rows.map((r) => <span key={r.id} className="flex-1 text-[10px] font-semibold text-zinc-400 text-center truncate">{String(r.opponent).slice(0, 3).toUpperCase()}</span>)}</div>
  </Card>
);

// Shot zones + distance + where shots came from (shared by season / game / player).
export function ShotInsights({ shots, events }) {
  const z = shotZones(shots);
  const src = events ? shotSources(events) : null;
  return (
    <Card title="Where the shots come from" hint={z.mapped ? `From ${z.mapped} shots with a spot · average distance ${z.avgYds} yds` : "Tap the spot on shots to fill this in."}>
      {z.mapped > 0 && (
        <>
          {Object.entries(z.zones).map(([k, v]) => <Row key={k} label={ZONE_LABEL[k]} value={`${v.goals}/${v.shots}`} sub={v.shots ? `${v.conversion}% scored` : "no shots"} />)}
          <Row label="Central" value={`${z.side.central.goals}/${z.side.central.shots}`} sub={z.side.central.shots ? `${z.side.central.conversion}% scored` : ""} />
          <Row label="Wide" value={`${z.side.wide.goals}/${z.side.wide.shots}`} sub={z.side.wide.shots ? `${z.side.wide.conversion}% scored` : ""} />
        </>
      )}
      {src && (src.afterPass.shots + src.afterWin.shots + src.other.shots) > 0 && (
        <div className="mt-2">
          <Label>How shots started</Label>
          <Row label="Right after a pass" value={`${src.afterPass.goals}/${src.afterPass.shots}`} sub="goals / shots" />
          <Row label="Right after winning the ball" value={`${src.afterWin.goals}/${src.afterWin.shots}`} />
          <Row label="Other (set pieces, rebounds…)" value={`${src.other.goals}/${src.other.shots}`} />
        </div>
      )}
    </Card>
  );
}

// How goals are scored and conceded, and where opponents shoot from.
export function GoalTypeInsights({ events }) {
  const h = goalHow(events);
  const against = shotZones(oppShotMarks(events));
  const keys = ["open", "corner", "fk", "pen", "own"];
  const tagged = (b) => b.total - b.unknown;
  if (!h.for.total && !h.against.total && !against.mapped) return null;
  return (
    <>
      {(tagged(h.for) > 0 || tagged(h.against) > 0) && (
        <Card title="How goals happen" hint="Goals for – against by type">
          {keys.filter((k) => h.for[k] || h.against[k]).map((k) => <Row key={k} label={HOW_LABEL[k]} value={`${h.for[k]}–${h.against[k]}`} sub={k === "own" ? "own goals in our favour – against us" : ""} />)}
          {(h.for.unknown > 0 || h.against.unknown > 0) && <Row label="Not tagged (older games)" value={`${h.for.unknown}–${h.against.unknown}`} />}
        </Card>
      )}
      {against.mapped > 0 && (
        <Card title="Where they shoot from" hint={`From ${against.mapped} opponent shots with a spot · average distance ${against.avgYds} yds`}>
          {Object.entries(against.zones).map(([k, v]) => <Row key={k} label={ZONE_LABEL[k]} value={`${v.goals}/${v.shots}`} sub={v.shots ? `${v.conversion}% scored` : "no shots"} />)}
          <Row label="Central" value={`${against.side.central.goals}/${against.side.central.shots}`} />
          <Row label="Wide" value={`${against.side.wide.goals}/${against.side.wide.shots}`} />
        </Card>
      )}
    </>
  );
}

// Possession / passing block (game or season).
function PassingInsights({ events, games, playerById }) {
  const pc = passCompletion(events);
  const ch = chains(events);
  const net = passNetwork(events, 6);
  const td = turnoverDamage(events);
  const rv = regainValue(events);
  const halves = games ? (() => {
    const acc = { 1: [], 2: [] };
    for (const g of games) { const h = possessionByHalf(g); if (h[1] != null) acc[1].push(h[1]); if (h[2] != null) acc[2].push(h[2]); }
    const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    return { 1: avg(acc[1]), 2: avg(acc[2]) };
  })() : null;
  const costly = Object.entries(td.perPlayer).filter(([, v]) => v.toShot > 0).sort((a, b) => b[1].toShot - a[1].toShot).slice(0, 5);
  const regainers = Object.entries(rv.perPlayer).filter(([, v]) => v.toShot > 0).sort((a, b) => b[1].toShot - a[1].toShot).slice(0, 5);
  return (
    <>
      <Card title="Passing" hint="Ball retention = passes vs. passes + balls lost. Every lost ball counts, so it is not true pass completion.">
        <Meter label="Ball retention" value={pc.all} right={`(${pc.passes} passes · ${pc.lost} lost)`} />
        <Meter label="1st half" value={pc.half1} />
        <Meter label="2nd half" value={pc.half2} />
        {halves && (halves[1] != null || halves[2] != null) && (
          <>
            <Label>Possession by half</Label>
            <Meter label="1st half" value={halves[1]} />
            <Meter label="2nd half" value={halves[2]} />
          </>
        )}
      </Card>
      <Card title="Possession chains" hint="Passes in a row from winning the ball until a shot or losing it">
        {ch.count ? (
          <>
            <Row label="Chains" value={ch.count} />
            <Row label="Average passes per chain" value={ch.avgPasses} />
            <Row label="Longest" value={`${ch.longest} passes`} />
            <Row label="Ended in a shot" value={`${ch.endedInShot}%`} />
            <div className="grid grid-cols-4 gap-1.5 mt-2 text-center">
              {ch.buckets.map((b) => (
                <div key={b.label} className="rounded-xl bg-ink-800 border border-line py-2 [#print-sheet_&]:bg-slate-50 [#print-sheet_&]:border-slate-200">
                  <div className="font-display text-[24px] tabular-nums text-white [#print-sheet_&]:text-slate-900">{b.count}</div>
                  <div className="text-[11px] font-semibold text-zinc-300 mt-0.5 [#print-sheet_&]:text-slate-600">{b.label} passes</div>
                  <div className="text-[11px] text-zinc-400 [#print-sheet_&]:text-slate-500">{b.shotPct == null ? "–" : `${b.shotPct}% → shot`}</div>
                </div>
              ))}
            </div>
          </>
        ) : <Empty>Tap who has the ball to build chains.</Empty>}
      </Card>
      <Card title="Best passing combinations" hint="Who passes to whom most">
        {net.length ? net.map((c) => <Row key={`${c.from}${c.to}`} label={`${short(playerById[c.from]?.name) || "?"} → ${short(playerById[c.to]?.name) || "?"}`} value={c.n} />) : <Empty>No passes yet.</Empty>}
      </Card>
      <Card title="Turnovers & regains" hint="Within a minute, before the ball changed hands again">
        <Row label="Lost balls that led to an opponent shot" value={`${td.total.toShot}/${td.total.lost}`} sub={td.total.toGoal ? `${td.total.toGoal} led to a goal` : ""} />
        <Row label="Won balls that led to our shot" value={`${rv.total.toShot}/${rv.total.won}`} sub={rv.total.toGoal ? `${rv.total.toGoal} led to a goal` : ""} />
        {costly.length > 0 && <Label>Turnovers that cost a shot</Label>}
        {costly.map(([u, v]) => <Row key={u} label={short(playerById[u]?.name) || "?"} value={`${v.toShot}`} sub={`of ${v.lost} lost${v.toGoal ? ` · ${v.toGoal} goal` : ""}`} />)}
        {regainers.length > 0 && <Label>Regains that created a shot</Label>}
        {regainers.map(([u, v]) => <Row key={u} label={short(playerById[u]?.name) || "?"} value={`${v.toShot}`} sub={`of ${v.won} won${v.toGoal ? ` · ${v.toGoal} goal` : ""}`} />)}
      </Card>
    </>
  );
}

// ── Per game ───────────────────────────────────────────────────────────────
// Pass direction from the starting formation (subs take the spot of the
// player they replace). Only for games that have positions set.
const LINE_NAME = { GK: "keeper", DEF: "defense", MID: "midfield", FWD: "attack" };
export function PassDirectionInsights({ game, events, playerById }) {
  const t = passTactics(game, events);
  if (!t || !t.total) return null;
  const backs = Object.entries(t.backByLine).sort((a, b) => b[1] - a[1]);
  const top = Object.entries(t.perPlayer).filter(([, v]) => v.forward > 0).sort((a, b) => b[1].forward - a[1].forward).slice(0, 3);
  return (
    <Card title="Pass direction (estimated)" hint={`Estimated from each player's spot in the ${game.formation || "starting"} formation, not where the ball went · ${t.total} passes`}>
      <Meter label="Estimated forward" value={t.forwardPct} right={` (${t.forward})`} />
      <Meter label="Estimated lateral" value={t.sidewaysPct} right={` (${t.sideways})`} />
      <Meter label="Estimated backward" value={t.backPct} right={` (${t.back})`} />
      <Row label="2+ estimated forward passes in a row" value={t.forwardRuns2} sub={`Longest: ${t.longestForwardRun} in a row`} />
      <Row label="Positional line-skipping passes" value={t.lineSkipping ?? t.lineBreaking} sub="Receiver listed two lines further up the formation (e.g. defense to attack)" />
      {backs.map(([k, n]) => { const [a, b] = k.split("→"); return <Row key={k} label={`Est. backward: ${LINE_NAME[a]} → ${LINE_NAME[b]}`} value={n} />; })}
      {top.length > 0 && <Row label="Most estimated forward passes" value="" sub={top.map(([u, v]) => `${short(playerById[u]?.name) || "?"} ${v.forward}`).join(" · ")} />}
    </Card>
  );
}

export function GameInsights({ game, events, playerById }) {
  const shots = events.filter((e) => ["goal", "shot_on", "shot_off"].includes(e.type) && e.how !== "own");
  const st = scoreStates([game], { [game.id]: events });
  return (
    <div className="space-y-4">
      <h4 className="font-display text-[22px] text-white px-1 pt-2 [#print-sheet_&]:text-slate-900">Insights</h4>
      <ShotInsights shots={shots} events={events} />
      <GoalTypeInsights events={events} />
      <PassingInsights events={events} games={[game]} playerById={playerById} />
      <PassDirectionInsights game={game} events={events} playerById={playerById} />
      <Card title="Game state" hint="Minutes spent and shots taken while winning / drawing / losing">
        {Object.values(st).some((v) => v.min > 0)
          ? Object.entries(st).filter(([, v]) => v.min > 0).map(([k, v]) => <Row key={k} label={k[0].toUpperCase() + k.slice(1)} value={`${v.min} min`} sub={`shots ${v.shots} · against ${v.oppShots}`} />)
          : <Empty>Shows once the clock has run.</Empty>}
      </Card>
    </div>
  );
}

// ── Season ─────────────────────────────────────────────────────────────────
export function SeasonAnalytics({ view, games: allGames, eventsByGame, playerById, groups }) {
  // Season views use finished games only (live / abandoned games are left
  // out everywhere, like the record and the export).
  const games = useMemo(() => allGames.filter((g) => g.status === "final"), [allGames]);
  const allEvents = useMemo(() => games.flatMap((g) => eventsByGame[g.id] || []), [games, eventsByGame]);
  const ids = useMemo(() => Object.keys(playerById), [playerById]);
  const keeperIds = groups?.GK?.map((p) => p.id) || [];
  if (!games.length) return <Empty>{allGames.length ? "No finished games yet." : "No games yet."}</Empty>;

  if (view === "team") {
    const t = teamSeason(games, eventsByGame, keeperIds);
    const tot = seasonTotals(games, eventsByGame);
    const v = (x, unit = "") => (x == null ? "–" : `${x}${unit}`);
    const totalRows = [
      ["Goals", tot.goals, tot.oppGoals],
      ["Shots", tot.shots, tot.oppShots],
      ["Shots on target", tot.shotsOn, tot.oppShotsOn],
      ["On target %", v(tot.onTargetPct, "%"), v(tot.oppOnTargetPct, "%")],
      ["Shots per game", v(tot.shotsPerGame), v(tot.oppShotsPerGame)],
      ["Possession (time, all games)", v(tot.possession, "%"), v(tot.possession == null ? null : 100 - tot.possession, "%")],
      ["Corners", tot.corners, tot.oppCorners],
    ];
    const fg = firstGoalImpact(games, eventsByGame);
    const trends = gameTrends(games, eventsByGame).slice(-10);
    const gp = goalsByPeriod(games, eventsByGame);
    const maxG = Math.max(1, ...gp.periods.map((r) => Math.max(r.for, r.against)));
    return (
      <div className="space-y-4">
        <Card title="Form" hint="Last 5 finished games">
          <div className="flex gap-1.5">{t.form.length ? t.form.map((f) => <Chip key={f.id} r={f.r} />) : <span className="text-sm text-zinc-400">No finished games</span>}</div>
          <div className="grid grid-cols-3 gap-2 mt-3 text-center">
            <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[30px] tabular-nums text-white">{t.gfPerGame ?? "–"}</div><div className="text-[12px] text-zinc-400 mt-0.5">Goals for / game</div></div>
            <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[30px] tabular-nums text-white">{t.gaPerGame ?? "–"}</div><div className="text-[12px] text-zinc-400 mt-0.5">Against / game</div></div>
            <div className="rounded-xl bg-ink-800 border border-line py-2.5"><div className="font-display text-[30px] tabular-nums text-white">{t.cleanSheets}</div><div className="text-[12px] text-zinc-400 mt-0.5">Clean sheets</div></div>
          </div>
        </Card>
        {tot.games > 0 && (
          <Card title="Season totals" hint={`${tot.games} finished game${tot.games === 1 ? "" : "s"} · record ${rec(t.all)}`}>
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1.5 text-sm items-center">
              <span />
              <span className="text-[12px] font-semibold text-brand-text text-right">Brophy</span>
              <span className="text-[12px] font-semibold text-zinc-400 text-right">Opp</span>
              {totalRows.map(([label, a, b]) => (
                <Fragment key={label}>
                  <span className="text-zinc-300">{label}</span>
                  <span className="font-bold tabular-nums text-right text-white">{a}</span>
                  <span className="font-bold tabular-nums text-right text-zinc-400">{b}</span>
                </Fragment>
              ))}
            </div>
            <div className="mt-3 pt-2 border-t border-line">
              <Row label="Goals per shot" value={v(tot.conversionPct, "%")} sub="How many of our shots go in" />
              <Row label="Passes" value={tot.passes} sub={`${v(tot.passesPerGame)} per game · ${v(tot.passPct, "%")} ball retention (passes vs balls lost)`} />
              <Row label="Assists" value={tot.assists} />
              <Row label="Won the ball / lost it" value={`${tot.won} / ${tot.turnovers}`} />
              <Row label="Saves" value={tot.saves} sub={tot.savePct != null ? `${tot.savePct}% of their shots on target saved` : ""} />
              <Row label="Fouls · cards" value={`${tot.fouls} · ${tot.yellow}Y ${tot.red}R`} sub={`Opponents: ${tot.oppFouls || 0} fouls · ${tot.oppYellow || 0}Y ${tot.oppRed || 0}R`} />
            </div>
          </Card>
        )}
        <TrendCard title="Trends" hint="Game by game, oldest to newest · arrow = last 3 games vs the ones before" rows={trends}>
          <TrendRow label="Shots" rows={trends} field="shots" minDelta={1.5} />
          <TrendRow label="Shots on target" rows={trends} field="onTargetPct" unit="%" minDelta={5} />
          <TrendRow label="Possession" rows={trends} field="possession" unit="%" />
          <TrendRow label="Ball retention" rows={trends} field="passPct" unit="%" />
          <TrendRow label="Estimated forward passes" rows={trends} field="forwardPct" unit="%" />
          <TrendRow label="Shots against" rows={trends} field="oppShots" minDelta={1.5} downIsGood />
        </TrendCard>
        <Card title="Home vs away">
          <Row label="Home" value={rec(t.home)} sub={`${t.home.gf}–${t.home.ga} goals`} />
          <Row label="Away" value={rec(t.away)} sub={`${t.away.gf}–${t.away.ga} goals`} />
        </Card>
        <Card title="Scoring first" hint="Result depending on who scores first">
          <Row label="When we score first" value={rec(fg.scoredFirst)} />
          <Row label="When they score first" value={rec(fg.concededFirst)} />
          {fg.goalless > 0 && <Row label="0–0 games" value={fg.goalless} />}
        </Card>
        <Card title="When goals happen" hint="Goals for (red) and against (grey) in 10-minute spells of each 40-minute half · stoppage time counts in the last spell of its half">
          {gp.periods.map((r) => (
            <div key={r.label} className="flex items-center gap-2 py-1">
              <span className="w-16 text-[12px] font-semibold text-zinc-400 tabular-nums">{r.label}</span>
              <div className="flex-1 flex flex-col gap-0.5">
                <div className="h-2 rounded-full" style={{ width: `${(r.for / maxG) * 100}%`, backgroundColor: RED, minWidth: r.for ? 6 : 0 }} />
                <div className="h-2 rounded-full bg-zinc-300" style={{ width: `${(r.against / maxG) * 100}%`, minWidth: r.against ? 6 : 0 }} />
              </div>
              <span className="w-10 text-right text-[13px] font-bold tabular-nums text-white">{r.for}–{r.against}</span>
            </div>
          ))}
          <Row label="1st half" value={`${gp.halves[1].for}–${gp.halves[1].against}`} />
          <Row label="2nd half" value={`${gp.halves[2].for}–${gp.halves[2].against}`} />
        </Card>
        <Card title="Keepers" hint="Clean sheet = a shutout with 30+ minutes on the field">
          {Object.keys(t.keepers).length ? Object.entries(t.keepers).map(([u, k]) => (
            <Row key={u} label={playerById[u]?.name || "Keeper"} value={`${k.cleanSheets} CS`} sub={`${k.games} games · ${k.saves} saves · ${k.conceded} conceded${k.savePct != null ? ` · ${k.savePct}% saves` : ""}`} />
          )) : <Empty>Set your keepers in Roster → positions.</Empty>}
        </Card>
        <Card title="Discipline" hint={t.foulsPerGame != null ? `${t.foulsPerGame} fouls per game` : ""}>
          {t.discipline.length ? t.discipline.slice(0, 6).map((d) => <Row key={d.uid} label={playerById[d.uid]?.name || "Player"} value={`${d.yellow}Y ${d.red}R`} sub={`${d.foul} fouls`} />) : <Empty>No fouls or cards recorded.</Empty>}
        </Card>
        <Card title="Opponents">
          {t.opponents.length ? t.opponents.map((o) => <Row key={o.name} label={o.name} value={rec(o)} sub={`${o.games} game${o.games === 1 ? "" : "s"} · ${o.gf}–${o.ga} goals`} />) : <Empty>No finished games.</Empty>}
        </Card>
      </div>
    );
  }

  if (view === "attack") {
    const shots = allEvents.filter((e) => ["goal", "shot_on", "shot_off"].includes(e.type) && e.how !== "own");
    const st = scoreStates(games, eventsByGame);
    return (
      <div className="space-y-4">
        <ShotInsights shots={shots} events={allEvents} />
        <GoalTypeInsights events={allEvents} />
        <Card title="Game state" hint="Minutes and shots while winning / drawing / losing">
          {Object.entries(st).map(([k, v]) => <Row key={k} label={k[0].toUpperCase() + k.slice(1)} value={`${v.min} min`} sub={`shots ${v.shots} · against ${v.oppShots}`} />)}
        </Card>
      </div>
    );
  }

  if (view === "passing") return <div className="space-y-4"><PassingInsights events={allEvents} games={games} playerById={playerById} /></div>;

  // view === "lineups"
  const sr = startRecords(games, eventsByGame, ids);
  const pp = pairPlusMinus(games, eventsByGame, ids, 30);
  const si = subImpact(games, eventsByGame);
  const ml = minutesLoad(games, eventsByGame, ids);
  const idsIn = (k) => (groups?.[k] || []).map((p) => p.id);
  const xi = groups ? bestXI(sr, { GK: idsIn("GK"), DEF: idsIn("DEF"), MID: idsIn("MID"), FWD: idsIn("FWD") }) : null;
  const starters = ids.filter((u) => sr[u]?.starts.games > 0).sort((a, b) => (sr[b].starts.ppg - sr[a].starts.ppg) || (sr[b].starts.games - sr[a].starts.games));
  const heavy = ids.filter((u) => ml[u]?.heavy);
  return (
    <div className="space-y-4">
      {xi && (
        <Card title="Best XI by results" hint="1-4-3-3 from roster positions · most points per start (min. 2 starts)">
          {[["Goalkeeper", xi.GK], ["Defenders", xi.DEF], ["Midfielders", xi.MID], ["Forwards", xi.FWD]].map(([label, list]) => (
            <Row key={label} label={label} value={list.length ? list.map((u) => short(playerById[u]?.name)).join(", ") : "–"} />
          ))}
        </Card>
      )}
      <Card title="Team results when a player starts" hint="Points per game when they start vs. when they don't (W=3, D=1)">
        {starters.length ? starters.slice(0, 12).map((u) => (
          <Row key={u} label={playerById[u]?.name} value={`${sr[u].starts.ppg} ppg`} sub={`starts ${rec(sr[u].starts)}${sr[u].without.games ? ` · without ${rec(sr[u].without)} (${sr[u].without.ppg} ppg)` : ""}`} />
        )) : <Empty>No finished games yet.</Empty>}
      </Card>
      <Card title="Best pairs on the field" hint="Goal difference while both played (30+ min together)">
        {pp.best.length ? pp.best.map((p) => <Row key={`${p.a}${p.b}`} label={`${short(playerById[p.a]?.name)} + ${short(playerById[p.b]?.name)}`} value={sign(p.diff)} sub={`${p.minutes} min · ${p.gf}–${p.ga}`} />) : <Empty>Not enough minutes together yet.</Empty>}
        {pp.worst.length > 0 && pp.worst[0].diff < 0 && (
          <>
            <Label>Toughest pairs</Label>
            {pp.worst.filter((p) => p.diff < 0).map((p) => <Row key={`w${p.a}${p.b}`} label={`${short(playerById[p.a]?.name)} + ${short(playerById[p.b]?.name)}`} value={sign(p.diff)} sub={`${p.minutes} min · ${p.gf}–${p.ga}`} />)}
          </>
        )}
      </Card>
      <Card title="Impact off the bench" hint="Goals for–against after coming on">
        {Object.keys(si).length ? Object.entries(si).sort((a, b) => (b[1].gf - b[1].ga) - (a[1].gf - a[1].ga)).map(([u, v]) => (
          <Row key={u} label={playerById[u]?.name || "Player"} value={sign(v.gf - v.ga)} sub={`${v.apps} sub app${v.apps === 1 ? "" : "s"} · ${v.minutes} min · ${v.gf}–${v.ga}`} />
        )) : <Empty>No subs recorded yet.</Empty>}
      </Card>
      <Card title="Minutes load" hint="Season minutes · last 3 games (⚠ = full games in each of the last 3)">
        {ids.some((u) => ml[u]?.season > 0) ? ids.filter((u) => ml[u]?.season > 0).sort((a, b) => ml[b].season - ml[a].season).map((u) => (
          <Row key={u} label={`${heavy.includes(u) ? "⚠ " : ""}${playerById[u]?.name || "Player"}`} value={`${ml[u].season} min`} sub={`last 3: ${ml[u].last3.map((x) => x.m).join(" · ")}`} />
        )) : <Empty>No minutes recorded yet.</Empty>}
      </Card>
    </div>
  );
}

// ── Extra player numbers (My Stats) ────────────────────────────────────────
export function PlayerInsights({ uid, games: allGames, eventsByGame }) {
  const games = allGames.filter((g) => g.status === "final"); // finished games only
  const allEvents = games.flatMap((g) => eventsByGame[g.id] || []);
  const myShots = allEvents.filter((e) => e.uid === uid && ["goal", "shot_on", "shot_off"].includes(e.type) && e.how !== "own");
  const td = turnoverDamage(allEvents).perPlayer[uid];
  const rv = regainValue(allEvents).perPlayer[uid];
  const sr = startRecords(games, eventsByGame, [uid])[uid] || { starts: { games: 0 }, without: { games: 0 } };
  const si = subImpact(games, eventsByGame)[uid];
  const ml = minutesLoad(games, eventsByGame, [uid])[uid];
  const trends = playerTrends(uid, games, eventsByGame).slice(-10).map((r) => ({ ...r, ga: r.goals + r.assists }));
  return (
    <div className="space-y-4">
      <TrendCard title="Game by game" hint="Oldest to newest · arrow = last 3 games vs the ones before" rows={trends}>
        <TrendRow label="Minutes" rows={trends} field="minutes" unit="′" minDelta={8} />
        <TrendRow label="Goals + assists" rows={trends} field="ga" minDelta={0.4} />
        <TrendRow label="Shots" rows={trends} field="shots" minDelta={0.7} />
        <TrendRow label="Passes" rows={trends} field="passes" minDelta={3} />
      </TrendCard>
      {myShots.length > 0 && <ShotInsights shots={myShots} />}
      <Card title="Winning & losing the ball" hint="What happened within a minute after">
        <Row label="Won balls that led to our shot" value={rv ? `${rv.toShot}/${rv.won}` : "0/0"} sub={rv?.toGoal ? `${rv.toGoal} led to a goal` : ""} />
        <Row label="Lost balls that led to their shot" value={td ? `${td.toShot}/${td.lost}` : "0/0"} sub={td?.toGoal ? `${td.toGoal} led to a goal` : ""} />
      </Card>
      <Card title="Team results">
        <Row label="When you start" value={sr.starts.games ? `${rec(sr.starts)}` : "–"} sub={sr.starts.games ? `${sr.starts.ppg} points per game` : ""} />
        <Row label="When you don't start" value={sr.without.games ? `${rec(sr.without)}` : "–"} sub={sr.without.games ? `${sr.without.ppg} points per game` : ""} />
        {si && <Row label="Off the bench" value={sign(si.gf - si.ga)} sub={`${si.apps} sub app${si.apps === 1 ? "" : "s"} · ${si.gf}–${si.ga} after coming on`} />}
        {ml && <Row label="Last 3 games" value={ml.last3.map((x) => `${x.m}′`).join(" · ") || "–"} sub={ml.heavy ? "Full games in each of the last 3" : ""} />}
      </Card>
    </div>
  );
}
