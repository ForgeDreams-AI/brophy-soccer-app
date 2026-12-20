// Coach Center → Game Day / Roster: the coach lists their team's players and
// invites (the same queries TeamHubRoles.jsx runs).
import { afterAll, beforeAll, beforeEach, describe, test } from 'vitest'
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore'
import { as, makeEnv, seed, seedUsers } from './helpers.js'

let env
beforeAll(async () => { env = await makeEnv() })
afterAll(async () => { await env.cleanup() })
beforeEach(async () => {
  await env.clearFirestore()
  await seedUsers(env)
  await seed(env, 'invitedEmails/p9@example.com', { email: 'p9@example.com', teamId: 'varsity', role: 'player' })
})

const users = (db, team) => query(collection(db, 'users'), where('teamIds', 'array-contains', team), orderBy('name'))
const invites = (db, team) => query(collection(db, 'invitedEmails'), where('teamId', '==', team), orderBy('email'))

describe('team roster queries', () => {
  test('a coach lists their own team\'s players and invites', async () => {
    const db = as(env, 'coachV').firestore()
    await assertSucceeds(getDocs(users(db, 'varsity')))
    await assertSucceeds(getDocs(invites(db, 'varsity')))
  })
  test('the org admin lists any team', async () => {
    const db = as(env, 'org').firestore()
    await assertSucceeds(getDocs(users(db, 'varsity')))
    await assertSucceeds(getDocs(invites(db, 'jvb')))
  })
  test('a coach cannot list another team', async () => {
    await assertFails(getDocs(users(as(env, 'coachJ').firestore(), 'varsity')))
  })
})

describe('player roster listing', () => {
  test('a player lists their own team (chat member lists etc.)', async () => {
    await assertSucceeds(getDocs(users(as(env, 'p1').firestore(), 'varsity')))
  })
  test('a player cannot list another team', async () => {
    await assertFails(getDocs(users(as(env, 'p1').firestore(), 'jvb')))
  })
  test('an unfiltered list of all users is denied to a coach', async () => {
    await assertFails(getDocs(collection(as(env, 'coachV').firestore(), 'users')))
  })
})

describe('statistician role', () => {
  beforeEach(async () => {
    await seed(env, 'users/stat1', { name: 'Stat Guy', email: 'stat1@example.com', role: 'statistician', teamIds: ['varsity'], primaryTeamId: 'varsity' })
  })
  const game = { teamId: 'varsity', opponent: 'Xavier', date: '2026-11-24', status: 'live' }
  test('records games for their own team without being picked', async () => {
    const { addDoc } = await import('firebase/firestore')
    await assertSucceeds(addDoc(collection(as(env, 'stat1').firestore(), 'games'), game))
  })
  test('cannot record for another team', async () => {
    const { addDoc } = await import('firebase/firestore')
    await assertFails(addDoc(collection(as(env, 'stat1').firestore(), 'games'), { ...game, teamId: 'jvb' }))
  })
  test('a plain player still cannot record', async () => {
    const { addDoc } = await import('firebase/firestore')
    await assertFails(addDoc(collection(as(env, 'p1').firestore(), 'games'), game))
  })
  test('has team-app access (shared libraries)', async () => {
    await assertSucceeds(getDocs(collection(as(env, 'stat1').firestore(), 'recipes')))
  })
  test('can sign up from a statistician invite', async () => {
    const { setDoc, doc } = await import('firebase/firestore')
    await seed(env, 'invitedEmails/new.stat@example.com', { email: 'new.stat@example.com', teamId: 'varsity', role: 'statistician' })
    const db = env.authenticatedContext('newstat', { email: 'new.stat@example.com', email_verified: true }).firestore()
    await assertSucceeds(setDoc(doc(db, 'users/newstat'), { name: 'New Stat', email: 'new.stat@example.com', role: 'statistician', teamIds: ['varsity'], primaryTeamId: 'varsity', initials: 'NS' }))
  })
})

describe('push tests', () => {
  test('a user can request a test push for themselves only', async () => {
    const { addDoc, serverTimestamp } = await import('firebase/firestore')
    await assertSucceeds(addDoc(collection(as(env, 'p1').firestore(), 'pushTests'), { uid: 'p1', createdAt: serverTimestamp() }))
    await assertFails(addDoc(collection(as(env, 'p1').firestore(), 'pushTests'), { uid: 'p2', createdAt: serverTimestamp() }))
  })
})

describe('direct messages: program admin', () => {
  beforeEach(async () => {
    await seed(env, 'dms/d1', { teamId: 'varsity', threadId: 'p1', senderUid: 'coachV', text: 'hi', isCoach: true })
  })
  const dmQuery = (db) => query(collection(db, 'dms'), where('teamId', '==', 'varsity'))
  test('the org admin can read every DM thread', async () => {
    await assertSucceeds(getDocs(dmQuery(as(env, 'org').firestore())))
  })
  test('the org admin can message a player like a coach', async () => {
    const { addDoc } = await import('firebase/firestore')
    await assertSucceeds(addDoc(collection(as(env, 'org').firestore(), 'dms'), { teamId: 'varsity', threadId: 'p1', senderUid: 'org', text: 'x' }))
  })
  test('a player still cannot post in another player\'s thread', async () => {
    const { addDoc } = await import('firebase/firestore')
    await assertFails(addDoc(collection(as(env, 'p2').firestore(), 'dms'), { teamId: 'varsity', threadId: 'p1', senderUid: 'p2', text: 'x' }))
  })
  test('another player still cannot read the thread', async () => {
    await assertFails(getDocs(dmQuery(as(env, 'p2').firestore())))
  })
})

describe('game analysis', () => {
  test('a coach can save an analysis on their team\'s finished game', async () => {
    const { doc, updateDoc } = await import('firebase/firestore')
    await seed(env, 'games/g1', { teamId: 'varsity', status: 'final', opponent: 'Xavier' })
    await assertSucceeds(updateDoc(doc(as(env, 'coachV').firestore(), 'games/g1'), { analysis: { text: 'x', sections: [], createdAt: 'now', createdByUid: 'coachV' } }))
    await assertFails(updateDoc(doc(as(env, 'coachJ').firestore(), 'games/g1'), { analysis: { text: 'x' } }))
  })
})

describe('public gamecast', () => {
  test('the doc the app actually builds is accepted', async () => {
    const { doc, setDoc } = await import('firebase/firestore')
    const { buildPublicGame } = await import('../../src/lib/gamecast.js')
    const game = { id: 'g9', teamId: 'varsity', opponent: 'Xavier', date: '2026-12-01', status: 'live', slots: [{ id: 's1', x: 50, y: 90, label: 'GK' }], lineup: {} }
    const built = buildPublicGame(game, [], () => ({ name: 'A. Player', num: '1' }), 1000)
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'publicGames/built1'), built))
  })
  const pub = { teamId: 'varsity', opponent: 'Xavier', score: { us: 0, them: 0 } }
  test('a coach of the team can publish; anyone (signed out) can read by link only', async () => {
    const { doc, setDoc, getDoc, deleteDoc } = await import('firebase/firestore')
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'publicGames/abc123'), pub))
    const anon = env.unauthenticatedContext().firestore()
    await assertSucceeds(getDoc(doc(anon, 'publicGames/abc123')))
    await assertFails(getDocs(collection(anon, 'publicGames')))
    await assertFails(setDoc(doc(anon, 'publicGames/abc123'), pub))
    await assertFails(setDoc(doc(as(env, 'p1').firestore(), 'publicGames/abc123'), pub))
    await assertFails(setDoc(doc(as(env, 'coachJ').firestore(), 'publicGames/abc123'), pub))
    await assertFails(deleteDoc(doc(as(env, 'p1').firestore(), 'publicGames/abc123')))
    await assertSucceeds(deleteDoc(doc(as(env, 'coachV').firestore(), 'publicGames/abc123')))
  })
  test('only the app\'s own fields, with size caps; a stat keeper can\'t rename the opponent', async () => {
    const { doc, setDoc, updateDoc } = await import('firebase/firestore')
    await seed(env, 'appConfig/statKeepers_varsity', { uids: ['p1'] })
    const coach = as(env, 'coachV').firestore()
    await assertFails(setDoc(doc(coach, 'publicGames/junk1'), { ...pub, note: 'anything at all' }))
    await assertFails(setDoc(doc(coach, 'publicGames/junk2'), { ...pub, feed: Array.from({ length: 300 }, () => ({ t: 'foul' })) }))
    await assertSucceeds(setDoc(doc(coach, 'publicGames/ok1'), pub))
    const keeper = as(env, 'p1').firestore()
    await assertSucceeds(updateDoc(doc(keeper, 'publicGames/ok1'), { score: { us: 1, them: 0 } }))
    await assertFails(updateDoc(doc(keeper, 'publicGames/ok1'), { opponent: 'something rude' }))
    await assertFails(updateDoc(doc(keeper, 'publicGames/ok1'), { extra: 'x' }))
  })
  test('a signed-out visitor still cannot read the team\'s real games', async () => {
    const { doc, getDoc } = await import('firebase/firestore')
    await seed(env, 'games/g9', { teamId: 'varsity', status: 'live' })
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'games/g9')))
  })
})

describe('security review 2026-12-03', () => {
  test('a team coach cannot mint a coach / admin invite; players and statisticians are fine', async () => {
    const { doc, setDoc } = await import('firebase/firestore')
    const db = as(env, 'coachV').firestore()
    await assertFails(setDoc(doc(db, 'invitedEmails/x@example.com'), { email: 'x@example.com', teamId: 'varsity', role: 'orgAdmin' }))
    await assertFails(setDoc(doc(db, 'invitedEmails/x@example.com'), { email: 'x@example.com', teamId: 'varsity', role: 'admin' }))
    await assertSucceeds(setDoc(doc(db, 'invitedEmails/x@example.com'), { email: 'x@example.com', teamId: 'varsity', role: 'player' }))
    await assertSucceeds(setDoc(doc(as(env, 'org').firestore(), 'invitedEmails/y@example.com'), { email: 'y@example.com', teamId: 'varsity', role: 'admin' }))
  })
  test('a coach cannot move their team\'s docs into another team', async () => {
    const { doc, updateDoc, deleteDoc } = await import('firebase/firestore')
    await seed(env, 'announcements/a1', { teamId: 'jvb', title: 't' })
    await seed(env, 'dms/dj', { teamId: 'jvb', threadId: 'px', senderUid: 'coachJ', text: 'hi' })
    const db = as(env, 'coachJ').firestore()
    await assertFails(updateDoc(doc(db, 'announcements/a1'), { teamId: 'varsity' }))
    await assertSucceeds(updateDoc(doc(db, 'announcements/a1'), { title: 'new' }))
    await assertFails(updateDoc(doc(db, 'dms/dj'), { teamId: 'varsity' }))
    await assertFails(updateDoc(doc(db, 'dms/dj'), { senderUid: 'p1' }))
    await assertSucceeds(updateDoc(doc(db, 'dms/dj'), { text: 'edited' }))
    await assertSucceeds(deleteDoc(doc(db, 'announcements/a1')))
  })
  test('a player cannot pin their own message', async () => {
    const { addDoc } = await import('firebase/firestore')
    const msg = { teamId: 'varsity', channel: 'team', senderUid: 'p1', sender: 'Player One', text: 'x', audienceKeys: ['*'], isCoach: false }
    await assertFails(addDoc(collection(as(env, 'p1').firestore(), 'messages'), { ...msg, pinned: true }))
    await assertSucceeds(addDoc(collection(as(env, 'p1').firestore(), 'messages'), { ...msg, pinned: false }))
  })
  test('an account with no profile cannot read the drill library or request test pushes', async () => {
    const { addDoc, serverTimestamp } = await import('firebase/firestore')
    const db = env.authenticatedContext('stranger', { email: 's@example.com', email_verified: true }).firestore()
    await assertFails(getDocs(collection(db, 'drillLibrary')))
    await assertFails(addDoc(collection(db, 'pushTests'), { uid: 'stranger', createdAt: serverTimestamp() }))
  })
})

describe('private tokens, sender names and reactions', () => {
  test('push tokens are owner-only; an owner can remove (not set) inviteCode', async () => {
    const { doc, setDoc, getDoc, updateDoc, deleteField } = await import('firebase/firestore')
    await assertSucceeds(setDoc(doc(as(env, 'p1').firestore(), 'userTokens/p1'), { tokens: ['t1'] }))
    await assertFails(getDoc(doc(as(env, 'p2').firestore(), 'userTokens/p1')))
    await assertFails(getDoc(doc(as(env, 'coachV').firestore(), 'userTokens/p1')))
    await seed(env, 'users/p1', { name: 'Player One', email: 'p1@example.com', role: 'player', teamIds: ['varsity'], primaryTeamId: 'varsity', inviteCode: 'CODE9' })
    await assertFails(updateDoc(doc(as(env, 'p1').firestore(), 'users/p1'), { inviteCode: 'OTHER' }))
    await assertSucceeds(updateDoc(doc(as(env, 'p1').firestore(), 'users/p1'), { inviteCode: deleteField() }))
  })
  test('a player cannot post under another name or as a coach in a DM', async () => {
    const { addDoc } = await import('firebase/firestore')
    const db = as(env, 'p1').firestore()
    const msg = { teamId: 'varsity', channel: 'team', senderUid: 'p1', text: 'x', audienceKeys: ['*'], isCoach: false, pinned: false }
    await assertFails(addDoc(collection(db, 'messages'), { ...msg, sender: 'Coach V' }))
    await assertSucceeds(addDoc(collection(db, 'messages'), { ...msg, sender: 'Player One' }))
    const dm = { teamId: 'varsity', threadId: 'p1', senderUid: 'p1', text: 'x' }
    await assertFails(addDoc(collection(db, 'dms'), { ...dm, senderName: 'Coach V', isCoach: false }))
    await assertFails(addDoc(collection(db, 'dms'), { ...dm, senderName: 'Player One', isCoach: true }))
    await assertSucceeds(addDoc(collection(db, 'dms'), { ...dm, senderName: 'Player One', isCoach: false }))
  })
  test('a player can only change their own reaction', async () => {
    const { doc, updateDoc } = await import('firebase/firestore')
    await seed(env, 'messages/m1', { teamId: 'varsity', channel: 'team', senderUid: 'p2', text: 'x', audienceKeys: ['*'], reactions: { p2: '👍' } })
    const db = as(env, 'p1').firestore()
    await assertSucceeds(updateDoc(doc(db, 'messages/m1'), { 'reactions.p1': '🔥' }))
    await assertFails(updateDoc(doc(db, 'messages/m1'), { 'reactions.p2': '💩' }))
    await assertFails(updateDoc(doc(db, 'messages/m1'), { reactions: {} }))
  })
})

describe('season gamecast page', () => {
  test('anyone can open it by link; only the team writes it', async () => {
    const { doc, setDoc, getDoc, updateDoc, getDocs } = await import('firebase/firestore')
    const anon = env.unauthenticatedContext().firestore()
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'publicTeams/s1'), { teamId: 'varsity', games: {} }))
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'appConfig/gamecast_varsity'), { seasonId: 's1' }))
    await assertSucceeds(getDoc(doc(anon, 'publicTeams/s1')))
    await assertFails(getDocs(collection(anon, 'publicTeams')))
    await assertFails(updateDoc(doc(as(env, 'p1').firestore(), 'publicTeams/s1'), { 'games.x': { us: 9 } }))
    await assertFails(updateDoc(doc(as(env, 'coachJ').firestore(), 'publicTeams/s1'), { 'games.x': { us: 9 } }))
    await assertFails(setDoc(doc(as(env, 'coachJ').firestore(), 'publicTeams/s2'), { teamId: 'varsity', games: {} }))
    await assertSucceeds(updateDoc(doc(as(env, 'coachV').firestore(), 'publicTeams/s1'), { 'games.x': { us: 1 } }))
  })
})

describe('coach-only planning data stays off players\' phones (2026-12-18)', () => {
  test('players read published plans and older unflagged plans, never drafts', async () => {
    const { doc, getDoc } = await import('firebase/firestore')
    await seed(env, 'practices/pub', { teamId: 'varsity', name: 'P', published: true, publishSet: true })
    await seed(env, 'practices/draft', { teamId: 'varsity', name: 'D', published: false, publishSet: true })
    await seed(env, 'practices/old', { teamId: 'varsity', name: 'O' })
    const p1 = as(env, 'p1').firestore()
    await assertSucceeds(getDoc(doc(p1, 'practices/pub')))
    await assertSucceeds(getDoc(doc(p1, 'practices/old')))
    await assertFails(getDoc(doc(p1, 'practices/draft')))
    await assertSucceeds(getDocs(query(collection(p1, 'practices'), where('teamId', '==', 'varsity'), where('published', '==', true))))
    await assertFails(getDocs(query(collection(p1, 'practices'), where('teamId', '==', 'varsity'))))
    await assertSucceeds(getDoc(doc(as(env, 'coachV').firestore(), 'practices/draft')))
  })
  test('programs and event notes are coach-only', async () => {
    const { doc, getDoc, setDoc } = await import('firebase/firestore')
    await seed(env, 'programs/pr1', { teamId: 'varsity', name: 'Pre-season', days: [] })
    await seed(env, 'eventNotes/ev1', { teamId: 'varsity', notes: 'Bench Sam if late' })
    const p1 = as(env, 'p1').firestore()
    await assertFails(getDoc(doc(p1, 'programs/pr1')))
    await assertFails(getDocs(query(collection(p1, 'programs'), where('teamId', '==', 'varsity'))))
    await assertFails(getDoc(doc(p1, 'eventNotes/ev1')))
    await assertFails(setDoc(doc(p1, 'eventNotes/ev2'), { teamId: 'varsity', notes: 'x' }))
    const coach = as(env, 'coachV').firestore()
    await assertSucceeds(getDoc(doc(coach, 'programs/pr1')))
    await assertSucceeds(getDoc(doc(coach, 'eventNotes/ev1')))
    await assertSucceeds(setDoc(doc(coach, 'eventNotes/ev2'), { teamId: 'varsity', notes: 'x' }))
    await assertFails(getDoc(doc(as(env, 'coachJ').firestore(), 'eventNotes/ev1')))
  })
})

describe('intelligence (coach-only)', () => {
  test('game reviews: only that team\'s coaches read and write; players and stat keepers cannot', async () => {
    const { doc, setDoc, getDoc } = await import('firebase/firestore')
    await seed(env, 'appConfig/statKeepers_varsity', { uids: ['p2'], roster: [] })
    const review = { teamId: 'varsity', gameId: 'g1', corrections: {}, excluded: {}, added: [] }
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'gameReviews/g1'), review))
    await assertSucceeds(getDoc(doc(as(env, 'coachV').firestore(), 'gameReviews/g1')))
    await assertSucceeds(getDoc(doc(as(env, 'org').firestore(), 'gameReviews/g1')))
    await assertFails(getDoc(doc(as(env, 'p1').firestore(), 'gameReviews/g1')))
    await assertFails(getDoc(doc(as(env, 'p2').firestore(), 'gameReviews/g1')))
    await assertFails(getDoc(doc(as(env, 'coachJ').firestore(), 'gameReviews/g1')))
    await assertFails(setDoc(doc(as(env, 'p2').firestore(), 'gameReviews/g2'), { ...review, gameId: 'g2' }))
    await assertFails(setDoc(doc(as(env, 'coachV').firestore(), 'gameReviews/g3'), { ...review, gameId: 'other' }))
  })
  test('rating assessments: each coach writes only their own, players never read them', async () => {
    const { doc, setDoc, getDoc } = await import('firebase/firestore')
    const a = { teamId: 'varsity', gameId: 'g1', coachUid: 'coachV', ratings: { p1: 7 } }
    await assertSucceeds(setDoc(doc(as(env, 'coachV').firestore(), 'ratingAssessments/g1_coachV'), a))
    await assertFails(setDoc(doc(as(env, 'org').firestore(), 'ratingAssessments/g1_coachV'), { ...a, ratings: { p1: 2 } }))
    await assertFails(setDoc(doc(as(env, 'coachV').firestore(), 'ratingAssessments/g1_org'), { ...a, coachUid: 'org' }))
    await assertFails(getDoc(doc(as(env, 'p1').firestore(), 'ratingAssessments/g1_coachV')))
    await assertSucceeds(getDoc(doc(as(env, 'org').firestore(), 'ratingAssessments/g1_coachV')))
  })
})
