// Seed data for the screenshot tour (e2e/shots.mjs). Emulators only
// (demo- project id) — never touches the real project. Everything here is
// made up for screenshots: fake accounts, fake games, fake messages. Player
// names come from the coach's roster sheet already in the app
// (src/data/rosterPositions.js) so jersey numbers and positions line up; no
// photos anywhere (initials only).
import { Timestamp, doc, writeBatch } from 'firebase/firestore'
import { makeEnv } from '../test/rules/helpers.js'
import { teamDateKey, zonedDate } from '../src/lib/dates.js'
import { formationSlots, assignStarters } from '../src/lib/formations.js'
import { buildPublicGame, publicGameSummary } from '../src/lib/gamecast.js'
import { JERSEY_NUMBERS } from '../src/data/rosterPositions.js'
import { workoutSeedDocs } from '../src/data/workoutSeed.js'
import { liftSeedDocs } from '../src/data/liftSeed.js'
import { recipeSeedDocs } from '../src/data/recipeSeed.js'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1'
export const PASSWORD = 'shots-password'
export const T = 'varsity'
export const OTHER = 'jva'

const post = async (url, body, admin = false) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(admin ? { authorization: 'Bearer owner' } : {}) }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${url} → ${r.status} ${await r.text()}`)
  return r.json()
}
async function account(email) {
  const { localId } = await post(`${AUTH}/accounts:signUp?key=fake`, { email, password: PASSWORD, returnSecureToken: true })
  await post(`${AUTH}/projects/demo-brophy/accounts:update`, { localId, emailVerified: true }, true)
  return localId
}
async function clearAuth() {
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-brophy/accounts', { method: 'DELETE' })
}

// Deterministic randomness so every run looks the same.
let seedN = 20261220
const rnd = () => { seedN = (seedN * 1103515245 + 12345) % 2147483648; return seedN / 2147483648 }
const pick = (a) => a[Math.floor(rnd() * a.length)]
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1))

const DAY = 86400000
const today = teamDateKey()
const dayKey = (offset) => teamDateKey(new Date(Date.now() + offset * DAY))
const ts = (ms) => Timestamp.fromMillis(ms)
const at = (date, time) => zonedDate(date, time)
const initialsOf = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

// Roster: [name, position]. Joey Fritz is the player account that signs in.
const ROSTER = [
  ['Brannen Marks', 'GK'], ['Franco Coury', 'GK'],
  ['Austin Schenk', 'DEF'], ['Gavin Hamilton', 'DEF'], ['Alex Swiergol', 'DEF'], ['Cruz Wie', 'DEF'], ['Miguel Suady', 'DEF'],
  ['Shubhan Kulkarni', 'MID'], ['Will Osborne', 'MID'], ['Kellen Choi', 'MID'], ['Hugh Healy', 'MID'], ['Brody Haegen', 'MID'],
  ['Joey Fritz', 'FWD'], ['Conor Byers', 'FWD'], ['Jackson Ducusin', 'FWD'], ['Emilio Coker', 'FWD'],
]
export const ACCOUNTS = {
  org: { email: 'org@shots.test', name: 'Marcus Delgado' },
  coach: { email: 'coach@shots.test', name: 'Ryan Whitfield' },
  stats: { email: 'stats@shots.test', name: 'Dana Ortiz' },
  player: { email: 'player@shots.test', name: 'Joey Fritz' },
  newbie: { email: 'newbie@shots.test', name: 'newbie' },
}

export async function seed() {
  const env = await makeEnv()
  await env.clearFirestore()
  await clearAuth()
  const uid = {}
  for (const [k, a] of Object.entries(ACCOUNTS)) uid[k] = await account(a.email)

  // Player ids by name (the signed-in player keeps their auth uid).
  const P = {}
  ROSTER.forEach(([name], i) => { P[name] = name === 'Joey Fritz' ? uid.player : `p${String(i + 1).padStart(2, '0')}` })
  const pos = Object.fromEntries(ROSTER.map(([n, p]) => [P[n], p]))
  const nameOf = Object.fromEntries(ROSTER.map(([n]) => [P[n], n]))
  const num = (id) => JERSEY_NUMBERS.varsity[nameOf[id]] || ''
  const players = ROSTER.map(([n]) => P[n])
  const emailOf = (name) => (name === 'Joey Fritz' ? ACCOUNTS.player.email : `${name.split(' ')[0][0].toLowerCase()}${name.split(' ').slice(-1)[0].toLowerCase()}27@shots.test`)

  const docs = [] // [path, data]
  const put = (path, data) => docs.push([path, data])
  const now = Date.now()

  // ── Users ──
  const base = { teamIds: [T], primaryTeamId: T, notifPrefs: {} }
  put(`users/${uid.org}`, { name: ACCOUNTS.org.name, email: ACCOUNTS.org.email, role: 'orgAdmin', teamIds: ['jvb', 'jva', 'varsity'], primaryTeamId: T, initials: 'MD' })
  put(`users/${uid.coach}`, { ...base, teamIds: [T, OTHER], name: ACCOUNTS.coach.name, email: ACCOUNTS.coach.email, role: 'admin', initials: 'RW' })
  put(`users/${uid.stats}`, { ...base, name: ACCOUNTS.stats.name, email: ACCOUNTS.stats.email, role: 'statistician', initials: 'DO' })
  put(`users/${uid.newbie}`, { ...base, name: 'newbie', email: ACCOUNTS.newbie.email, role: 'player', initials: 'NE' })
  for (const [name, p] of ROSTER) {
    const id = P[name]
    const email = emailOf(name)
    put(`users/${id}`, { ...base, name, email, role: 'player', initials: initialsOf(name), position: p })
  }
  // A JV A coach + two JV A players (the other team, for the team switcher).
  put('users/jva-coach', { teamIds: [OTHER], primaryTeamId: OTHER, name: 'Luis Navarro', email: 'lnavarro@shots.test', role: 'admin', initials: 'LN' })
  put('users/jva-p1', { teamIds: [OTHER], primaryTeamId: OTHER, name: 'Sam Patel', email: 'spatel28@shots.test', role: 'player', initials: 'SP' })
  put('users/jva-p2', { teamIds: [OTHER], primaryTeamId: OTHER, name: 'Nick Romero', email: 'nromero28@shots.test', role: 'player', initials: 'NR' })

  // ── Teams + app config ──
  put('teams/varsity', { name: 'Brophy Varsity', shortName: 'Varsity', level: 'Varsity', coachUids: [uid.coach], wellnessNudgeHour: 8, createdAt: ts(now - 90 * DAY) })
  put('teams/jva', { name: 'Brophy JVA', shortName: 'JVA', level: 'JV A', coachUids: [uid.coach, 'jva-coach'], wellnessNudgeHour: 8, createdAt: ts(now - 90 * DAY) })
  put('teams/jvb', { name: 'Brophy JVB', shortName: 'JVB', level: 'JV B', coachUids: [], wellnessNudgeHour: 8, createdAt: ts(now - 90 * DAY) })
  put(`appConfig/rosterPositions_${T}`, { byUid: pos, updatedByName: ACCOUNTS.coach.name })
  put(`appConfig/statKeepers_${T}`, { uids: [uid.stats], roster: Object.fromEntries(players.map((id) => [id, { name: nameOf[id], initials: initialsOf(nameOf[id]) }])), updatedByName: ACCOUNTS.coach.name, updatedAt: new Date(now - 5 * DAY).toISOString() })

  // ── Invites ──
  const inv = (email, role, teamId, d) => put(`invitedEmails/${email}`, { email, role, teamId, addedBy: ACCOUNTS.coach.name, addedAt: ts(now - d * DAY) })
  inv(ACCOUNTS.coach.email, 'admin', T, 60)
  inv(ACCOUNTS.stats.email, 'statistician', T, 30)
  inv(ACCOUNTS.newbie.email, 'player', T, 1)
  for (const [name] of ROSTER) inv(emailOf(name), 'player', T, 50)
  for (const e of ['bjaitehkabba27@shots.test', 'npqoshlli28@shots.test', 'ldipasquale28@shots.test']) inv(e, 'player', T, 3) // pending
  put('inviteLinks/k7m2xq9vbn4rtp8w', { teamId: T, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, code: 'k7m2xq9vbn4rtp8w', createdAt: ts(now - 4 * DAY), expiresAt: ts(now + 10 * DAY), maxUses: 25, uses: 6 })
  put('inviteLinks/h3j9ccw2fz6yae5u', { teamId: T, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, code: 'h3j9ccw2fz6yae5u', createdAt: ts(now - 20 * DAY), expiresAt: null, maxUses: null, uses: 14 })

  // ── Groups ──
  const groups = {
    gk: { name: 'Goalkeepers', memberUids: [P['Brannen Marks'], P['Franco Coury']] },
    cap: { name: 'Captains', memberUids: [P['Will Osborne'], P['Austin Schenk'], uid.player] },
    back: { name: 'Back line', memberUids: ROSTER.filter(([, p]) => p === 'DEF').map(([n]) => P[n]) },
    sen: { name: 'Seniors', memberUids: [P['Will Osborne'], P['Austin Schenk'], P['Kellen Choi'], P['Conor Byers'], uid.player, P['Brannen Marks']] },
  }
  for (const [id, g] of Object.entries(groups)) put(`groups/${id}`, { teamId: T, ...g, createdBy: ACCOUNTS.coach.name, createdAt: ts(now - 40 * DAY) })
  const keysFor = (gids) => [...new Set(gids.flatMap((g) => groups[g].memberUids.map((u) => `uid:${u}`)))]

  // ── Drills ──
  const board = (variant) => ({
    field: 'half', lengthYd: 57.5, widthYd: 75,
    tokens: [
      { id: 't1', kind: 'focus', x: 0.3, y: 0.7, label: '6' }, { id: 't2', kind: 'focus', x: 0.55, y: 0.55, label: '8' },
      { id: 't3', kind: 'focus', x: 0.75, y: 0.35, label: '9' }, { id: 't4', kind: 'opp', x: 0.5, y: 0.45, label: '' },
      { id: 't5', kind: 'opp', x: 0.65, y: 0.25, label: '' }, { id: 't6', kind: 'gk', x: 0.5, y: 0.06, label: 'GK' },
      { id: 't7', kind: 'ball', x: 0.32, y: 0.68, label: '' }, { id: 't8', kind: 'cone', x: 0.2, y: 0.5, label: '' },
      { id: 't9', kind: 'cone', x: 0.8, y: 0.5, label: '' }, { id: 't10', kind: 'goal', x: 0.5, y: 0.02, label: '' },
    ],
    arrows: [
      { id: 'a1', kind: 'pass', from: { x: 0.3, y: 0.7 }, to: { x: 0.55, y: 0.55 } },
      { id: 'a2', kind: variant ? 'dribble' : 'run', from: { x: 0.75, y: 0.35 }, to: { x: 0.6, y: 0.15 } },
      { id: 'a3', kind: 'shot', from: { x: 0.6, y: 0.15 }, to: { x: 0.5, y: 0.03 } },
    ],
    zones: [{ id: 'z1', shape: 'rect', x: 0.2, y: 0.3, w: 0.6, h: 0.4 }],
  })
  const DRILLS = [
    ['rondo', 'Rondo 5v2', 'Warm up games', '12', 'Two-touch rondo in a 12×12 grid. Defenders swap on an interception or after 10 passes.', ['Body shape open', 'Pass to the far foot', 'Move after you pass']],
    ['passpat', 'Y-Passing Pattern', 'Passing patterns', '15', 'Y-shaped pattern: play in, set back, switch out wide, run on.', ['Check away first', 'Weight of pass', 'Call for it']],
    ['finish', 'Combination Play to Finish', 'Passing patterns to finish', '20', 'Wall pass at the top of the box, third-man run, finish first time.', ['Time the run', 'Low and hard to the far post']],
    ['press', '6v4 Counter-Press', 'Pressing when losing the ball', '18', 'Lose it, win it back inside 5 seconds. Points for regains in the zone.', ['Nearest player presses', 'Cut passing lanes', 'Hunt in packs']],
    ['build', 'Building Out of the Back', 'Playing from back', '20', 'GK + back four vs three pressers: play through the lines to a target midfielder.', ['Split the CBs wide', 'Fullbacks high', 'Bounce passes']],
    ['switch', 'Switch the Point of Attack', 'Switching the point of attack', '15', 'Overload one side, then switch in two passes or fewer to the free wide player.', ['Scan before you receive', 'Diagonal balls']],
    ['cross', 'Crossing & Finishing Waves', 'Crossing', '15', 'Wide player beats a mannequin and crosses; three runners attack near, far and penalty spot.', ['Near post, far post, cut back']],
    ['setp', 'Corner Kick Routines', 'Set pieces', '10', 'Three corner routines: near-post flick, back-post overload, short corner.', ['Run on the call', 'Block the zonal marker']],
    ['poss', 'Possession 7v7+3', 'Possession in the middle third', '20', 'Three neutrals play with whoever has the ball. 8 passes = a point.', ['Width and depth', 'Third-man combinations']],
    ['shape', 'Getting Into Shape: 4-3-3', 'Getting into shapes', '15', 'Walk-through of our 4-3-3 in and out of possession.', ['Compact', 'Shift as one']],
  ]
  DRILLS.forEach(([id, name, cat, dur, desc, cues], i) => put(`drillLibrary/${id}`, {
    name, cat, dur, desc, kind: 'drill', tags: [cat.split(' ')[0]], players: '12–16', equipment: 'Cones, bibs, balls',
    setup: { grid: '30×20 yd', teams: '2 teams', lengthYd: 30, widthYd: 20, cones: 8, balls: 10, goals: i % 2 ? 2 : 1, mannequins: 0, equipment: ['Cones', 'Bibs', 'Balls'] },
    howTo: desc, objectives: cues.slice(0, 2), cues, info: '', videoUrl: '', photos: [],
    diagramData: i < 6 ? board(i % 2) : null,
    createdAt: ts(now - (30 - i) * DAY), createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name,
  }))
  // A solo technique drill, picked for players' Ball work.
  put('drillLibrary/wallcombo', {
    name: 'Wall Pass Combinations', cat: 'Technique Drills', dur: '10', kind: 'drill', tags: ['Technique'], players: '1–2', equipment: 'Ball, wall',
    howTo: 'Two-touch off the wall: control across your body, pass with the other foot.\nThen one-touch, alternating feet.\nFinish with 20 passes weak foot only.',
    desc: 'Solo passing and first-touch work against a wall.', objectives: ['Clean first touch', 'Both feet'], cues: ['Open hips before the ball arrives', 'Lock the ankle'], info: '', videoUrl: '', photos: [],
    createdAt: ts(now - 3 * DAY), createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name,
  })
  put(`skillDrills/${T}_wallcombo`, { teamId: T, drillId: 'wallcombo', note: '3 rounds, weak foot last', createdAt: ts(now - 2 * DAY), createdBy: uid.coach, createdByName: ACCOUNTS.coach.name })
  const blk = (id, phase, notes = '') => { const d = DRILLS.find((x) => x[0] === id); return { drillId: id, name: d[1], cat: d[2], dur: d[3], phase, notes } }

  // ── Practice plans ──
  const plan = (id, name, published, blocks, d, extra = {}) => put(`practices/${id}`, { teamId: T, name, desc: '', cat: 'Session', blocks, published, publishSet: true, targetMin: 90, createdByName: ACCOUNTS.coach.name, createdByUid: uid.coach, createdAt: ts(now - d * DAY), ...extra })
  plan('pl-mon', 'Monday: Possession & Press', true, [blk('rondo', 'Warm up'), blk('poss', 'Main'), blk('press', 'Main', 'Focus on the 5-second rule'), blk('finish', 'Finish')], 6, { desc: 'Keep the ball, win it back fast' })
  plan('pl-tue', 'Tuesday: Build From the Back', true, [blk('rondo', 'Warm up'), blk('build', 'Main'), blk('switch', 'Main'), blk('shape', 'Cool down')], 5)
  plan('pl-thu', 'Thursday: Final Third', true, [blk('passpat', 'Warm up'), blk('cross', 'Main'), blk('finish', 'Main'), blk('setp', 'Set pieces')], 3)
  plan('pl-pre', 'Pre-Game Walkthrough', true, [blk('rondo', 'Warm up'), blk('shape', 'Main'), blk('setp', 'Set pieces', 'Corners for Canyon View')], 2, { targetMin: 60 })
  plan('pl-draft', 'Playoff Prep (draft)', false, [blk('press', 'Main'), blk('build', 'Main')], 1, { desc: 'Still working on this one' })
  // Program
  put('programs/prog1', { teamId: T, name: 'Winter Break Program', desc: 'Two weeks of sessions over the break', days: [
    { label: 'Day 1 — Possession', practiceId: 'pl-mon', note: 'Light legs, lots of touches' },
    { label: 'Day 2 — Build-up', practiceId: 'pl-tue', note: '' },
    { label: 'Day 3 — Recovery', practiceId: '', note: 'Off: stretch + 20 min jog' },
    { label: 'Day 4 — Final third', practiceId: 'pl-thu', note: 'Finishing competition at the end' },
    { label: 'Day 5 — Walkthrough', practiceId: 'pl-pre', note: '' },
  ], published: true, shared: false, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 8 * DAY) })
  put('programs/prog2', { teamId: T, name: 'Preseason Fitness Block', desc: 'Four-day conditioning block', days: [
    { label: 'Day 1', practiceId: 'pl-mon', note: '' }, { label: 'Day 2', practiceId: 'pl-tue', note: '' },
  ], published: false, shared: true, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 30 * DAY) })

  // ── Line-ups ──
  const starters = ['Brannen Marks', 'Austin Schenk', 'Gavin Hamilton', 'Alex Swiergol', 'Cruz Wie', 'Shubhan Kulkarni', 'Will Osborne', 'Kellen Choi', 'Joey Fritz', 'Conor Byers', 'Jackson Ducusin'].map((n) => P[n])
  const posOf = (u) => pos[u]
  const slots = assignStarters(formationSlots('4-3-3'), starters, posOf)
  put('lineups/lu1', { teamId: T, name: 'vs Canyon View', formation: '4-3-3', slots: slots.map((s) => ({ id: s.id, x: s.x, y: s.y, label: s.label, uid: s.uid, name: nameOf[s.uid] || '', initials: initialsOf(nameOf[s.uid] || ''), photoURL: '' })), createdByName: ACCOUNTS.coach.name, createdAt: ts(now - DAY) })

  // ── Events (this week + next) ──
  const ev = (id, e) => put(`events/${id}`, { teamId: T, location: 'Brophy Sports Campus', runByUid: null, runByName: ACCOUNTS.coach.name, practiceId: null, workoutId: null, workoutName: '', coachNotes: null, reminders: [], audienceKeys: ['*'], createdAt: ts(now - 10 * DAY), startAt: at(e.date, e.start), ...e })
  const series = 'sPractice'
  // Repeating practice series Mon/Tue/Thu, 3:45–5:45 PM.
  const plans = { 1: 'pl-mon', 2: 'pl-tue', 4: 'pl-thu' }
  for (let o = -6; o <= 13; o++) {
    const d = dayKey(o)
    const wd = new Date(d + 'T12:00:00Z').getUTCDay()
    if (plans[wd]) ev(`prac-${d}`, { title: 'Varsity Practice', date: d, start: '15:45', end: '17:45', type: 'Practice', practiceId: plans[wd], seriesId: series })
  }
  const nextWd = (target, from = 1) => { for (let o = from; o < from + 7; o++) { const d = dayKey(o); if (new Date(d + 'T12:00:00Z').getUTCDay() === target) return d } return dayKey(from) }
  ev('game-today', { title: 'Game vs Canyon View', date: today, start: '19:00', end: '21:00', type: 'Game', location: 'Brophy Stadium', coachNotes: 'Press high early, they struggle playing out of the back.' })
  ev('game-wed', { title: 'Game @ Sonoran Prep', date: nextWd(3), start: '19:30', end: '21:30', type: 'Game', location: 'Sonoran Prep — Field 2' })
  ev('game-sat', { title: 'Game vs Red Rock Academy', date: nextWd(6), start: '18:00', end: '20:00', type: 'Game', location: 'Brophy Stadium' })
  ev('game-next', { title: 'Holiday Tournament: Round 1', date: nextWd(2, 8), start: '20:00', end: '22:00', type: 'Game', location: 'Reach 11 Sports Complex' })
  ev('lift-fri', { title: 'Team Lift', date: nextWd(5), start: '07:00', end: '08:00', type: 'Strength', location: 'Brophy Weight Room', workoutId: null, workoutName: 'Pre-Practice Prehab — 12 Min' })
  ev('recovery', { title: 'Recovery + Stretch', date: dayKey(1), start: '16:00', end: '17:00', type: 'Recovery', location: 'Training Room' })
  ev('film', { title: 'Film Session: Mesa Ridge', date: nextWd(5, 1), start: '15:00', end: '15:45', type: 'Meeting', location: 'Room 214' })
  ev('gk-only', { title: 'Goalkeeper Training', date: dayKey(2), start: '06:30', end: '07:30', type: 'Practice', location: 'Practice Field B', visibleTo: { groupIds: ['gk'], uids: [] }, audienceKeys: keysFor(['gk']) })
  ev('captains', { title: 'Captains Meeting', date: dayKey(3), start: '12:15', end: '12:45', type: 'Meeting', location: 'Coach Whitfield’s office', visibleTo: { groupIds: ['cap'], uids: [] }, audienceKeys: keysFor(['cap']) })
  ev('game-past', { title: 'Game vs Mesa Ridge', date: dayKey(-3), start: '19:00', end: '21:00', type: 'Game', location: 'Brophy Stadium' })
  put('eventNotes/game-today', { teamId: T, notes: 'Press high early, they struggle playing out of the back. Conor starts up top.', updatedAt: ts(now) })
  // RSVPs for today's game and Monday's practice
  const firstPrac = docs.find(([p]) => p.startsWith('events/prac-') && p.slice(12) > today)?.[0]?.slice(7)
  players.forEach((u, i) => {
    if (u === uid.player) return
    const status = i % 6 === 5 ? 'out' : 'in'
    put(`eventRsvps/game-today_${u}`, { teamId: T, eventId: 'game-today', uid: u, name: nameOf[u], status, note: status === 'out' ? 'Family trip, back Monday' : '', date: today, updatedAt: ts(now - i * 3600000) })
    if (firstPrac && i < 10) put(`eventRsvps/${firstPrac}_${u}`, { teamId: T, eventId: firstPrac, uid: u, name: nameOf[u], status: i === 3 ? 'out' : 'in', note: i === 3 ? 'Dentist appointment' : '', date: firstPrac.slice(5), updatedAt: ts(now - i * 3600000) })
  })
  // Attendance for past practices
  for (let o = -6; o < 0; o++) {
    const d = dayKey(o); const id = `prac-${d}`
    if (!docs.some(([p]) => p === `events/${id}`)) continue
    put(`eventAttendance/${id}`, { teamId: T, eventId: id, date: d, title: 'Varsity Practice', present: players.filter((_, i) => (i + o) % 7), absent: players.filter((_, i) => !((i + o) % 7)), updatedAt: ts(now + o * DAY) })
  }

  // ── Announcements + quotes ──
  const ann = (id, title, body, d, pinned = false) => put(`announcements/${id}`, { teamId: T, title, body, pinned, createdAt: ts(now - d * 3600000) })
  ann('a1', 'Senior Night is Saturday', 'Seniors and families meet at midfield at 5:30 PM before the Red Rock game. Wear your home whites.', 30, true)
  ann('a2', 'Bus leaves 5:45 PM Wednesday', 'Away at Sonoran Prep. Be at the bus loop by 5:30 PM in travel gear. No bus, no game.', 6)
  ann('a3', 'Great win vs Mesa Ridge', '3–1 under the lights. Huge effort from the back line. Recovery session tomorrow at 4.', 70)
  ann('a4', 'Holiday tournament schedule posted', 'All three games are night games at Reach 11. Check the Schedule tab for times.', 120)
  put('quotes/q1', { teamId: T, text: 'Hard work beats talent when talent doesn’t work hard.', author: 'Tim Notke', createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 2 * 3600000) })

  // ── Chat ──
  const chans = {
    cap: { name: 'Captains', visibleTo: { groupIds: ['cap'], uids: [] }, audienceKeys: keysFor(['cap']), pinned: true },
    gk: { name: 'Keepers Union', visibleTo: { groupIds: ['gk'], uids: [] }, audienceKeys: keysFor(['gk']) },
    trip: { name: 'Holiday Tournament', visibleTo: { groupIds: [], uids: [] }, audienceKeys: ['*'] },
  }
  for (const [id, c] of Object.entries(chans)) put(`chatGroups/${id}`, { teamId: T, ...c, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 20 * DAY) })
  const coachMsg = { sender: ACCOUNTS.coach.name, senderUid: uid.coach, initials: 'RW', isCoach: true }
  const pm = (name) => ({ sender: name, senderUid: P[name], initials: initialsOf(name), isCoach: false })
  const TEAM_CHAT = [
    [coachMsg, 'Good morning boys. Film is up in Videos: watch the first 20 min of Mesa Ridge before practice.'],
    [pm('Will Osborne'), 'Will do coach 👍'],
    [pm('Conor Byers'), 'That second goal was a team goal fr'],
    [pm('Austin Schenk'), 'Back line kept it tight. Let’s do it again tonight'],
    [coachMsg, 'Reminder: game tonight 7 PM vs Canyon View. Be dressed and on the field by 6:00 for warmups.'],
    [pm('Joey Fritz'), 'Is it the black kit or white tonight?'],
    [coachMsg, 'Black at home under the lights. Whites for Saturday.'],
    [pm('Kellen Choi'), 'Who has the extra shin guards from Thursday?'],
    [pm('Gavin Hamilton'), 'I do, bringing them tonight'],
    [pm('Shubhan Kulkarni'), 'Can someone send the warmup playlist'],
    [pm('Jackson Ducusin'), 'On it 🔥'],
    [coachMsg, 'Quick poll for the holiday tournament: vote below.'],
    ['poll'],
    [pm('Brannen Marks'), 'Keepers meeting at 5:40 by the goal'],
    [pm('Cruz Wie'), 'Ride needed from Arcadia if anyone has room'],
    [pm('Alex Swiergol'), 'I got you Cruz'],
    [coachMsg, 'Great energy at practice yesterday. Keep it up. Hydrate today: it is still 80 degrees.'],
    [pm('Emilio Coker'), 'Let’s gooo'],
    [pm('Hugh Healy'), 'What time is the bus Wednesday?'],
    [coachMsg, '5:45 PM from the bus loop. Be there by 5:30.'],
    [pm('Miguel Suady'), 'Thanks coach'],
    [pm('Will Osborne'), 'Captains: meeting Tuesday at lunch, room 214'],
    [pm('Conor Byers'), 'Tonight we finish what we start 💪'],
    [coachMsg, 'Line-up goes out at 5. Rest up this afternoon.'],
  ]
  const msgs = []
  // Chat times read like a normal afternoon: anchored to the latest 5:30 PM
  // (team time) that has already passed.
  const anchor = (() => { const t = zonedDate(today, '17:30').getTime(); return t <= now ? t : t - DAY })()
  TEAM_CHAT.forEach((m, i) => {
    const t = anchor - (TEAM_CHAT.length - i) * 23 * 60000
    const id = `m${String(i + 1).padStart(2, '0')}`
    if (m[0] === 'poll') {
      msgs.push([id, { ...coachMsg, kind: 'poll', question: 'Team dinner before the tournament?', options: ['Pizza at Spinato’s', 'Tacos at Someburros', 'Pasta night at the Choi’s'], voteCounts: [7, 5, 2], voteTotal: 14, text: '', t }])
      return
    }
    msgs.push([id, { ...m[0], text: m[1], t, ...(i === 1 ? { replyToId: 'm01', replyToSender: ACCOUNTS.coach.name, replyToText: TEAM_CHAT[0][1].slice(0, 140) } : {}), ...(i === 4 ? { pinned: true } : {}), ...(i % 4 === 0 ? { reactions: { [P['Will Osborne']]: '👍', [P['Conor Byers']]: '❤️', [uid.player]: '👍' } } : {}) }])
  })
  for (const [id, m] of msgs) {
    const { t, ...rest } = m
    // Read by everyone except the last few (the player has some unread).
    const readBy = Object.fromEntries([m.senderUid, ...(t < anchor - 4 * 23 * 60000 ? [uid.player, uid.coach] : [uid.coach])].map((u) => [u, ts(t)]))
    put(`messages/${id}`, { pinned: false, channel: 'team', teamId: T, audienceKeys: ['*'], ...rest, readBy, createdAt: ts(t) })
  }
  // Poll votes
  players.slice(0, 14).forEach((u, i) => put(`messages/m13/votes/${u}`, { uid: u, option: i < 7 ? 0 : i < 12 ? 1 : 2, updatedAt: ts(now - 3 * 3600000) }))
  // Captains channel
  const CAP = [[coachMsg, 'Captains: I want you three leading warmups tonight.'], [pm('Will Osborne'), 'Got it coach'], [pm('Austin Schenk'), 'We’ll run the rondo first'], [pm('Joey Fritz'), 'I’ll handle the pregame talk']]
  CAP.forEach(([s, text], i) => { const t = anchor - (5 - i) * 30 * 60000; put(`messages/c${i}`, { ...s, text, pinned: false, channel: 'cap', teamId: T, audienceKeys: keysFor(['cap']), readBy: { [s.senderUid]: ts(t), [uid.coach]: ts(t) }, createdAt: ts(t) }) })
  const TRIP = [[coachMsg, 'Holiday tournament: three night games at Reach 11. Hotel info coming.'], [pm('Hugh Healy'), 'Do we need to bring our own food?']]
  TRIP.forEach(([s, text], i) => { const t = now - (30 - i) * 3600000; put(`messages/t${i}`, { ...s, text, pinned: false, channel: 'trip', teamId: T, audienceKeys: ['*'], readBy: { [s.senderUid]: ts(t), [uid.coach]: ts(t), [uid.player]: ts(t) }, createdAt: ts(t) }) })
  // DM thread: Joey ↔ coach; plus two other threads for the coach's inbox.
  const DM = [[true, 'Joey, great movement off the ball Thursday. Keep making those runs behind.'], [false, 'Thanks coach! Should I stay after for finishing?'], [true, 'Yes: 15 min after practice Monday with Conor.'], [false, 'Sounds good 👍']]
  DM.forEach(([isCoach, text], i) => { const t = anchor - (5 - i) * 2 * 3600000; put(`dms/d${i}`, { teamId: T, threadId: uid.player, senderUid: isCoach ? uid.coach : uid.player, senderName: isCoach ? ACCOUNTS.coach.name : 'Joey Fritz', isCoach, text, readBy: { [isCoach ? uid.coach : uid.player]: ts(t), ...(i < 3 ? { [uid.player]: ts(t), [uid.coach]: ts(t) } : {}) }, createdAt: ts(t) }) })
  put('dms/x1', { teamId: T, threadId: P['Cruz Wie'], senderUid: P['Cruz Wie'], senderName: 'Cruz Wie', isCoach: false, text: 'Coach, I tweaked my ankle at lunch. Should I still dress tonight?', readBy: { [P['Cruz Wie']]: ts(anchor - 3600000) }, createdAt: ts(anchor - 3600000) })
  put('dms/x2', { teamId: T, threadId: P['Hugh Healy'], senderUid: uid.coach, senderName: ACCOUNTS.coach.name, isCoach: true, text: 'Hugh, see me before practice about the playoff roster.', readBy: { [uid.coach]: ts(now - 9 * 3600000) }, createdAt: ts(now - 9 * 3600000) })

  // ── Documents + signatures ──
  const sig = (name) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><path d="M10 40 C 30 10, 50 60, 70 30 S 110 10, 130 35 S 170 50, 190 20" stroke="#111" stroke-width="3" fill="none"/><text x="10" y="56" font-size="8" fill="#555">${name}</text></svg>`)
  const DOCS = [['doc1', 'Team Handbook 2026–27', 14], ['doc2', 'Holiday Tournament Travel Form', 3], ['doc3', 'Concussion Awareness Acknowledgment', 30]]
  DOCS.forEach(([id, title, d], k) => {
    put(`documents/${id}`, { teamId: T, title, url: 'https://example.com/brophy-handbook.pdf', path: `documents/${T}/${uid.coach}/${id}.pdf`, sha256: 'a'.repeat(64), name: `${id}.pdf`, fileType: 'application/pdf', createdByName: ACCOUNTS.coach.name, createdAt: ts(now - d * DAY) })
    players.slice(0, k === 0 ? 11 : k === 1 ? 4 : 15).filter((u) => u !== uid.player || k === 2).forEach((u, i) => put(`documents/${id}/signatures/${u}`, { uid: u, typedName: nameOf[u], email: `${u}@shots.test`, signedAt: ts(now - (d - 1) * DAY + i * 3600000), sha256: 'a'.repeat(64), consentVersion: 'v1', consentText: 'I agree to sign electronically.', drawing: sig(nameOf[u]), documentTitle: title, userAgent: 'Mozilla/5.0 (iPhone)' }))
  })

  // ── Library (Train → Documents) + videos ──
  const lib = (id, title, folder, url, d, teamId = T) => put(`libraryItems/${id}`, { teamId, title, folder, desc: '', notify: false, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - d * DAY), kind: 'link', url })
  lib('l1', 'Set Piece Playbook', 'Tactics', 'https://example.com/setpieces.pdf', 4)
  lib('l2', 'Holiday Tournament Itinerary', 'Travel', 'https://example.com/itinerary.pdf', 2)
  lib('l3', 'Nutrition Guide for Night Games', 'Nutrition', 'https://example.com/nutrition.pdf', 10, 'all')
  lib('l4', 'Opponent Scouting: Canyon View', 'Scouting', 'https://example.com/scouting.pdf', 1)
  const VIDEOS = [
    ['Mesa Ridge: Full Match Film', 'Film', 'Game film', '80 min', 'Hard', 'Watch our press in the first half'],
    ['Mesa Ridge: Highlights', 'Film', 'Game film', '6 min', 'Easy', 'All three goals'],
    ['Corner Routines Breakdown', 'Film', 'Set pieces', '9 min', 'Medium', 'Near-post flick + back-post overload'],
    ['Box Breathing for Game Day', 'Breathing', '', '5 min', 'Easy', 'Calm the nerves before kickoff'],
    ['Post-Practice Stretch', 'Stretching', '', '12 min', 'Easy', 'Hamstrings, hips, calves'],
    ['Hip Mobility Flow', 'Mobility', '', '8 min', 'Easy', 'Do it before every practice'],
    ['Copenhagen Plank Progressions', 'Strength', '', '7 min', 'Medium', 'Groin injury prevention'],
    ['Night Game Cooldown', 'Cooldown', '', '10 min', 'Easy', 'Wind down for better sleep'],
  ]
  VIDEOS.forEach(([title, cat, subfolder, dur, diff, desc], i) => put(`videos/v${i}`, { title, url: `https://www.youtube.com/watch?v=dQw4w9WgXc${i}`, cat, subfolder, dur, diff, desc, type: 'video', createdAt: ts(now - i * DAY) }))
  put('videoFolders/vf1', { name: 'Game film', parent: 'Film', createdAt: ts(now - 20 * DAY) })
  put('videoFolders/vf2', { name: 'Set pieces', parent: 'Film', createdAt: ts(now - 20 * DAY) })

  // ── Gym: team workouts, exercise library, lift logs, maxes ──
  workoutSeedDocs().forEach((w, i) => put(`teamWorkouts/w${i}`, { ...w, teamId: T, createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 30 * DAY), updatedAt: ts(now - (30 - i) * DAY) }))
  liftSeedDocs().forEach((l, i) => put(`customExercises/x${i}`, { ...l, createdAt: ts(now - 30 * DAY) }))
  const BARBELL = [['bsq', 'Back Squat'], ['bp', 'Bench Press'], ['tbd', 'Trap Bar Deadlift'], ['rdl', 'Romanian Deadlift']]
  BARBELL.forEach(([id, name]) => put(`customExercises/${id}`, { name, equipment: 'barbell', level: 'intermediate', primaryMuscles: ['quadriceps'], secondaryMuscles: [], instructions: [], category: 'strength', createdAt: ts(now - 40 * DAY) }))
  put(`teamWorkouts/lift1`, { name: 'In-Season Strength A', area: 'Strength', focus: 'Mondays · 3 × 5', teamId: T, exercises: [
    { exerciseId: 'bsq', name: 'Back Squat', sets: '3', reps: '5', notes: '75% of max', pct: 75 },
    { exerciseId: 'bp', name: 'Bench Press', sets: '3', reps: '5', notes: '' },
    { exerciseId: 'rdl', name: 'Romanian Deadlift', sets: '3', reps: '8', notes: 'Slow down' },
  ], createdByUid: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(now - 10 * DAY), updatedAt: ts(now) })
  const liftLog = (u, id, d, name, entries) => put(`users/${u}/liftLogs/${id}`, { date: dayKey(-d), workoutId: 'lift1', workoutName: name, entries, createdAt: ts(now - d * DAY) })
  for (const u of [uid.player, P['Will Osborne'], P['Austin Schenk'], P['Conor Byers']]) {
    const k = u === uid.player ? 0 : 10
    liftLog(u, 'l1', 2, 'In-Season Strength A', [
      { exerciseId: 'bsq', name: 'Back Squat', sets: [{ weight: 225 + k, reps: 5 }, { weight: 235 + k, reps: 5 }, { weight: 245 + k, reps: 3 }] },
      { exerciseId: 'bp', name: 'Bench Press', sets: [{ weight: 165, reps: 5 }, { weight: 175, reps: 5 }, { weight: 180, reps: 4 }] },
      { exerciseId: 'rdl', name: 'Romanian Deadlift', sets: [{ weight: 185, reps: 8 }, { weight: 185, reps: 8 }] },
    ])
    liftLog(u, 'l2', 9, 'In-Season Strength A', [
      { exerciseId: 'bsq', name: 'Back Squat', sets: [{ weight: 215 + k, reps: 5 }, { weight: 225 + k, reps: 5 }] },
      { exerciseId: 'bp', name: 'Bench Press', sets: [{ weight: 160, reps: 5 }, { weight: 170, reps: 5 }] },
    ])
    liftLog(u, 'l3', 4, 'Pre-Practice Prehab — 12 Min', [{ exerciseId: '', name: 'Copenhagen Plank', sets: [{ weight: 0, reps: 20 }, { weight: 0, reps: 20 }] }])
    put(`users/${u}/maxes/bsq`, { value: 270 + k, unit: 'lb', name: 'Back Squat', updatedAt: new Date(now - 2 * DAY).toISOString() })
    put(`users/${u}/maxes/bp`, { value: 200, unit: 'lb', name: 'Bench Press', updatedAt: new Date(now - 2 * DAY).toISOString() })
  }
  put(`users/${uid.player}/workouts/mw1`, { name: 'My Off-Day Routine', exercises: [{ name: 'Single-Leg Calf Raise', sets: '3', reps: '15', notes: '' }, { name: 'Dead Bug', sets: '3', reps: '10 / side', notes: '' }], createdAt: ts(now - 5 * DAY), updatedAt: ts(now - 5 * DAY) })

  // ── Nutrition ──
  const recipes = recipeSeedDocs()
  recipes.forEach((r, i) => put(`recipes/r${String(i).padStart(3, '0')}`, { ...r, createdAt: ts(now - i * 60000) }))
  ;[...new Set(recipes.map((r) => r.cat))].forEach((c, i) => put(`categories/c${i}`, { name: c }))
  const food = (id, d, hh, name, cat, cal, p, c, f, feeling = null) => { const t = zonedDate(dayKey(-d), hh).getTime(); put(`logs/${uid.player}/entries/${id}`, { name, cat, cal, p, c, f, time: hh, feeling, createdAt: ts(Math.min(t, now - 60000)) }) }
  food('f1', 0, '07:15', 'Greek Yogurt Parfait', 'Breakfast', 380, 28, 48, 8, 'Good')
  food('f2', 0, '12:05', 'Chicken Burrito Bowl', 'Lunch', 720, 46, 82, 20, 'Energized')
  food('f3', 0, '15:00', 'Banana + Peanut Butter', 'Pre-Practice', 290, 8, 34, 16)
  food('f4', 1, '07:30', 'Veggie Egg-White Scramble', 'Breakfast', 320, 34, 18, 12)
  food('f5', 1, '21:40', 'Chocolate Milk + Turkey Wrap', 'Post-Game', 610, 38, 70, 16, 'Good')
  put(`logs/${uid.player}/goals/main`, { cal: 3200, protein: 150, updatedAt: ts(now - 10 * DAY) })
  put(`logs/${uid.player}/savedFoods/s1`, { name: 'Chocolate Milk (16 oz)', cal: 380, p: 16, c: 60, f: 10, createdAt: ts(now - 9 * DAY) })
  for (let d = 0; d < 7; d++) put(`water/${uid.player}_${dayKey(-d)}`, { uid: uid.player, date: dayKey(-d), cups: d === 0 ? 5 : between(6, 11), updatedAt: ts(now - d * DAY) })

  // ── Wellness (today for most of the team, plus 14 days of history) ──
  const verdict = (e, s, t) => ([e, s, t].includes(1) ? 'Rest' : (e + s + t) / 3 >= 4 ? 'Ready' : (e + s + t) / 3 >= 2.5 ? 'Modified' : 'Rest')
  for (let d = 0; d < 14; d++) {
    players.forEach((u, i) => {
      if (d === 0 && (u === uid.player || i % 5 === 4)) return // the player and a few others haven't logged today
      if (d > 0 && (i + d) % 6 === 0) return // missed days
      const e = between(2, 5); const s = i === 5 && d === 0 ? 1 : between(2, 5); const t = between(2, 5)
      put(`wellnessCheckins/${u}_${dayKey(-d)}`, { teamId: T, uid: u, name: nameOf[u], initials: initialsOf(nameOf[u]), energy: e, soreness: s, tiredness: t, verdict: verdict(e, s, t), date: dayKey(-d), updatedAt: ts(now - d * DAY - between(1, 6) * 3600000) })
    })
  }

  // ── Games (Game Stats) ──
  const person = (u) => ({ name: nameOf[u] || 'Player', num: num(u) })
  const roster = Object.fromEntries(players.map((u) => [u, { name: nameOf[u], initials: initialsOf(nameOf[u]) }]))
  const seasonGames = {}
  function makeGame({ id, shareId, opponent, date, homeAway, script, live = false, endMin = 80 }) {
    const kickoff = live ? now - endMin * 60000 : zonedDate(date, '19:00').getTime()
    const evs = []
    let field = [...starters]
    const bench = players.filter((u) => !starters.includes(u))
    const gk = P['Brannen Marks']
    const outfield = () => field.filter((u) => u !== gk)
    const push = (type, ms, extra = {}) => evs.push({ teamId: T, gameId: id, type, ms, half: ms < 40 * 60000 ? 1 : 2, ts: kickoff + ms + (ms >= 40 * 60000 ? 10 * 60000 : 0), by: uid.stats, byName: ACCOUNTS.stats.name, ...extra })
    const scripted = [...script].sort((a, b) => a.min - b.min)
    let usMs = 0; let themMs = 0
    const byHalf = { 1: { us: 0, them: 0 }, 2: { us: 0, them: 0 } }
    for (let m = 0; m < endMin; m++) {
      const base = m * 60000
      // Scripted events this minute
      for (const s of scripted.filter((x) => x.min === m)) {
        const ms = base + 20000
        if (s.t === 'sub') {
          for (const [inN, outN] of s.pairs) { const inU = P[inN]; const outU = P[outN]; push('sub', ms, { inUid: inU, outUid: outU }); field = field.map((u) => (u === outU ? inU : u)); bench.splice(bench.indexOf(inU), 1, outU) }
        } else if (s.t === 'goal') {
          push('goal', ms, { uid: P[s.p], x: s.x ?? 0.5, y: s.y ?? 0.12, how: s.how || 'open' })
          if (s.a) push('assist', ms + 1000, { uid: P[s.a] })
        } else if (s.t === 'opp_goal') push('opp_goal', ms, { how: s.how || 'open', x: 0.45, y: 0.1 })
        else if (s.t === 'yellow' || s.t === 'red') push(s.t, ms, { uid: P[s.p] })
        else push(s.t, ms, s.p ? { uid: P[s.p] } : {})
      }
      // Background play: a passing move, then a shot / loss.
      const half = m < 40 ? 1 : 2
      const usShare = 0.55 + (rnd() - 0.5) * 0.3
      usMs += usShare * 60000; themMs += (1 - usShare) * 60000
      byHalf[half].us += usShare * 60000; byHalf[half].them += (1 - usShare) * 60000
      let holder = pick(outfield())
      push('won', base + 3000, { uid: holder, prevSide: 'them', prevUid: null })
      const n = between(2, 6)
      for (let k = 0; k < n; k++) {
        const to = pick(outfield().filter((u) => u !== holder))
        push('pass', base + 5000 + k * 4000, { uid: holder, toUid: to, prevSide: 'us', prevUid: holder })
        holder = to
      }
      const r = rnd()
      const end = base + 5000 + n * 4000
      if (r < 0.12) push('shot_on', end, { uid: holder, x: 0.3 + rnd() * 0.4, y: 0.08 + rnd() * 0.25 })
      else if (r < 0.24) push('shot_off', end, { uid: holder, x: 0.15 + rnd() * 0.7, y: 0.1 + rnd() * 0.35 })
      else if (r < 0.28) push('shot_blocked', end, { uid: holder, x: 0.35 + rnd() * 0.3, y: 0.15 + rnd() * 0.2 })
      else if (r < 0.34) push('key_pass', end, { uid: holder })
      else push('lost', end, { uid: holder, prevSide: 'us', prevUid: holder })
      const q = rnd()
      if (q < 0.08) push('save', base + 50000, { uid: gk, x: 0.4 + rnd() * 0.2, y: 0.1 + rnd() * 0.2 })
      else if (q < 0.15) push('opp_shot', base + 50000, { x: 0.2 + rnd() * 0.6, y: 0.15 + rnd() * 0.3 })
      else if (q < 0.2) push(pick(['tackle', 'interception', 'clearance', 'duel_won', 'aerial_won']), base + 50000, { uid: pick(field) })
      else if (q < 0.24) push('foul', base + 52000, { uid: pick(outfield()) })
      else if (q < 0.28) push('opp_foul', base + 52000)
      else if (q < 0.31) push('corner', base + 55000)
      else if (q < 0.33) push('opp_corner', base + 55000)
    }
    const game = {
      teamId: T, opponent, date, homeAway, starters, status: live ? 'live' : 'final', formation: '4-3-3', slots,
      roster, createdBy: uid.coach, createdByName: ACCOUNTS.coach.name, createdAt: ts(kickoff - 3600000), shareId,
      clock: live ? { running: true, startedAt: now - 7 * 60000, elapsedMs: (endMin - 7) * 60000, half: 2 } : { running: false, startedAt: null, elapsedMs: 80 * 60000, half: 2 },
      possession: live
        ? { holder: 'us', since: now - 20000, usMs: Math.round(usMs), themMs: Math.round(themMs), byHalf: { 1: { us: Math.round(byHalf[1].us), them: Math.round(byHalf[1].them) }, 2: { us: Math.round(byHalf[2].us), them: Math.round(byHalf[2].them) } }, half: 2, carrier: P['Will Osborne'], resume: null }
        : { holder: null, since: null, usMs: Math.round(usMs), themMs: Math.round(themMs), byHalf: { 1: { us: Math.round(byHalf[1].us), them: Math.round(byHalf[1].them) }, 2: { us: Math.round(byHalf[2].us), them: Math.round(byHalf[2].them) } }, half: 2 },
      ...(live ? { tracker: { uid: uid.stats, name: ACCOUNTS.stats.name, at: now, from: null } } : { reportSentAt: new Date(kickoff + 2 * 3600000).toISOString() }),
    }
    put(`games/${id}`, game)
    evs.sort((a, b) => a.ms - b.ms)
    evs.forEach((e, i) => put(`gameEvents/${id}-${String(i).padStart(4, '0')}`, { ...e, createdAt: ts(Math.min(e.ts, now)) }))
    const pub = buildPublicGame({ ...game, id }, evs.map((e, i) => ({ ...e, id: `${id}-${i}` })), person, now)
    put(`publicGames/${shareId}`, pub)
    seasonGames[shareId] = publicGameSummary(pub)
  }
  const subs = (min) => ({ min, t: 'sub', pairs: [['Emilio Coker', 'Jackson Ducusin'], ['Hugh Healy', 'Kellen Choi']] })
  makeGame({ id: 'g-mesa', shareId: 'mesaridge3x1final', opponent: 'Mesa Ridge', date: dayKey(-3), homeAway: 'home', script: [
    { min: 11, t: 'goal', p: 'Joey Fritz', a: 'Will Osborne', x: 0.42, y: 0.1 },
    { min: 26, t: 'opp_goal', how: 'corner' }, { min: 25, t: 'opp_corner' },
    { min: 37, t: 'yellow', p: 'Alex Swiergol' },
    { min: 50, t: 'corner' }, { min: 51, t: 'goal', p: 'Conor Byers', a: 'Kellen Choi', how: 'corner', x: 0.55, y: 0.06 },
    subs(55), { min: 63, t: 'opp_yellow' }, { min: 66, t: 'sub', pairs: [['Brody Haegen', 'Shubhan Kulkarni']] },
    { min: 71, t: 'goal', p: 'Emilio Coker', a: 'Joey Fritz', x: 0.62, y: 0.14 },
    { min: 76, t: 'save', p: 'Brannen Marks' },
  ] })
  makeGame({ id: 'g-sonoran', shareId: 'sonoranprep2x0', opponent: 'Sonoran Prep', date: dayKey(-10), homeAway: 'away', script: [
    { min: 18, t: 'goal', p: 'Conor Byers', a: 'Joey Fritz' }, { min: 62, t: 'goal', p: 'Will Osborne', how: 'fk', x: 0.5, y: 0.3 }, subs(58),
  ] })
  makeGame({ id: 'g-redrock', shareId: 'redrock1x2', opponent: 'Red Rock Academy', date: dayKey(-17), homeAway: 'home', script: [
    { min: 9, t: 'opp_goal' }, { min: 44, t: 'goal', p: 'Joey Fritz', how: 'pen', x: 0.5, y: 0.17 }, { min: 70, t: 'opp_goal', how: 'fk' }, { min: 52, t: 'yellow', p: 'Kellen Choi' }, subs(60),
  ] })
  makeGame({ id: 'g-desert', shareId: 'deserthills1x1', opponent: 'Desert Hills', date: dayKey(-24), homeAway: 'away', script: [
    { min: 30, t: 'goal', p: 'Jackson Ducusin', a: 'Shubhan Kulkarni' }, { min: 66, t: 'opp_goal' }, subs(55),
  ] })
  makeGame({ id: 'g-live', shareId: 'canyonviewlive', opponent: 'Canyon View', date: today, homeAway: 'home', live: true, endMin: 52, script: [
    { min: 14, t: 'goal', p: 'Conor Byers', a: 'Joey Fritz', x: 0.48, y: 0.09 }, { min: 33, t: 'opp_goal', how: 'open' }, { min: 45, t: 'corner' }, { min: 47, t: 'yellow', p: 'Austin Schenk' },
  ] })
  put('appConfig/gamecast_varsity', { seasonId: 'brophyvarsity2627', updatedAt: new Date(now - 30 * DAY).toISOString() })
  const schedule = docs.filter(([p, d]) => p.startsWith('events/') && d.type === 'Game' && !d.visibleTo).map(([, e]) => ({ date: e.date, start: e.start, title: e.title, location: e.location })).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  put('publicTeams/brophyvarsity2627', { teamId: T, games: seasonGames, schedule, updatedAt: now })

  // ── Write it all (rules off) ──
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    for (let i = 0; i < docs.length; i += 400) {
      const b = writeBatch(db)
      for (const [p, d] of docs.slice(i, i + 400)) b.set(doc(db, p), d)
      await b.commit()
    }
  })
  await env.cleanup()
  return { uid, P, docCount: docs.length, today }
}
