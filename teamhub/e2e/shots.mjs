import { readFileSync } from 'node:fs'
// Screenshot tour: every screen of the app with made-up data, photographed
// at iPhone size (390×844 @2x) for design review.
//
//   npm run shots                     # every area
//   npm run shots -- --only home,chat # just some areas
//
// `npm run shots` (e2e/shots-run.mjs) wraps this in `firebase emulators:exec`
// (auth + firestore + storage, demo- project, emulators only — the real
// project is never touched; with emulators already running you can also call
// `node e2e/shots.mjs --only home` directly), seeds fake data
// (e2e/shots-seed.mjs), starts Vite in mode e2e on port 5299 and walks the
// app in headless Chromium.
//
// SEVERAL AGENTS TAKE TURNS WITH THIS (it needs the emulator ports and wipes
// the emulator data). Always run it under the shared lock:
//
//   flock /tmp/brophy-shots.lock npm run shots -- --only home
//
// PNGs land in e2e/shots/<area>/<NN-name>.png (the folder of each area run is
// cleared first). A screen that fails is logged and skipped; the run goes on.
// Areas: auth, home, calendar, train, chat, coach, games, settings, public,
// empty. Run with --list to print them.
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { seed, ACCOUNTS, PASSWORD } from './shots-seed.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'shots')
const PORT = 5299
const URL0 = `http://127.0.0.1:${PORT}`
const args = process.argv.slice(2)
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] || '' : ''
const only = onlyArg ? onlyArg.split(',').map((s) => s.trim()).filter(Boolean) : null

let PLAYER_UID = ''
let TODAY = ''
const written = []
const failures = []
let browser

// ── helpers ─────────────────────────────────────────────────────────────────
// A fresh phone. By default the intro, the welcome tour and the push prompts
// are marked as already seen, so each screen shows only itself.
async function phone({ intro = false, tour = false, version = null, team = 'varsity', width = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark', reducedMotion: 'no-preference', timezoneId: 'America/Phoenix', locale: 'en-US' })
  await context.addInitScript(({ today, intro, tour, team }) => {
    try {
      if (!intro) localStorage.setItem('brophy_intro_day', today)
      else localStorage.removeItem('brophy_intro_day')
      if (!tour) localStorage.setItem('teamhub_tour_seen_v1', '1')
      if (team && !sessionStorage.getItem('shots_team_set')) { localStorage.setItem('activeTeamId', team); sessionStorage.setItem('shots_team_set', '1') }
      sessionStorage.setItem('pushPromptHidden', '1')
      sessionStorage.setItem('pushApprovalHidden', '1')
    } catch { /* ignore */ }
  }, { today: TODAY, intro, tour, team })
  // The intro video, answered the way our hosting answers it: the whole
  // file with a 200, never a partial (206) reply. iPhones can't stream that,
  // which is why the app downloads the file before playing it.
  await context.route('**/brand/intro.mp4', (route) => route.fulfill({ status: 200, contentType: 'video/mp4', body: readFileSync(new URL('../public/brand/intro.mp4', import.meta.url)) }))
  // No third-party network (YouTube thumbnails, fonts CDN, example.com links).
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort())
  if (version) await context.route('**/version.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ build: version }) }))
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('dialog', (d) => (page.__acceptDialogs ? d.accept() : d.dismiss()).catch(() => {}))
  page.on('pageerror', (e) => console.log('   page error:', e.message.split('\n')[0]))
  return page
}

async function signIn(page, who, { waitNav = true } = {}) {
  await page.goto(URL0 + '/')
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', null, { timeout: 30000 })
  await page.evaluate(([e, p]) => window.__e2eSignIn(e, p), [ACCOUNTS[who].email, PASSWORD])
  if (waitNav) await page.locator('nav button:visible, aside button:visible').filter({ hasText: /^(Home|Today)$/ }).first().waitFor({ timeout: 30000 })
  await settle(page)
}

// Back to a clean app (closes any sheet): reload; the sign-in persists.
async function fresh(page) {
  await page.goto(URL0 + '/')
  await page.locator('nav button:visible').first().waitFor({ timeout: 30000 })
  await settle(page, 400)
}

// Wait for spinners / "Loading…" to clear and animations to finish.
async function settle(page, ms = 700) {
  await page.waitForTimeout(250)
  await page.waitForFunction(() => !document.querySelector('#splash') || document.querySelector('#splash.out'), null, { timeout: 10000 }).catch(() => {})
  await page.waitForFunction(() => ![...document.querySelectorAll('body *')].some((el) => el.childElementCount === 0 && /^Loading…?$/.test((el.textContent || '').trim()) && el.offsetParent), null, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(ms)
}

function areaShooter(area) {
  let n = 0
  return async (page, name, { settleMs, fullPage = false } = {}) => {
    if (settleMs !== 0) await settle(page, settleMs)
    n += 1
    const file = join(OUT, area, `${String(n).padStart(2, '0')}-${name}.png`)
    if (fullPage) {
      // The app scrolls inside its own container, not the page: grow the
      // viewport by however much the tallest scroller overflows.
      const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter((el) => { const o = getComputedStyle(el).overflowY; return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 200 }).map((el) => el.scrollHeight - el.clientHeight), document.documentElement.scrollHeight - innerHeight))
      const vp = page.viewportSize()
      if (extra > 0) { await page.setViewportSize({ width: vp.width, height: Math.min(vp.height + extra, 4200) }); await page.waitForTimeout(500) }
      await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' })
      if (extra > 0) { await page.setViewportSize(vp); await page.waitForTimeout(300) }
    } else await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
    written.push(relative(process.cwd(), file))
    return file
  }
}

// One screen: never let a failure stop the run.
async function step(area, name, fn) {
  try { await fn() }
  catch (e) {
    const msg = (e.message || String(e)).split('\n').slice(0, 3).join(' | ')
    failures.push(`${area}/${name}: ${msg}`)
    console.log(`   ✗ ${area}/${name}: ${msg}`)
  }
}

const btn = (scope, name, exact = false) => scope.getByRole('button', { name: typeof name === 'string' && exact ? name : name instanceof RegExp ? name : new RegExp(name, 'i'), exact: exact && typeof name === 'string' }).first()
const navTab = (page, label) => page.locator('nav button:visible').filter({ hasText: new RegExp(`^\\d*\\s*${label}\\s*\\d*$`, 'i') }).last().click()
const text = (scope, t) => scope.getByText(t, { exact: typeof t === 'string' }).first()
const back = async (page) => { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(300) }
const sheet = (page) => page.getByRole('dialog').last()
// Coach Hub (v2.3): each old Coach Center tile now lives on a tab.
const COACH_TILE = { Practice: ['Practice', 'Practice plans'], 'Game Day': ['Match', 'Line-up builder'], 'Game Stats': ['Match', 'Track a game'], Intelligence: ['Insights', 'Intelligence'], Roster: ['Team', 'Roster'], Calendar: ['Team', 'Calendar'], Documents: ['Team', 'Forms'], Announcements: ['Team', 'Announcements'] }
const COACH_TRAIN = { Workouts: ['Practice', 'Workouts'], Nutrition: ['Practice', 'Nutrition'], Videos: ['Insights', 'Film room'], Documents: ['Team', 'Library'] }
async function coachCalendar(page) { await navTab(page, 'Team'); await settle(page, 300); await page.getByRole('button', { name: /^Calendar/ }).first().click(); await settle(page) }
async function coachChat(page) { await page.getByRole('button', { name: /^Team chat/ }).first().click(); await settle(page) }
async function openCoach(page, tile) {
  await fresh(page)
  const [t, row] = COACH_TILE[tile] || ['Today', tile]
  await navTab(page, t)
  await settle(page, 300)
  await page.getByRole('button', { name: new RegExp(`^${row}`) }).first().click()
  await settle(page)
}
async function openTrain(page, card) {
  await fresh(page)
  const coach = await page.locator('nav button:visible').filter({ hasText: /^Insights$/ }).count()
  if (coach && card) {
    const [t, row] = COACH_TRAIN[card]
    await navTab(page, t); await settle(page, 300)
    await page.getByRole('button', { name: new RegExp(`^${row}`) }).first().click(); await settle(page)
    return
  }
  await navTab(page, coach ? 'Practice' : 'Train')
  await settle(page, 300)
  if (card) { await page.getByRole('button', { name: new RegExp(`^${card}`) }).first().click(); await settle(page) }
}

// ── areas ───────────────────────────────────────────────────────────────────
const AREAS = {
  async auth(shot, A) {
    await step(A, 'loading-screen', async () => {
      const page = await phone()
      // Hold the app bundle so the index.html loading screen stays up.
      await page.route('**/src/main.jsx', () => {})
      await page.goto(URL0 + '/', { waitUntil: 'commit' })
      await page.waitForTimeout(2200)
      await shot(page, 'loading-screen', { settleMs: 0 })
      await page.context().close()
    })
    await step(A, 'sign-in', async () => {
      const page = await phone()
      await page.goto(URL0 + '/')
      await page.getByRole('button').first().waitFor({ timeout: 30000 })
      await shot(page, 'sign-in')
      await page.context().close()
    })
    await step(A, 'name-gate', async () => {
      const page = await phone()
      await signIn(page, 'newbie', { waitNav: false })
      await page.getByRole('textbox').first().waitFor({ timeout: 20000 })
      await shot(page, 'name-gate')
      await page.context().close()
    })
    await step(A, 'welcome-tour', async () => {
      const page = await phone({ tour: true })
      await signIn(page, 'player', { waitNav: false })
      await text(page, 'Skip the tour').waitFor({ timeout: 20000 })
      await shot(page, 'welcome-tour-player')
      await btn(page, 'Next', true).click()
      await shot(page, 'welcome-tour-step2')
      await page.context().close()
      const coach = await phone({ tour: true })
      await signIn(coach, 'coach', { waitNav: false })
      await text(coach, 'Skip the tour').waitFor({ timeout: 20000 })
      await shot(coach, 'welcome-tour-coach')
      await coach.context().close()
    })
    await step(A, 'intro', async () => {
      const page = await phone({ intro: true })
      await signIn(page, 'player', { waitNav: false })
      await page.locator('video').first().waitFor({ timeout: 20000 })
      // It must actually play (from the downloaded copy), not get skipped.
      await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.src.startsWith('blob:') && v.currentTime > 1 }, null, { timeout: 15000 })
      await shot(page, 'intro-video', { settleMs: 0 })
      await page.context().close()
    })
  },

  async home(shot, A) {
    await step(A, 'player-home', async () => {
      const page = await phone()
      await signIn(page, 'player')
      await text(page, 'Are you coming?').waitFor({ timeout: 15000 }).catch(() => {})
      await shot(page, 'player-today')
      await shot(page, 'player-today-full', { fullPage: true })
      await page.context().close()
    })
    await step(A, 'coach-home', async () => {
      const page = await phone()
      await signIn(page, 'coach')
      await shot(page, 'coach-home')
      await shot(page, 'coach-home-full', { fullPage: true })
      await page.context().close()
    })
    await step(A, 'statistician-home', async () => {
      const page = await phone()
      await signIn(page, 'stats')
      await shot(page, 'statistician-home')
      await page.context().close()
    })
    await step(A, 'admin-home', async () => {
      const page = await phone()
      await signIn(page, 'org')
      await shot(page, 'org-admin-home')
      await step(A, 'admin-settings', async () => {
        await page.getByRole('button', { name: /settings|profile|account/i }).first().click()
        await settle(page)
        await shot(page, 'org-admin-settings')
        await page.getByRole('button', { name: /^Manage$/ }).first().click()
        await shot(page, 'org-admin-manage-person')
      })
      await page.context().close()
    })
  },

  async calendar(shot, A) {
    const page = await phone()
    await signIn(page, 'coach')
    await coachCalendar(page)
    await step(A, 'month', async () => {
      await settle(page)
      await shot(page, 'schedule')
      const month = btn(page, /^Month$/)
      if (await month.count()) { await month.click(); await shot(page, 'month') }
      const up = btn(page, /^Upcoming$/)
      if (await up.count()) { await up.click(); await shot(page, 'upcoming') }
    })
    await step(A, 'event-detail', async () => {
      await page.getByText('Game vs Canyon View').first().click()
      await shot(page, 'event-detail-game')
      await shot(page, 'event-detail-game-full', { fullPage: true })
      await back(page)
      await page.getByText('Varsity Practice').first().click()
      await shot(page, 'event-detail-practice')
      await back(page)
    })
    await step(A, 'add-event', async () => {
      await page.getByRole('button', { name: /Add/ }).first().click()
      await page.getByPlaceholder('Event title').waitFor({ timeout: 8000 })
      await shot(page, 'add-event')
      await back(page)
    })
    await page.context().close()
    await step(A, 'player-schedule', async () => {
      const p = await phone()
      await signIn(p, 'player')
      await navTab(p, 'Schedule')
      await shot(p, 'player-schedule')
      await p.getByText('Game vs Canyon View').first().click()
      await shot(p, 'player-event-detail')
      await p.context().close()
    })
  },

  async train(shot, A) {
    const page = await phone()
    await signIn(page, 'coach')
    await step(A, 'hub', async () => { await openTrain(page); await shot(page, 'train-hub') })
    // Practice plans / programs / drills live in Coach Center → Practice.
    await step(A, 'practice-home', async () => { await openCoach(page, 'Practice'); await shot(page, 'practice-home') })
    const lib = (i) => page.getByRole('button', { name: /^Library$/ }).nth(i)
    await step(A, 'plans', async () => {
      await lib(1).click(); await shot(page, 'practice-plans')
      await page.getByText('Monday: Possession & Press').first().click(); await shot(page, 'plan-detail')
      await shot(page, 'plan-detail-full', { fullPage: true })
    })
    await step(A, 'programs', async () => {
      await openCoach(page, 'Practice'); await lib(2).click(); await shot(page, 'programs')
      await page.getByText('Winter Break Program').first().click(); await shot(page, 'program-days')
      await page.getByText('Day 1 — Possession').first().click().catch(() => {})
      await shot(page, 'program-day')
    })
    await step(A, 'drills', async () => {
      await openCoach(page, 'Practice'); await lib(0).click(); await shot(page, 'drill-library')
      await page.getByText('Rondo 5v2').first().click(); await shot(page, 'drill-detail')
      await shot(page, 'drill-detail-full', { fullPage: true })
    })
    await step(A, 'videos', async () => {
      await openTrain(page, 'Videos'); await shot(page, 'videos')
      await page.getByText('Mesa Ridge: Full Match Film').first().click().catch(() => {})
      await shot(page, 'video-open')
    })
    await step(A, 'documents', async () => { await openTrain(page, 'Documents'); await shot(page, 'documents-library') })
    await step(A, 'gym', async () => {
      await openTrain(page, 'Workouts'); await shot(page, 'workouts')
      await btn(page, 'Team Workouts').click().catch(() => {}); await shot(page, 'team-workouts')
      await page.getByText('In-Season Strength A').first().click(); await shot(page, 'workout-detail')
      await btn(page, 'Log this workout').click(); await shot(page, 'log-workout-sheet')
      await back(page)
    })
    await step(A, 'coach-lift-logs', async () => {
      await openTrain(page, 'Workouts')
      await btn(page, "Players' lift logs").click(); await shot(page, 'players-lift-logs')
      await page.getByText('Will Osborne').first().click(); await shot(page, 'player-lift-log-coach-view')
      await back(page)
    })
    await page.context().close()

    const p = await phone()
    await signIn(p, 'player')
    await step(A, 'player-train-hub', async () => { await openTrain(p); await shot(p, 'player-train-hub') })
    await step(A, 'athlete-os', async () => {
      await openTrain(p); await shot(p, 'athlete-os-empty', { fullPage: true })
      await btn(p, 'Add entry').click()
      await p.getByRole('button', { name: '4', exact: true }).first().click()
      await p.getByRole('button', { name: '2', exact: true }).nth(1).click()
      await p.getByLabel(/^Sleep/).fill('7.5')
      await p.getByLabel(/^Session length/).fill('75')
      await p.getByLabel(/^Session effort/).fill('7')
      await shot(p, 'athlete-os-entry', { fullPage: true })
      await btn(p, 'Save entry').click(); await settle(p)
      await shot(p, 'athlete-os-saved', { fullPage: true })
    })
    await step(A, 'player-lift-log', async () => {
      await openTrain(p, 'Workouts'); await shot(p, 'player-workouts')
      await btn(p, /My lift log/).click(); await shot(p, 'my-lift-log')
      await back(p)
    })
    await step(A, 'nutrition', async () => {
      await openTrain(p, 'Nutrition'); await shot(p, 'nutrition-today')
      await shot(p, 'nutrition-today-full', { fullPage: true })
      const r = p.getByText('Veggie Egg-White Scramble').first()
      await r.scrollIntoViewIfNeeded(); await p.mouse.wheel(0, -120); await shot(p, 'recipes')
      await p.getByText(/How to make it/).first().click(); await r.scrollIntoViewIfNeeded(); await shot(p, 'recipe-detail')
      await fresh(p); await navTab(p, 'Train'); await p.getByRole('button', { name: /^Nutrition/ }).first().click(); await settle(p)
      await btn(p, /Log food/).click(); await shot(p, 'log-food')
    })
    await step(A, 'player-plan', async () => {
      await fresh(p); await navTab(p, 'Schedule'); await settle(p, 300)
      await p.getByText('Varsity Practice').first().click(); await shot(p, 'player-practice-plan')
    })
    await p.context().close()
  },

  async chat(shot, A) {
    const page = await phone()
    await signIn(page, 'player')
    await navTab(page, 'Team')
    await step(A, 'list', async () => { await shot(page, 'channels') })
    await step(A, 'team-channel', async () => {
      await page.locator('main').getByText('Team', { exact: true }).first().click(); await shot(page, 'team-channel')
    })
    await step(A, 'poll', async () => {
      await page.getByText('Team dinner before the tournament?').first().scrollIntoViewIfNeeded()
      await shot(page, 'poll')
    })
    await step(A, 'long-press', async () => {
      const m = page.getByText('Black at home under the lights. Whites for Saturday.').first()
      await m.scrollIntoViewIfNeeded()
      const box = await m.boundingBox()
      await page.mouse.move(box.x + 20, box.y + 8); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up()
      await shot(page, 'message-menu')
      await back(page)
    })
    await step(A, 'captains', async () => {
      await fresh(page); await navTab(page, 'Team'); await settle(page, 300)
      await text(page, 'Captains').click(); await shot(page, 'group-channel')
    })
    await step(A, 'dm', async () => {
      await fresh(page); await navTab(page, 'Team'); await settle(page, 300)
      await page.getByText(/Ryan Whitfield|Coach/).first().click(); await shot(page, 'dm-thread')
    })
    await page.context().close()
    await step(A, 'coach-inbox', async () => {
      const c = await phone()
      await signIn(c, 'coach'); await coachChat(c); await shot(c, 'coach-chat-list')
      await c.getByText('Cruz Wie').first().click().catch(() => {}); await shot(c, 'coach-dm')
      await c.context().close()
    })
  },

  async coach(shot, A) {
    const page = await phone()
    await signIn(page, 'coach')
    // Coach Hub tabs (v2.3).
    await step(A, 'today', async () => { await shot(page, 'coach-today'); await shot(page, 'coach-today-full', { fullPage: true }) })
    for (const t of ['Practice', 'Match', 'Insights', 'Team']) await step(A, `tab-${t}`, async () => { await navTab(page, t); await settle(page, 300); await shot(page, `coach-${t.toLowerCase()}`) })
    await step(A, 'ball-work-coach', async () => {
      await navTab(page, 'Practice'); await settle(page, 300); await page.getByText('Ball work', { exact: true }).first().click(); await settle(page, 600); await shot(page, 'coach-ball-work')
      await page.getByRole('button', { name: 'Add drill' }).click(); await settle(page, 300); await shot(page, 'coach-ball-work-add')
      await page.getByRole('button', { name: 'Close' }).first().click()
      await back(page)
    })
    await step(A, 'practice-session', async () => {
      await navTab(page, 'Practice'); await settle(page, 300); await shot(page, 'coach-practice-full', { fullPage: true })
      const blk = page.locator('main button').filter({ hasText: /minutes$/ }).first()
      if (await blk.count()) { await blk.click(); await settle(page, 200); await shot(page, 'coach-block'); await page.getByRole('button', { name: 'Close' }).first().click() }
      const fm = page.getByRole('button', { name: /Field mode/ })
      if (await fm.count()) { await fm.click(); await settle(page, 200); await shot(page, 'coach-field-mode'); await page.getByRole('button', { name: 'Done' }).click() }
    })
    await step(A, 'insights-detail', async () => {
      await navTab(page, 'Insights'); await settle(page, 600); await shot(page, 'coach-insights-full', { fullPage: true })
      const m = page.locator('main button').filter({ hasText: 'Shots on target' }).first()
      if (await m.count()) { await m.click(); await settle(page, 200); await shot(page, 'coach-insight-formula'); await page.getByRole('button', { name: 'Close' }).first().click() }
      await page.getByText('Player files', { exact: true }).first().click(); await settle(page, 300); await shot(page, 'coach-player-files')
      await page.locator('main li button').first().click(); await settle(page, 400); await shot(page, 'coach-player-file')
      await page.getByLabel('Focus').fill('Scan before receiving'); await page.getByRole('button', { name: 'Save draft' }).click(); await settle(page, 500)
      await page.getByRole('button', { name: 'Publish…' }).first().click(); await settle(page, 200); await shot(page, 'coach-publish-confirm')
      await page.getByRole('button', { name: 'Publish', exact: true }).click(); await settle(page, 500)
      await shot(page, 'coach-player-file-full', { fullPage: true })
      await page.getByRole('button', { name: 'Close' }).first().click()
      await page.getByRole('button', { name: /Insights/ }).first().click(); await settle(page, 300)
      await page.getByText('Film notes', { exact: true }).first().click(); await settle(page, 300)
      await page.getByLabel('Match minute').fill('34'); await page.getByLabel('Topic').fill('Press trigger on their 6'); await page.getByLabel('Coaching cue').fill('Curve the run, cut the pass back')
      await page.getByRole('button', { name: 'Add note' }).click(); await settle(page, 500); await shot(page, 'coach-film-notes')
      await page.getByRole('button', { name: /Insights/ }).first().click()
    })
    for (const w of [320, 430, 1280]) await step(A, `widths-${w}`, async () => {
      const p2 = await phone({ width: w }); await signIn(p2, 'coach')
      await shot(p2, `coach-today-${w}`)
      for (const t of ['Practice', 'Insights']) { await navTab(p2, t); await settle(p2, 500); await shot(p2, `coach-${t.toLowerCase()}-${w}`) }
      await p2.context().close()
    })
    await step(A, 'roster', async () => { await openCoach(page, 'Roster'); await shot(page, 'roster'); await shot(page, 'roster-full', { fullPage: true }) })
    await step(A, 'invites', async () => {
      const inv = page.getByText(/Invite links?|Invites/).first()
      await inv.scrollIntoViewIfNeeded(); await shot(page, 'invites')
    })
    await step(A, 'groups', async () => {
      await openCoach(page, 'Calendar')
      await btn(page, /More/).click(); await text(page, 'Groups').click(); await shot(page, 'groups')
      await back(page)
    })
    await step(A, 'documents', async () => {
      await openCoach(page, 'Documents'); await shot(page, 'documents')
      await page.getByText('Team Handbook 2026–27').first().click(); await shot(page, 'signatures')
    })
    await step(A, 'announcements', async () => { await openCoach(page, 'Announcements'); await shot(page, 'announcements') })
    await step(A, 'game-day', async () => { await openCoach(page, 'Game Day'); await shot(page, 'game-day') })
    await page.context().close()
    await step(A, 'player-sign', async () => {
      const p = await phone()
      await signIn(p, 'player')
      const d = p.getByText('Holiday Tournament Travel Form').first()
      await d.scrollIntoViewIfNeeded(); await d.click(); await shot(p, 'player-sign-document')
      await p.context().close()
    })
  },

  async games(shot, A) {
    const page = await phone()
    await signIn(page, 'coach')
    await step(A, 'list', async () => { await openCoach(page, 'Game Stats'); await shot(page, 'games-list') })
    await step(A, 'summary', async () => {
      await page.getByText(/Mesa Ridge/).first().click()
      await shot(page, 'summary-facts'); await shot(page, 'summary-facts-full', { fullPage: true })
      for (const t of ['Stats', 'Lineup', 'Players']) { await page.getByRole('tab', { name: t, exact: true }).first().click(); await shot(page, `summary-${t.toLowerCase()}`); await shot(page, `summary-${t.toLowerCase()}-full`, { fullPage: true }) }
    })
    await step(A, 'share', async () => {
      await btn(page, 'Share & export').click(); await shot(page, 'share-export-sheet')
      await back(page)
    })
    await step(A, 'season', async () => {
      await openCoach(page, 'Game Stats')
      await page.getByRole('tab', { name: 'Season', exact: true }).first().click(); await shot(page, 'season')
      for (const t of ['Team', 'Attack', 'Passing', 'Line-ups']) { await btn(page, `^${t}$`).click().catch(() => {}); await shot(page, `season-${t.toLowerCase()}`) }
    })
    await step(A, 'tracker', async () => {
      await openCoach(page, 'Game Stats')
      await page.getByRole('tab', { name: 'Games', exact: true }).first().click().catch(() => {})
      await page.getByText(/Canyon View/).first().click()
      await settle(page, 600)
      await btn(page, /Open live tracker/).click()
      await page.locator('[data-no-reload]').first().waitFor({ timeout: 10000 })
      const take = btn(page, /^Take over tracking$/)
      if (await take.isVisible().catch(() => false)) {
        await shot(page, 'tracker-someone-else-tracking')
        page.__acceptDialogs = true
        await take.click(); await page.waitForTimeout(1500)
        page.__acceptDialogs = false
      }
      await shot(page, 'live-tracker')
    })
    await page.context().close()
    await step(A, 'tactics', async () => {
      const p = await phone()
      await signIn(p, 'coach')
      await openCoach(p, 'Practice')
      await p.getByRole('button', { name: /^Library$/ }).nth(0).click()
      await p.getByRole('button', { name: /^Edit Rondo 5v2/ }).first().click()
      await btn(p, /Edit board|Build on the board/).click()
      await p.waitForTimeout(800)
      await shot(p, 'tactics-board')
      await p.context().close()
    })
  },

  async settings(shot, A) {
    const page = await phone({ version: 'shots-newer-build' })
    await signIn(page, 'player')
    await step(A, 'update-banner', async () => { await page.getByText(/update|new version/i).first().waitFor({ timeout: 10000 }); await shot(page, 'update-banner') })
    await step(A, 'settings', async () => {
      await page.getByRole('button', { name: /settings|profile|account/i }).first().click()
      await shot(page, 'settings'); await shot(page, 'settings-full', { fullPage: true })
    })
    await page.context().close()
    await step(A, 'coach-settings', async () => {
      const c = await phone()
      await signIn(c, 'coach')
      await c.getByRole('button', { name: /settings|profile|account/i }).first().click()
      await shot(c, 'coach-settings')
      await c.context().close()
    })
  },

  async public(shot, A) {
    const page = await phone()
    await step(A, 'season', async () => {
      await page.goto(URL0 + '/live/t/brophyvarsity2627')
      await page.getByText(/Brophy/).first().waitFor({ timeout: 20000 })
      await shot(page, 'season-overview'); await shot(page, 'season-overview-full', { fullPage: true })
      await btn(page, '^Schedule$').click(); await shot(page, 'season-schedule')
      await btn(page, '^Stats$').click(); await shot(page, 'season-stats'); await shot(page, 'season-stats-full', { fullPage: true })
    })
    await step(A, 'gamecast-final', async () => {
      await page.goto(URL0 + '/live/mesaridge3x1final')
      await page.getByText(/Mesa Ridge/).first().waitFor({ timeout: 20000 })
      await shot(page, 'gamecast-summary'); await shot(page, 'gamecast-summary-full', { fullPage: true })
      await btn(page, '^Stats$').click(); await shot(page, 'gamecast-stats')
      await btn(page, '^Play-by-play$').click(); await shot(page, 'gamecast-play-by-play')
    })
    await step(A, 'gamecast-live', async () => {
      await page.goto(URL0 + '/live/canyonviewlive')
      await page.getByText(/Canyon View/).first().waitFor({ timeout: 20000 })
      await shot(page, 'gamecast-live')
    })
    await page.context().close()
  },

  // Player Hub (v2.2): the five player tabs, the jersey profile and the
  // check-in, at the narrowest, common and widest phone widths.
  async hub(shot, A) {
    const focus = (page) => page.evaluate((uid) => localStorage.setItem(`brophy:athlete:v1:${encodeURIComponent(uid)}:plan`, JSON.stringify({ name: 'Start every league game', date: '2027-02-20', weekly: 3, target: 8, notes: [{ id: 'n1', title: 'Scan before you receive', body: 'Two looks over the shoulder before the ball arrives.', tags: '', pin: true, updated: '2026-12-20' }] })), PLAYER_UID)
    for (const width of [390, 320, 430]) {
      const tag = width === 390 ? '' : `-${width}`
      const page = await phone({ width })
      await signIn(page, 'player')
      await focus(page); await fresh(page)
      await step(A, `home${tag}`, async () => { await text(page, 'Up next').waitFor({ timeout: 15000 }).catch(() => {}); await shot(page, `home${tag}`); if (!tag) await shot(page, 'home-full', { fullPage: true }) })
      await step(A, `performance${tag}`, async () => { await navTab(page, 'Performance'); await settle(page, 600); await shot(page, `performance${tag}`); if (!tag) await shot(page, 'performance-full', { fullPage: true }) })
      await step(A, `profile${tag}`, async () => { await page.getByRole('button', { name: 'Open player profile' }).click(); await settle(page, 600); await shot(page, `profile${tag}`); if (!tag) { await sheet(page).getByRole('button', { name: 'Previous 5' }).click(); await shot(page, 'profile-previous5') } await back(page) })
      if (tag) { await page.context().close(); continue }
      await step(A, 'train', async () => { await navTab(page, 'Train'); await settle(page, 600); await shot(page, 'train'); await shot(page, 'train-full', { fullPage: true }) })
      await step(A, 'ball-work', async () => {
        await page.getByRole('button', { name: /Ball work/ }).first().click(); await settle(page, 600); await shot(page, 'ball-work'); await shot(page, 'ball-work-full', { fullPage: true })
        await page.getByRole('button', { name: /^Wall Pass Combinations/ }).click(); await settle(page, 300); await shot(page, 'ball-work-coach-drill'); await page.getByRole('button', { name: 'Close' }).first().click()
        await page.getByRole('button', { name: /^Toe taps/ }).click(); await settle(page, 300); await shot(page, 'ball-work-drill'); await page.getByRole('button', { name: 'Close' }).first().click()
        await page.getByRole('button', { name: 'Start session' }).click(); await settle(page, 300); await shot(page, 'ball-work-session'); await page.getByRole('button', { name: 'Done' }).click()
        await back(page)
      })
      await step(A, 'team', async () => { await navTab(page, 'Team'); await settle(page, 400); await shot(page, 'team-room'); await shot(page, 'team-room-full', { fullPage: true }) })
      await step(A, 'team-film', async () => { await page.getByRole('button', { name: /Film room/ }).first().click(); await settle(page, 400); await shot(page, 'team-film') })
      await step(A, 'checkin', async () => { await navTab(page, 'Home'); await settle(page, 300); await text(page, 'Wellness check-in').scrollIntoViewIfNeeded(); await shot(page, 'checkin') })
      await page.context().close()
    }
  },

  async empty(shot, A) {
    // JV A has no events, plans, games or chat: the coach switches to it.
    const page = await phone({ team: 'jva' })
    await signIn(page, 'coach')
    await step(A, 'home', async () => { await shot(page, 'empty-coach-home') })
    await step(A, 'schedule', async () => { await coachCalendar(page); await shot(page, 'empty-schedule') })
    await step(A, 'chat', async () => { await coachChat(page); await shot(page, 'empty-chat'); await text(page, 'Team').click().catch(() => {}); await shot(page, 'empty-team-channel') })
    await step(A, 'stats', async () => { await openCoach(page, 'Game Stats'); await shot(page, 'empty-game-stats') })
    await step(A, 'practice', async () => { await openCoach(page, 'Practice'); await page.getByRole('button', { name: /^Library$/ }).nth(1).click(); await shot(page, 'empty-practices') })
    await step(A, 'announcements', async () => { await openCoach(page, 'Announcements'); await shot(page, 'empty-announcements') })
    await page.context().close()
  },
}

// ── run ─────────────────────────────────────────────────────────────────────
if (args.includes('--list')) { console.log(Object.keys(AREAS).join('\n')); process.exit(0) }
const areas = only ? only.filter((a) => AREAS[a]) : Object.keys(AREAS)
if (only) for (const a of only) if (!AREAS[a]) console.log(`unknown area "${a}" (known: ${Object.keys(AREAS).join(', ')})`)

// Public pages are served at /live/... in production (firebase.json
// rewrites); Vite needs the same rewrite to live.html.
const liveRewrite = {
  name: 'shots-live-rewrite',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => { if (/^\/live(\/|$)/.test(req.url || '')) req.url = '/live.html'; next() })
  },
  // The public page (src/live/main.jsx) always talks to the production
  // project. For the tour only, point it at the emulator (never the real one).
  transform(code, id) {
    if (!id.replace(/\\/g, '/').endsWith('/src/live/main.jsx')) return null
    const out = code
      .replace('projectId: "brophy-soccer-app"', 'projectId: "demo-brophy"')
      .replace('const db = getFirestore(app);', 'const db = getFirestore(app); connectFirestoreEmulator(db, "127.0.0.1", 8080);')
      .replace('import { getFirestore,', 'import { connectFirestoreEmulator, getFirestore,')
    if (!out.includes('connectFirestoreEmulator(db') || !out.includes('import { connectFirestoreEmulator') || out.includes('"brophy-soccer-app"')) {
      throw new Error('shots: could not point src/live/main.jsx at the emulator — update the transform in e2e/shots.mjs')
    }
    return { code: out, map: null }
  },
}
const server = await createServer({ mode: 'e2e', server: { port: PORT, strictPort: true, host: '127.0.0.1' }, logLevel: 'error', plugins: [liveRewrite] })
let code = 0
try {
  const s = await seed()
  TODAY = s.today
  PLAYER_UID = s.uid.player
  console.log(`seeded ${s.docCount} docs (today ${TODAY})`)
  await server.listen()
  browser = await chromium.launch()
  for (const area of areas) {
    console.log(`▶ ${area}`)
    rmSync(join(OUT, area), { recursive: true, force: true })
    mkdirSync(join(OUT, area), { recursive: true })
    const shot = areaShooter(area)
    try { await AREAS[area](shot, area) } catch (e) { failures.push(`${area}: ${e.message.split('\n')[0]}`); console.log(`   ✗ ${area}: ${e.message.split('\n')[0]}`) }
  }
} catch (e) {
  code = 1
  console.error('shots setup failed:', e)
} finally {
  await browser?.close()
  await server.close()
}
console.log(`\n${written.length} screenshots written:`)
for (const f of written) console.log('  ' + f)
if (failures.length) { console.log(`\n${failures.length} screen(s) failed:`); for (const f of failures) console.log('  ✗ ' + f) }
process.exit(code)
