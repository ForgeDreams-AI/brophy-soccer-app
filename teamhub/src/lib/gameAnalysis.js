// ─── Game analysis: one-tap tactical breakdown (docs/GAME_ANALYSIS_SPEC.md) ──
// Rules-based ONLY: every number comes from gameStats.js / gameAnalytics.js,
// built from the game + event docs the tracker already records. No new taps,
// no LLM, no backend. A section is left out when there is no data for it —
// nothing is ever guessed. Team-first: players are only ever named for
// something they did well; what to improve is framed for the team.
import { score, playerLines, teamTotals } from "./gameStats.js";
import { shotZones, shotSources, passCompletion, passNetwork, turnoverDamage, regainValue, possessionByHalf, subImpact, chains } from "./gameAnalytics.js";

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const join = (parts) => parts.filter(Boolean).join(", ");

// game: games/{id} doc; events: its gameEvents; nameOf(uid) → display name.
// Returns { sections: [{ title, lines: [string] }], text }.
export function buildGameAnalysis(game, events = [], nameOf = () => "", now = Date.now()) {
  const name = (uid) => nameOf(uid) || null;
  const sections = [];
  const add = (title, lines) => { const l = lines.filter(Boolean); if (l.length) sections.push({ title, lines: l }); };
  const ev = events.filter((e) => e.gameId === undefined || e.gameId === game.id);
  const sc = score(ev);
  const t = teamTotals(game, ev, now);
  const lines = playerLines(game, ev, now);
  const opp = game.opponent || "the opponent";

  // 1. Result
  const res = sc.us > sc.them ? "Win" : sc.us < sc.them ? "Loss" : "Draw";
  add("Result", [`${game.homeAway === "away" ? `${opp} ${sc.them}–${sc.us} Brophy` : `Brophy ${sc.us}–${sc.them} ${opp}`} · ${res}${game.date ? ` (${game.date})` : ""}.`]);

  // 2. Standouts — the top 2–3 positive lines (goals, assists, key passes, saves).
  const standouts = Object.entries(lines)
    .map(([uid, l]) => ({ uid, l, val: (l.goal || 0) * 3 + (l.assist || 0) * 2 + (l.key_pass || 0) + (l.save || 0) }))
    .filter((p) => p.val > 0 && name(p.uid))
    .sort((a, b) => b.val - a.val)
    .slice(0, 3)
    .map(({ uid, l }) => `${name(uid)}: ${join([
      l.goal && plural(l.goal, "goal"), l.assist && plural(l.assist, "assist"),
      l.key_pass && plural(l.key_pass, "key pass", "key passes"), l.save && plural(l.save, "save"),
    ])}.`);
  add("Standouts", standouts);

  // 3. Attack — shots, on-target %, zones, where chances came from.
  const shots = ev.filter((e) => ["goal", "shot_on", "shot_off"].includes(e.type));
  const attack = [];
  if (t.shots) {
    const onPct = pct(t.shotsOn, t.shots);
    attack.push(`${plural(t.shots, "shot")}, ${t.shotsOn} on target (${onPct}%)${t.goals ? `, ${plural(t.goals, "goal")} — ${pct(t.goals, t.shots)}% of shots scored` : ""}. ${opp} had ${plural(t.oppShots, "shot")}.`);
    const z = shotZones(shots);
    if (z.mapped >= 2) {
      const order = [["six", "the 6-yard box"], ["box", "inside the box"], ["outside", "outside the box"]];
      const parts = order.filter(([k]) => z.zones[k].shots).map(([k, label]) => `${z.zones[k].shots} from ${label}${z.zones[k].goals ? ` (${z.zones[k].goals} scored)` : ""}`);
      attack.push(`Shot spots: ${parts.join(", ")}${z.avgYds != null ? `; average ${z.avgYds} yards out` : ""}.`);
    }
    const src = shotSources(ev);
    if (src.afterPass.shots || src.afterWin.shots) {
      attack.push(`Where chances came from: ${join([
        src.afterPass.shots && `${src.afterPass.shots} right after a pass`,
        src.afterWin.shots && `${src.afterWin.shots} right after winning the ball`,
        src.other.shots && `${src.other.shots} from set pieces or other play`,
      ])}.`);
    }
  }
  if (t.corners || t.oppCorners) attack.push(`Corners: ${t.corners} for, ${t.oppCorners} against.`);
  add("Attack", attack);

  // 4. Passing — completion, key passers, network shape.
  const pc = passCompletion(ev);
  const passing = [];
  if (pc.passes) {
    passing.push(`${plural(pc.passes, "completed pass", "completed passes")}${pc.all != null ? ` — ${pc.all}% completion` : ""}${pc.half1 != null && pc.half2 != null ? ` (1st half ${pc.half1}%, 2nd half ${pc.half2}%)` : ""}.`);
    const passers = {};
    for (const e of ev) if (e.type === "pass" && e.uid) passers[e.uid] = (passers[e.uid] || 0) + 1;
    const top = Object.entries(passers).sort((a, b) => b[1] - a[1]).filter(([u]) => name(u)).slice(0, 2);
    if (top.length) passing.push(`Most involved: ${top.map(([u, n]) => `${name(u)} (${n})`).join(", ")}.`);
    const net = passNetwork(ev, 3).filter((x) => x.n >= 2 && name(x.from) && name(x.to));
    if (net.length) passing.push(`Strongest link${net.length > 1 ? "s" : ""}: ${net.map((x) => `${name(x.from)} → ${name(x.to)} (${x.n})`).join(", ")}.`);
    const ch = chains(ev);
    if (ch.count >= 3 && ch.avgPasses != null) passing.push(`Average move: ${ch.avgPasses} passes; longest ${ch.longest}; ${ch.endedInShot ?? 0}% of moves ended in a shot.`);
  }
  add("Passing", passing);

  // 5. Turnovers — where we lost it, what it cost, regains.
  const td = turnoverDamage(ev);
  const rv = regainValue(ev);
  const turnovers = [];
  if (td.total.lost) turnovers.push(`Lost the ball ${plural(td.total.lost, "time")}; ${td.total.toShot ? `${td.total.toShot} led straight to a ${opp} shot${td.total.toGoal ? ` and ${plural(td.total.toGoal, "goal")}` : ""}` : "none led straight to a shot against"}.`);
  if (rv.total.won) turnovers.push(`Won it back ${plural(rv.total.won, "time")}; ${rv.total.toShot ? `${rv.total.toShot} turned into our shot within a minute${rv.total.toGoal ? ` (${plural(rv.total.toGoal, "goal")})` : ""}` : "none turned into a shot within a minute"}.`);
  const bestWinner = Object.entries(rv.perPlayer).filter(([u]) => name(u)).sort((a, b) => b[1].won - a[1].won)[0];
  if (bestWinner && bestWinner[1].won >= 2) turnovers.push(`Most ball wins: ${name(bestWinner[0])} (${bestWinner[1].won}).`);
  add("Turnovers", turnovers);

  // 6. Possession — overall and by half.
  const ph = possessionByHalf(game, now);
  const possession = [];
  const halves = join([ph["1"] != null && `1st half ${ph["1"]}%`, ph["2"] != null && `2nd half ${ph["2"]}%`]);
  if (t.possession != null) possession.push(`${t.possession}% possession overall${halves ? ` — ${halves}` : ""}.`);
  else if (halves) possession.push(`Possession: ${halves}.`);
  add("Possession", possession);

  // 7. Subs — what changed when subs came on (team-first; only positives named).
  const subs = ev.filter((e) => e.type === "sub" && e.inUid).sort((a, b) => (a.ms || 0) - (b.ms || 0));
  const subLines = [];
  if (subs.length) {
    const firstMs = subs[0].ms || 0;
    const before = score(ev.filter((e) => (e.ms || 0) < firstMs));
    const after = score(ev.filter((e) => (e.ms || 0) >= firstMs));
    subLines.push(`${plural(subs.length, "sub")} made, the first at ${Math.floor(firstMs / 60000) + 1}′. Before it: ${before.us}–${before.them}; after: ${after.us}–${after.them}.`);
    const si = subImpact([game], { [game.id]: ev }, now);
    const good = Object.entries(si).filter(([u, v]) => v.gf > 0 && name(u)).map(([u, v]) => `${name(u)} (${plural(v.gf, "goal")} for in ${v.minutes} min)`);
    if (good.length) subLines.push(`Bench impact: ${good.join(", ")}.`);
  }
  add("Subs", subLines);

  // 8. Work on — 2–3 concrete points, only from the numbers above.
  const work = [];
  if (t.shots >= 4 && pct(t.shotsOn, t.shots) < 40) work.push(`Shot quality: ${pct(t.shotsOn, t.shots)}% of shots were on target — work on getting shots on frame and on creating closer chances.`);
  const z = shotZones(shots);
  if (z.mapped >= 4 && z.zones.outside.shots / z.mapped > 0.5) work.push(`Getting into the box: ${z.zones.outside.shots} of ${z.mapped} shots came from outside it — work on combinations that break into the box.`);
  if (pc.passes + pc.lost >= 10 && pc.all != null && pc.all < 70) work.push(`Keeping the ball: ${pc.all}% pass completion — work on support angles and first touch under pressure.`);
  if (td.total.toShot >= 2) work.push(`Ball security: ${td.total.toShot} lost balls led straight to ${opp} shots — work on rest defense and safer options when pressed.`);
  if (ph["1"] != null && ph["2"] != null && ph["1"] - ph["2"] >= 10) work.push(`Second-half control: possession dropped from ${ph["1"]}% to ${ph["2"]}% — work on keeping shape and the ball late in games.`);
  if (t.oppShots >= t.shots + 5) work.push(`Defending: ${opp} out-shot us ${t.oppShots}–${t.shots} — work on pressing triggers and winning second balls.`);
  if (t.oppCorners >= t.corners + 4) work.push(`Set pieces against: ${t.oppCorners} ${opp} corners — work on clearances and defending corners.`);
  add("Work on", work.slice(0, 3));

  const text = sections.map((s) => `${s.title}\n${s.lines.map((l) => `• ${l}`).join("\n")}`).join("\n\n");
  return { sections, text };
}
