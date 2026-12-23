# Coach Hub roadmap (v2.3)

Source brief: `Brophy_Coach_Claude.md` (Brophy Coach Claude Kit). Each step is a
small change; nothing here is deployed without the head coach's approval.

## Where the old Coach Center tools went

| Old place | New tab | Notes |
|---|---|---|
| Home | **Today** | New Today header and priority card on top; the existing Home (wellness, announcements, quote, documents) stays below |
| Coach → Practice | **Practice** → Practice plans & drills | Same editor, programs and drill library |
| Train → Workouts, Nutrition | **Practice** → Workouts, Nutrition | Same pages |
| Coach → Game Day | **Match** → Line-up builder | Same builder |
| Coach → Game Stats | **Match** → Track a game | Same tracker; `?tab=practice&game=` links open here |
| Coach → Intelligence | **Insights** → Intelligence | Same coach-only views |
| Coach → Game Stats (season) | **Insights** → Season stats | Same page |
| Train → Videos | **Insights** → Film room | Same page |
| Coach → Roster & Invites | **Team** → Roster & invites | |
| Schedule tab, Coach → Calendar | **Team** → Calendar | `?tab=calendar` still opens it |
| Chat tab | **Team** → Team chat, plus the header chat button (one tap, unread count) | `?tab=messages&chat=` links still open it |
| Coach → Documents | **Team** → Forms & signatures | |
| Coach → Announcements | **Team** → Announcements | |
| Train → Documents | **Team** → Library | |

Team managers (stat keepers) and players don't get coach navigation. Turn
the new layout off with `VITE_COACH_HUB=0` at build time, or on one device
with `localStorage.setItem("coachHub", "off")`.

## Progress

### Step 1: staff shell and Today — done
- [x] Five tabs, header chat shortcut, old links mapped (`src/TeamHubRoles.jsx`)
- [x] Today priority: live match → game today → next practice → next team event; Phoenix dates; cancelled and personal events skipped (`src/lib/coachHub.js`, tested)
- [x] Priority card opens the right tool: Resume tracking, Review line-up + Start tracking, Open practice plan, Attach a practice plan, Open calendar
- [x] RSVP tile: confirmed / awaiting / out, from real RSVPs (intent, not attendance)
- [x] Next game tile
- [x] Checklist from real data only: live game, practice with no plan, unpublished plan, RSVPs awaiting, unread chat, invites not accepted
- [x] Practice timeline maths: starts from the event start plus earlier blocks; 12 → 13 min warm-up gives 91 min and shifts later blocks by 1 min; warns when over the slot (tested; shown on Today as "runs N min past")
- [x] Pooled last-five vs previous-five rates (24/64 = 37.5% vs 15/45 = 33.3%; 4.8 vs 3.0 per game; tested, not yet on screen)
- [x] Screenshots: `e2e/shots/coach/01–06`

### Step 2: session planning — done
- [x] Practice tab: next practice card with proportional timeline, start times per block, total minutes, over-slot warning (calendar never changed)
- [x] Block detail: cues, objectives, how it works, setup, equipment, diagram, progressions; − / + duration
- [x] Duration changes stay local until Save; Revert discards; leaving the page with unsaved changes asks first
- [x] Field mode: full-screen countdown, start/pause, previous/next block, "Next:" preview
- [x] No plan attached → "Attach a plan" (opens the calendar)
- [ ] Attendance and group assignment from the session card (the calendar's attendance sheet still does this)

### Step 3: Match — done (first slice)
- [x] Line-up check on the newest saved line-up: empty spots, no keeper, duplicates, players who answered "can't make it" for the next game
- [x] Last result card opens the finished game (validation, report, notes, PDF/CSV/raw export are the existing post-game tools; nothing is sent automatically)
- [x] Draft swaps vs live subs: unchanged; the builder edits a draft, the tracker records timestamped subs
- [ ] Formation picker in the Match header; tie a line-up to a specific game

### Step 4: Insights and player files — done
- [x] Last five vs previous five: shots on target (pooled), shots, on target, goals, shots against, goals against per game; venue filter; game list and sample size shown; tap any number for its formula and per-game numbers
- [x] Player files: search by name, number or position; raw last-5 vs previous-5 counts with minutes (no ratings)
- [x] Development items: draft → reviewed → published → archived; publish asks first; "Player view" preview; players see only their own published items on their profile ("From your coaches")
- [x] Private staff note per player: coaches only, never sent to players
- [x] Film notes: game, minute, player or team, topic, cue, optional https link; no invented timestamps
- [x] Database rules for devItems, devPrivate, filmNotes, with rules tests
- [ ] Opponent and minutes filters on Insights

### Step 5: checks — done on test data
- [x] Screenshots at 320, 390, 430 and 1280 (`e2e/shots/coach/`)
- [x] Rules tests: players can't read drafts, other players' items, private notes or film notes; other squads' coaches can't read or write
- [ ] Each staff role walked through on a real phone
- [ ] Real-season data check

## Open questions / dependencies
- Database changes for Muse: `DATABASE_CHANGES_2.3.md`.
- Events have no "objective", "kit" or "field" field; Today shows the practice plan's description as the objective when there is one.
- Several Today checklist items in the brief (assigned clips, athlete follow-ups, announcement drafts) need data the app doesn't store yet.

## Tests (latest run)
- `eslint src e2e` clean · `vitest` 532 passed, 6 skipped · `npm run build` OK
- `npm run test:rules` 132 passed · `npm run test:e2e` all 5 flows pass
- Fixture data only; not yet checked against the real season.
