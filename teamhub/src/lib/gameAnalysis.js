// ─── Game analysis: one-tap tactical breakdown (docs/GAME_ANALYSIS_SPEC.md) ──
// Rules-based ONLY: every number comes from gameStats.js / gameAnalytics.js,
// built from the game + event docs the tracker already records. No new taps,
// no LLM, no backend. A section is left out when there is no data for it —
// nothing is ever guessed. Team-first: players are only ever named for
// something they did well; what to improve is framed for the team.
import { score, playerLines, teamTotals, minuteOf, possessionTotals, gameResult, pensText, isOwnGoal, assistLinks } from "./gameStats.js";
import { passTactics } from "./formations.js";
import { shotZones, shotSources, passCompletion, passNetwork, turnoverDamage, regainValue, possessionByHalf, subImpact, chains, scoreStates, PERIODS, periodIndex, byClock } from "./gameAnalytics.js";
import { isAttempt, isOppAttempt } from "./intelligence/definitions.js";

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const join = (parts) => parts.filter(Boolean).join(", ");

// game: games/{id} doc; events: its gameEvents; nameOf(uid) → display name.
// context (optional): { keeperIds: [uid], others: [{ game, events }] } — the
// team's goalkeepers and its OTHER finished games, for the keeper line and
// the season comparison.
// Returns { sections: [{ title, lines: [string] }], text }.
export function buildGameAnalysis(game, events = [], nameOf = () => "", now = Date.now(), context = {}) {
  const name = (uid) => nameOf(uid) || null;
  const sections = [];
  const add = (title, lines) => { const l = lines.filter(Boolean); if (l.length) sections.push({ title, lines: l }); };
  const ev = events.filter((e) => e.gameId === undefined || e.gameId === game.id);
  const sc = score(ev);
  const t = teamTotals(game, ev, now);
  const lines = playerLines(game, ev, now);
  const opp = game.opponent || "the opponent";

  // 1. Result
  const rl = gameResult(sc, game);
  const res = rl === "D" ? "Draw" : `${rl === "W" ? "Win" : "Loss"}${sc.us === sc.them ? ` on penalties (${pensText(game)})` : ""}`;
  add("Result", [`${game.homeAway === "away" ? `${opp} ${sc.them}–${sc.us} Brophy` : `Brophy ${sc.us}–${sc.them} ${opp}`} · ${res}${game.date ? ` (${game.date})` : ""}.`]);
  const ordered = byClock(ev);
  const states = scoreStates([game], { [game.id]: ev }, now);

  // Key moments: goals (with the assist recorded with them) and cards, by minute.
  const moments = [];
  const assistOf = assistLinks(ev).byGoal;
  ordered.forEach((e) => {
    if (e.type === "goal") {
      const a = assistOf.get(e);
      moments.push(`${minuteOf(e.ms || 0)}′ ⚽ Goal${name(e.uid) ? ` — ${name(e.uid)}` : ""}${a && name(a.uid) ? ` (assist ${name(a.uid)})` : ""}`);
    } else if (e.type === "opp_goal") moments.push(`${minuteOf(e.ms || 0)}′ ${opp} goal${isOwnGoal(e) ? " (own goal)" : ""}`);
    else if (e.type === "red") moments.push(`${minuteOf(e.ms || 0)}′ 🟥 Red card`);
  });
  const ydCount = ev.filter((e) => e.type === "yellow").length;
  if (ydCount) moments.push(`🟨 ${plural(ydCount, "yellow card")}`);
  add("Key moments", moments);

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
  const shots = ev.filter((e) => ["goal", "shot_on", "shot_off"].includes(e.type) && !isOwnGoal(e));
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
    passing.push(`${plural(pc.passes, "completed pass", "completed passes")}${pc.all != null ? ` — ${pc.all}% ball retention (passes vs balls lost)` : ""}${pc.half1 != null && pc.half2 != null ? ` (1st half ${pc.half1}%, 2nd half ${pc.half2}%)` : ""}.`);
    const passers = {};
    for (const e of ev) if (e.type === "pass" && e.uid) passers[e.uid] = (passers[e.uid] || 0) + 1;
    const top = Object.entries(passers).sort((a, b) => b[1] - a[1]).filter(([u]) => name(u)).slice(0, 2);
    if (top.length) passing.push(`Most involved: ${top.map(([u, n]) => `${name(u)} (${n})`).join(", ")}.`);
    const net = passNetwork(ev, 3).filter((x) => x.n >= 2 && name(x.from) && name(x.to));
    if (net.length) passing.push(`Strongest link${net.length > 1 ? "s" : ""}: ${net.map((x) => `${name(x.from)} → ${name(x.to)} (${x.n})`).join(", ")}.`);
    const tac = passTactics(game, ev);
    if (tac && tac.total >= 5) {
      // Direction is estimated from formation spots, not from where the ball was.
      passing.push(`Estimated direction (from ${game.formation || "starting"} positions): ${tac.forwardPct}% estimated forward, ${tac.sidewaysPct}% estimated lateral, ${tac.backPct}% estimated backward; ${plural(tac.forwardRuns2, "move")} with 2+ estimated forward passes in a row${tac.lineBreaking ? `, ${plural(tac.lineBreaking, "positional line-skipping pass", "positional line-skipping passes")}` : ""}.`);
      const LN = { GK: "keeper", DEF: "defense", MID: "midfield", FWD: "attack" };
      const back = Object.entries(tac.backByLine).sort((a, b) => b[1] - a[1])[0];
      if (back && back[1] >= 2) { const [a, b] = back[0].split("→"); passing.push(`Most common estimated backward pass: ${LN[a]} → ${LN[b]} (${back[1]}).`); }
    }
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

  // Momentum: shots for / against in 10-minute spells of each half (same
  // segments as goalsByPeriod), and the score state.
  const momentum = [];
  const spells = PERIODS.map(([label], i) => {
    const inP = ev.filter((e) => periodIndex(e) === i);
    return {
      label,
      // Same shot counts as the totals: blocked shots are ours, and a keeper
      // save is their shot on target; own goals are nobody's shot.
      shots: inP.filter(isAttempt).length,
      opp: inP.filter(isOppAttempt).length,
      gf: inP.filter((e) => e.type === "goal").length,
      ga: inP.filter((e) => e.type === "opp_goal").length,
    };
  }).filter((p) => p.shots || p.opp);
  if (t.shots + t.oppShots >= 6 && spells.length >= 2) {
    const best = [...spells].sort((a, b) => (b.shots - b.opp) - (a.shots - a.opp))[0];
    const worst = [...spells].sort((a, b) => (b.opp - b.shots) - (a.opp - a.shots))[0];
    if (best.shots - best.opp >= 2) momentum.push(`Best spell: ${best.label} — ${best.shots} shots to ${best.opp}${best.gf ? `, ${plural(best.gf, "goal")}` : ""}.`);
    if (worst !== best && worst.opp - worst.shots >= 2) momentum.push(`Toughest spell: ${worst.label} — ${opp} had ${worst.opp} shots to our ${worst.shots}${worst.ga ? `, ${plural(worst.ga, "goal")} against` : ""}.`);
  }
  const st = [states.winning.min && `ahead for ${states.winning.min} min`, states.drawing.min && `level for ${states.drawing.min} min`, states.losing.min && `behind for ${states.losing.min} min`].filter(Boolean);
  if (st.length > 1) momentum.push(`Score: ${st.join(", ")}.`);
  add("Momentum", momentum);

  // Goalkeeping: saves vs goals against, credited to the keeper on the field.
  const saves = ev.filter((e) => e.type === "save");
  const keeper = [];
  if (saves.length || sc.them) {
    const sp = pct(saves.length, t.oppShotsOn); // saves + their goals, own goals left out
    keeper.push(`${plural(saves.length, "save")}, ${plural(sc.them, "goal")} against${sp != null ? ` — ${sp}% of shots on target stopped` : ""}${sc.them === 0 ? " · clean sheet" : ""}.`);
    const bySaver = {};
    for (const e of saves) if (e.uid) bySaver[e.uid] = (bySaver[e.uid] || 0) + 1;
    const top = Object.entries(bySaver).sort((a, b) => b[1] - a[1])[0];
    if (top && name(top[0]) && top[1] >= 2) keeper.push(`${name(top[0])} made ${top[1]} saves.`);
  }
  add("Goalkeeping", keeper);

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

  // Discipline — team totals only.
  const disc = (f, y, r) => join([f && plural(f, "foul"), y && plural(y, "yellow card"), r && plural(r, "red card")]);
  add("Discipline", [
    (t.fouls || t.yellow || t.red) && `Brophy: ${disc(t.fouls, t.yellow, t.red)}.`,
    (t.oppFouls || t.oppYellow || t.oppRed) && `${opp}: ${disc(t.oppFouls, t.oppYellow, t.oppRed)}.`,
  ]);

  // Compared with the season: this game vs the average of the other finished games.
  const others = (context.others || []).filter((o) => o.game?.status === "final" && o.game.id !== game.id);
  if (others.length >= 2) {
    const avg = (f) => { const v = others.map(f).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
    const tt = (o) => teamTotals(o.game, o.events, now);
    const cmp = [];
    // lowerIsBetter: goals against. "better" / "worse" / "same" vs the average.
    const line = (label, mine, theirs, unit = "", lowerIsBetter = false) => {
      if (mine == null || theirs == null) return;
      const better = lowerIsBetter ? mine < theirs : mine > theirs;
      const verdict = mine === theirs ? "same" : better ? "better" : "worse";
      cmp.push(`${label} ${mine}${unit} (avg ${theirs}${unit}, ${verdict})`);
    };
    line("Goals", sc.us, avg((o) => score(o.events).us));
    line("Against", sc.them, avg((o) => score(o.events).them), "", true);
    line("Shots", t.shots, avg((o) => tt(o).shots));
    line("On target", pct(t.shotsOn, t.shots), avg((o) => { const x = tt(o); return pct(x.shotsOn, x.shots); }), "%");
    line("Ball retention", pc.all, avg((o) => passCompletion(o.events).all), "%");
    // Possession of the other games pools their time (not a mean of %).
    const pool = others.reduce((a, o) => { const p = possessionTotals(o.game.possession, now); return { us: a.us + p.usMs, them: a.them + p.themMs }; }, { us: 0, them: 0 });
    line("Possession", t.possession, pct(pool.us, pool.us + pool.them), "%");
    if (cmp.length) add("Compared with the season", [`vs the other ${others.length} games: ${cmp.join(" · ")}.`]);
  }

  // Keep doing — what the numbers say went well (team-first).
  const keep = [];
  if (sc.them === 0 && ev.length) keep.push(`Clean sheet — ${opp} didn't score.`);
  if (t.shots >= 4 && pct(t.shotsOn, t.shots) >= 50) keep.push(`Finishing: ${pct(t.shotsOn, t.shots)}% of shots on target.`);
  if (pc.passes + pc.lost >= 10 && pc.all >= 80) keep.push(`Ball retention: ${pc.all}% (passes vs balls lost).`);
  if (rv.total.toShot >= 2) keep.push(`Winning it back high: ${rv.total.toShot} regains turned into shots within a minute.`);
  if (t.shots - t.oppShots >= 5) keep.push(`Pressure: out-shot ${opp} ${t.shots}–${t.oppShots}.`);
  const tacK = passTactics(game, ev);
  if (tacK && tacK.total >= 10 && tacK.forwardPct >= 45) keep.push(`Playing forward: an estimated ${tacK.forwardPct}% of passes went forward (from formation positions)${tacK.forwardRuns2 ? `, ${plural(tacK.forwardRuns2, "move")} with 2+ estimated forward passes in a row` : ""}.`);
  if (t.possession != null && t.possession >= 55) keep.push(`Control: ${t.possession}% of the ball.`);
  if (states.losing.min > 0 && sc.us >= sc.them) keep.push(`Resilience: came back from behind to ${sc.us > sc.them ? "win" : rl === "W" ? "win on penalties" : "draw"}.`);
  add("Keep doing", keep.slice(0, 3));

  // 8. Work on — 2–3 concrete points, only from the numbers above.
  const work = [];
  if (t.shots >= 4 && pct(t.shotsOn, t.shots) < 40) work.push(`Shot quality: ${pct(t.shotsOn, t.shots)}% of shots were on target — work on getting shots on frame and on creating closer chances.`);
  const z = shotZones(shots);
  if (z.mapped >= 4 && z.zones.outside.shots / z.mapped > 0.5) work.push(`Getting into the box: ${z.zones.outside.shots} of ${z.mapped} shots came from outside it — work on combinations that break into the box.`);
  if (pc.passes + pc.lost >= 10 && pc.all != null && pc.all < 70) work.push(`Keeping the ball: ${pc.all}% ball retention (passes vs balls lost) — work on support angles and first touch under pressure.`);
  const tac = passTactics(game, ev);
  if (tac && tac.total >= 10 && tac.backPct >= 40) work.push(`Playing forward: an estimated ${tac.backPct}% of passes went backward (from formation positions) — work on body shape to receive facing forward and on forward passing options.`);
  if (td.total.toShot >= 2) work.push(`Ball security: ${td.total.toShot} lost balls led straight to ${opp} shots — work on rest defense and safer options when pressed.`);
  if (ph["1"] != null && ph["2"] != null && ph["1"] - ph["2"] >= 10) work.push(`Second-half control: possession dropped from ${ph["1"]}% to ${ph["2"]}% — work on keeping shape and the ball late in games.`);
  if (t.oppShots >= t.shots + 5) work.push(`Defending: ${opp} out-shot us ${t.oppShots}–${t.shots} — work on pressing triggers and winning second balls.`);
  if (t.oppCorners >= t.corners + 4) work.push(`Set pieces against: ${t.oppCorners} ${opp} corners — work on clearances and defending corners.`);
  add("Work on", work.slice(0, 3));

  // Summary: one line — the result plus the two clearest reasons from the numbers.
  // A shootout decides a level game: the score stays level, PKs shown.
  const verb = rl === "W" ? "Won" : rl === "L" ? "Lost" : "Drew";
  const pk = sc.us === sc.them && rl !== "D" ? ` (${pensText(game)})` : "";
  const why = [];
  if (states.losing.min > 0 && sc.us >= sc.them) why.push("came from behind");
  if (Math.abs(t.shots - t.oppShots) >= 3) why.push(t.shots > t.oppShots ? `out-shot them ${t.shots}–${t.oppShots}` : `were out-shot ${t.oppShots}–${t.shots}`);
  if (t.possession != null && (t.possession >= 55 || t.possession <= 45)) why.push(`had ${t.possession}% of the ball`);
  if (sc.them === 0 && ev.length) why.push("kept a clean sheet");
  if (td.total.toGoal) why.push(`gave up ${plural(td.total.toGoal, "goal")} straight from a lost ball`);
  sections.unshift({ title: "Summary", lines: [`${verb} ${sc.us}–${sc.them}${pk} ${game.homeAway === "away" ? "at" : "vs"} ${opp}${why.length ? `: ${why.slice(0, 2).join(" and ")}` : ""}.`] });

  const text = sections.map((s) => `${s.title}\n${s.lines.map((l) => `• ${l}`).join("\n")}`).join("\n\n");
  return { sections, text };
}
