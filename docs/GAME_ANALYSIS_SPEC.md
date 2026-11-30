# Game Analysis — one-tap tactical breakdown (spec for Claude)

## Goal
A coach taps one button on a finished game and gets a plain-language tactical
breakdown of that game, right in the app. Built for the varsity tactical coach
to run himself after every game — no messaging anyone, no waiting.

## Where
`teamhub/src/components/GameStats.jsx`, the finished-game summary view — the
card that shows "Final · {date} · Home/Away" with the score, "Edit stats", and
"Delete this game" (coach-only). Current main: the summary renders
`<GameInsights game={game} events={events} playerById={playerById} />` around
line 905, "Edit stats" around line 874, "Delete this game" around line 917.

## The button
- Label: "Analyze game". Same coach-only gate as Delete/Reopen (`canRecord` /
  `isCoach` — whichever the summary already uses).
- Shows ONLY when `game.status === "final"`. Never on a live game.
- One tap generates the analysis and shows it on the summary, below the
  existing GameInsights. A "Regenerate" control re-runs it and overwrites.
- The existing Insights stay exactly as they are — this adds a section, it
  does not replace or restyle anything.

## What the analysis says
Plain, direct English. Short sections, each 1–3 lines. Team-first: never
single out a player negatively — frame everything as what to work on.
Sections, in this order (omit a section when there is no data for it, never
guess):
1. Result — score, W/L/D.
2. Standouts — top 2–3 player lines (goals, assists, key passes, saves).
3. Attack — shots, on-target %, shot zones, where chances came from.
4. Passing — completion, key passers, passing network shape.
5. Turnovers — where we lost it, what it cost, regains.
6. Possession — by half.
7. Subs — what changed when subs came on.
8. Work on — 2–3 concrete points for the next game.

## How it is generated — rules, no exceptions
- Rules-based ONLY, from the numbers the app already derives. No new data
  collection, no new taps, no LLM, no backend call, no new cost.
- Every number comes from `teamhub/src/lib/gameStats.js`
  (`playerLines`, `teamTotals`, `score`, `minutesPlayed`, `possessionTotals`)
  and `teamhub/src/lib/gameAnalytics.js`
  (`shotZones`, `shotSources`, `chains`, `passCompletion`, `passNetwork`,
  `turnoverDamage`, `regainValue`, `possessionByHalf`, `subImpact`,
  `goalsByPeriod`, `firstGoalImpact`, `scoreStates`, `pairPlusMinus`,
  `startRecords`, `minutesLoad`, `teamSeason`).
- Put the text-building in a pure function (same style as the two lib files)
  so it is unit-testable, and add tests in the existing `*.test.js` style.
- Never invent a number, a player, or an event. If the data is not there, the
  section is left out.

## Storage
- Save on the game doc: `analysis: { text, createdAt, createdByUid }`
  (or sections, if that fits the renderer better). No new collections.
- The saved analysis shows on the summary across reloads. Regenerate
  overwrites it. Deleting the game deletes its analysis with it.

## Acceptance
- Button appears only on finished games, coach-only.
- One tap produces the breakdown on the summary; reload shows the saved one;
  Regenerate overwrites.
- No new Firestore collections, no new dependencies, no backend changes.
- `npm test` green. Existing Insights, tracker, and My Stats untouched.
- Deploy exactly per `docs/DEPLOY_PLAN.md` — do not improvise around it.
  If the plan itself is wrong, fix the plan first.

## Notes
- Data model (verified from the code): a game is a `games/{id}` doc
  (opponent, date, homeAway, starters, teamId, status "live" | "final",
  clock, possession); every tap is a `gameEvents/{id}` doc
  { gameId, teamId, type, uid, x, y, ms }. End game sets status "final".
- This spec was written from origin/main HEAD `974cbde`. Verify file paths
  and line numbers against current main before building — main moves fast.
