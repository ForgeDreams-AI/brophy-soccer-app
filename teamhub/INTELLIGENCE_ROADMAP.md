# Brophy Soccer Intelligence — development checklist

Persistent checklist for the Intelligence upgrade (source: "Brophy Soccer • Claude
implementation brief", pasted 2026-12-20). Update this file as each task lands so
the next session can resume. Legend: `[x]` done and tested · `[~]` partial / first
slice · `[ ]` not started · `[!]` blocked (reason given).

Baseline: v2.0.1 (live). Work branch: `claude/full-app-walkthrough-audit-ytqu45`.
Nothing here is deployed until the head coach approves.

## Ground rules (non-negotiable)
- Preserve all historical data; no destructive migrations; originals never overwritten.
- Existing UI, branding, tracking and public/private boundaries stay intact.
- One person, one phone; no new mandatory taps or popups during open play.
- Advanced classifications optional; backward compatible with every old game.
- Advanced analytics coach-only (UI and data layer); never in gamecast, fan pages or chat.
- No fabricated statistics: unknown stays unknown, zero denominators return "unavailable".
- No paid services or external AI calls without approval.
- Every calculation has a unit test; existing tests and the build must stay green.

## Status log
- **2026-12-20 · ACP verified on the real export.** All team totals (769 rows, 398/128/122, 24 subs, 7 key passes, shots 11 = 1/1/3/6, their 12/6, corners 2/5, retention 398/520) and every number for all 20 players (minutes, goals, shots, passes, key passes, recoveries, losses, tackles, interceptions, clearances, aerials, saves, fouls) match. 11 of 11 shots mapped incl. 6 blocked. One duplicate flagged (two "Big chance created" for one player at 0:00). The CSV stays local (ACP_CSV), never committed.
- **2026-12-20 · v2.1.0 deployed** with coach approval (merge b2062f3, rules + hosting). Same-day games now ordered by creation time. Next: verify against the real ACP export and games 11–13 (Phase 17.4).
- **2026-12-20 · v2.1.0 increment (branch `claude/full-app-walkthrough-audit-ytqu45`, not deployed).** Phases 1–3 done; first slices of 4, 5, 6, 7, 8, 12 and 13. 494 unit tests, 129 rules tests, 5 e2e flows, build all pass. Tested on fixtures and the emulator only — not on the real season (no production data access from the dev environment). `[~]` = partly done.
| Date | Increment | Notes |
|---|---|---|
| 2026-12-20 | Audit + roadmap | Spec received, codebase audit started |

---

## Phase 1 — Correct calculations and validate data
- [x] 1.1 Single source of truth for event definitions (shot types, own goals, shootouts excluded) shared by live screens, summaries, reports, exports
- [x] 1.2 Shot reconciliation: goal/shot_on/shot_off/shot_blocked once each; opponent shots, keeper saves, goals without duplication
- [x] 1.3 Spatial metrics use valid coordinates only; show mapped/total, missing count, orientation; recheck blocked-shot filters
- [x] 1.4 Rename historical "pass completion" to **retention proxy** = passes / (passes + all losses); true completion only from classified failed passes, else withheld
- [x] 1.5 Formation-derived direction labelled "estimated"; "line-breaking" → "positional line-skipping"
- [x] 1.6 Minutes and position spells: starters, re-entry, simultaneous subs, halftime, position changes, dismissals, overtime, early endings, corrections; exact clock seconds; total player time vs legal on-field count
- [x] 1.7 Data validation module: duplicates, impossible order, missing IDs, invalid spots, off-field events, bad subs, >11 players, inconsistent minutes/scores/shots/saves, possession gaps, missing recipients, self-passes; shows affected events; never auto-deletes

## Phase 2 — Improve event collection (one-tap contract)
- [x] 2.1 Audit tracker against the live-tracking contract table
- [x] 2.2 Shot buttons record immediately for the known carrier; location optional later (no compulsory popup)
- [x] 2.3 Dead ball / restart / period boundary clears stale carrier without artificial events
- [x] 2.4 Undo reverses the full action (possession, score, carrier, derived stats)
- [~] 2.5 Compatible schema additions: sequence, period, clock precision, possession ID, source (manual/inferred/corrected), schema version — **partial:** seq, src, v, act and half stamped on new events; possession id and clock precision derived, not stored
- [x] 2.6 Acceptance drill tests: #4 → #6 → #10 → Blocked; #4 → opponent → #6; throw-ins, rebounds, same-player taps, halftime, offline retries, no duplicate saves
- [~] 2.7 Optional post-whistle review queue: loss cause, shot detail, recovery type, pass detail, corrections (originals preserved) — **partial:** exclude / put back a flagged tap is built (Data tab); loss cause, shot detail and field corrections not yet

## Phase 3 — Complete season export
- [x] 3.1 Versioned round-trippable season JSON (metadata, roster snapshot, lineup, formation, ordered raw events, subs, positions, possession, periods, score, quality flags)
- [x] 3.2 Individual-game JSON; existing game/season CSV kept
- [x] 3.3 Player, team, network and lineup CSVs
- [x] 3.4 CSV escaping incl. spreadsheet-formula injection
- [x] 3.5 Export counts validated against source; in-memory round-trip test
- [x] 3.6 Coach-only "Export entire season" button

## Phase 4 — Statistical engine (`src/lib/intelligence/`)
- [x] 4.1 teamMetrics (shots, differentials, conversion, blocked %, per-possession, chains ending in shot/loss, recoveries, turnovers)
- [x] 4.2 playerMetrics (totals, per-game, per-80 with pooled denominators, percentages not scaled, unavailable on zero denominators, min-minutes ranking)
- [~] 4.3 Formula registry with definitions, numerators, denominators and versions (tap-to-explain) — **partial:** FORMULAS + TEAM_FORMULAS; tap any number to see definition, top/bottom and taps; still two registries
- [x] 4.4 confidence / coverage helpers

## Phase 5 — Passing intelligence
- [x] 5.1 Directed weighted adjacency (sender, receiver, count), sent/received, unique links, in/out degree
- [x] 5.2 Shared minutes per pair; per-80-together normalisation
- [x] 5.3 Inferred passes flagged; links to possessions ending in shots
- [~] 5.4 Betweenness, density, concentration, diversity (later) — **partial:** betweenness, density, concentration done; diversity not
- [ ] 5.5 Network graphic (schematic, labelled) (later)

## Phase 6 — Possession and transitions
- [x] 6.1 Chain model with start/end, duration, passes, players, outcome
- [x] 6.2 Chain-length buckets 0–1, 2–3, 4–6, 7–10, 11+ with shot/goal rate
- [ ] 6.3 Shots within 5/10/15 s of recovery; conceded after loss (only with second-level clocks)

## Phase 7 — Position ratings pilot (parallel to legacy)
- [x] 7.1 Legacy `playerRatings()` frozen and regression-tested (incl. keeper 6.3 / 4.8 cases, minute thresholds 0/10/19/20/29/30/80)
- [x] 7.2 Weight table config validated (each role = 100%); FB as wingback fallback; dedicated GK model
- [x] 7.3 Category scores with diminishing returns, involvement-relative losses, overlap de-duplication, role-baseline shrinkage
- [x] 7.4 Missing categories shown; effective weights renormalised; unsupported scores withheld
- [x] 7.5 Coach-only side-by-side legacy vs pilot with breakdown and formula version
- [x] 7.6 Team impact score (descriptive) and optional coach score; composite only when all three exist
- [ ] 7.7 Validation workflow with independent staff ratings (games 11–13)

## Phase 8 — Individual development
- [x] 8.1 Last 3 vs previous 3 (appearances and minutes per window), last 5, season, best/worst
- [~] 8.2 Category trends; up to three evidence-backed strengths and priorities — **partial:** category trends and strengths/priorities in playerDevelopment.js; no UI yet
- [ ] 8.3 Drill links, editable feedback, player-facing approved view (later)

## Phase 9 — Chemistry and lineups
- [ ] 9.1 Pair shared minutes, passes exchanged, goals/shots for and against together vs apart
- [ ] 9.2 Unit comparisons (CB pairs, flanks, midfield, attack); small-sample flags
- [ ] 9.3 Regularised adjusted plus/minus (later, withheld when unstable)

## Phase 10 — Chance quality
- [ ] 10.1 Pitch orientation/dimension validation
- [ ] 10.2 Documented heuristic or external xG with coverage and version; no probabilities for missing spots
- [ ] 10.3 xG/xA aggregates when coverage allows

## Phase 11 — Match and tactical analysis
- [ ] 11.1 Game-state splits by time (winning/drawing/losing, man up/down)
- [ ] 11.2 Ten-minute segments, post-goal windows, halftime, final ten
- [ ] 11.3 Substitution windows (grouped changes, truncated windows flagged)
- [ ] 11.4 Formation spells

## Phase 12 — Match diagnosis
- [x] 12.1 Deterministic full-time summary with traceable observations (max three) and clock references
- [x] 12.2 Comparison with prior eligible games (this match excluded)
- [~] 12.3 Film questions separated from observations; drill links; no invented video links — **partial:** film questions built; drill links not

## Phase 13 — Interface (Coach Center → Intelligence)
- [x] 13.1 Coach-only route, team selector, season filter, back to live tracker
- [x] 13.2 Match view (most recent final, coverage, shots by outcome, possession, chains, comparison, observations, tap-to-explain)
- [x] 13.3 Players view (minutes, splits, passes sent/received, recoveries, losses, key passes, shots; player drill-down)
- [x] 13.4 Passing view (connection table first)
- [x] 13.5 Season view (last 5 vs previous 5 with eligible counts)
- [x] 13.6 Data quality view (flags, corrections link, export)
- [~] 13.7 Loading, error, empty, partial-data states; refresh on final whistle/edits — **partial:** loading, empty and partial-data states; live refresh via listeners; no dedicated error screen (listeners retry)
- [ ] 13.8 Later: Chemistry, Tactics, Development, Opponents, filters, charts, Ask AI

## Phase 14 — PDF reports
- [ ] 14.1 Coach match report · 14.2 Individual report · 14.3 Season report

## Phase 15 — AI assistant coach
- [ ] 15.1 Permission-aware Q&A over approved metrics (needs approval: external AI service)

## Phase 16 — Future research
- [ ] Predictions, style clusters, lineup optimisation, xG calibration, vision, Hudl sync (experimental only)

## Phase 17 — Regression tests and next games
- [x] 17.1 ACP regression test (runs when the private CSV is present locally; never committed) — **partial:** test written, skipped unless ACP_CSV points at the private CSV; column mapping is a guess until the real CSV is tried
- [x] 17.2 Synthetic spatial fixture (11 valid spots incl. 6 blocked)
- [~] 17.3 Edge cases: empty/legacy games, own goals, penalties, shootouts, overtime, duplicates, re-entry, dismissals — **partial:** covered across module tests on fixtures
- [ ] 17.4 Games 11–13 field validation plan (quick mode, Hudl tally, coach review)

## Phase 18 — Release order and handoff
| Version | Scope | Status |
|---|---|---|
| 2.1.0 | Corrections, validation, parallel rating pilot, first Intelligence views | in progress |
| 2.1.1 | Season export | |
| 2.2.0 | Quick tracking and optional enrichment | |
| 2.3.0 | Expanded player and team metrics | |
| 2.4.0 | Passing and possession analysis | |
| 2.5.0 | Rating validation, rollout decision, development | |
| 2.6.0 | Chemistry and lineups | |
| 2.7.0 | Tactical analysis and diagnosis | |
| 2.8.0 | Expanded dashboards and PDFs | |
| 2.9.0 | Chance quality | |
| 3.0.0 | AI assistant | |
| 4.0.0 | Predictive models and video | |

## Design decisions and challenges to the brief
1. **Corrections are an overlay.** Coach fixes live in `gameReviews/{gameId}` (coach-only). Original taps are never edited or deleted; Intelligence and exports apply the overlay on a copy.
2. **Coach-only means separate collections.** Players can read `games` and `gameEvents` (they power existing player screens), so private material — reviews, rating assessments — lives in coach-only collections. Raw taps remain readable by team members, as today.
3. **Retention, not pass completion.** Historical "pass completion" was passes ÷ (passes + every lost ball). It is relabelled "Ball retention (proxy)"; true completion is withheld until losses are classified.
4. **Flag, don't fix.** Goals after the whistle or duplicate taps still count in the score until a coach leaves them out; results never change silently.
5. **Unmatched keeper saves count.** A "Their keeper save" with no logged shot is a saved attempt with the shooter unknown — counted and labelled, in every module, with one pairing rule (`pairedOppSaves`).
6. **One assist rule everywhere** (`assistLinks`): paired with a goal by ts+1 or within 5 s; one per goal; never the scorer.
7. **The acceptance drill gives 4 events, not 3**: 2 passes, the blocked shot, and the key pass the tracker has always credited to the last passer (linked to the shot, undone with it).
8. **Possession chains end "unknown", not "loss",** when the opponent appears without a recorded loss — counting it as a loss would invent turnovers. Chain durations are lower bounds.
9. **Rating pilot:** a logistic curve (6.0 at baseline, diminishing returns) replaces hard caps; rates shrink toward fixed role baselines with a 60-minute prior. Bands are hidden until calibrated (6.0–6.4 would read "below average" at baseline). A composite that includes the coach score cannot then be validated against coach scores — validate the statistical score alone. Team impact overlaps the legacy clean-sheet term and stays descriptive. Players with no events score below 6, so missed taps lower a pilot score. Baselines are hand-set and must be recalibrated after games 11–13.
10. **Per-80 pools minutes; percentages pool numerators and denominators** and are never scaled per 80. Stats tracked only from 2026-12-15 read "not tracked" in older games, never 0.
11. **Saved-shot rebounds:** a Brophy tap straight after a save records no regain (the keeper may have held it). Tapping the opponent first captures it.
(Filled in as decisions are made; each entry says what was proposed, the concern, and what was built.)
