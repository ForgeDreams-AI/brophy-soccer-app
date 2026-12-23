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

### Step 2: session planning — next
- [ ] Practice tab: today's session card with proportional timeline and timed block list (uses `blockTimeline`)
- [ ] Block detail: cues, equipment, setup, diagram, progressions, duration control
- [ ] Field mode: big timer, pause, next block, back
- [ ] Confirm before publishing; prompt before leaving an unsaved plan
- [ ] Attendance and group assignment on the session

### Step 3: Match
- [ ] Match header with formation picker over the existing line-up builder; tap-to-swap plus a list alternative
- [ ] Validation: missing players, duplicates, red cards, unavailable players, keeper
- [ ] Draft swaps never rewrite played minutes; live subs stay timestamped (existing tracker)
- [ ] After full time: validation queue, report, private notes, PDF / CSV / raw export, preview before sharing

### Step 4: Insights and player files
- [ ] Insights summary: last five vs previous five with the pooled maths, coverage, opponents, tap a number for its formula
- [ ] Filters: match, season, opponent, role, minutes
- [ ] Film notes: opponent, minute, player, topic, cue; link video only with a verified mapping
- [ ] Coach player file: role, minutes, recent stats, focus, drills, film, milestones
- [ ] Development items with draft / reviewed / published / archived states, player-view preview, explicit publish. **Needs a new Firestore collection and rules** (coach-only drafts must not be readable by players)

### Step 5: checks
- [ ] 320 / 390 / 430 / desktop screenshots for every coach screen
- [ ] Rules tests: players can't read unpublished development items or coach notes
- [ ] Each staff role (head coach, assistant, org admin, stat keeper) walked through
- [ ] Real-phone check

## Open questions / dependencies
- Development plans and film notes have no home in the database yet (step 4).
- Events have no "objective", "kit" or "field" field; Today shows the practice plan's description as the objective when there is one.
- Several Today checklist items in the brief (assigned clips, athlete follow-ups, announcement drafts) need data the app doesn't store yet.

## Tests (latest run)
- `eslint src e2e` clean · `vitest` 528 passed, 6 skipped · `npm run build` OK
- `npm run test:e2e` all 5 flows pass on the new coach tabs
- Fixture data only; not yet checked against the real season.
