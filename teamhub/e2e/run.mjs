// Tap-through tests: the real app in a real (headless) browser against the
// local Firebase emulators. Run with `npm run test:e2e`. Never touches the
// real project (demo- project id, emulators only).
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { doc, setDoc } from 'firebase/firestore'
import { mkdirSync } from 'node:fs'
import { makeEnv } from '../test/rules/helpers.js'
import { tests } from './tests.mjs'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1'
const post = async (url, body, admin = false) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(admin ? { authorization: 'Bearer owner' } : {}) }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${url} → ${r.status} ${await r.text()}`)
  return r.json()
}
// A signed-in-able account with a verified email; returns its uid.
async function account(email, password = 'e2e-password') {
  const { localId } = await post(`${AUTH}/accounts:signUp?key=fake`, { email, password, returnSecureToken: true })
  await post(`${AUTH}/projects/demo-brophy/accounts:update`, { localId, emailVerified: true }, true)
  return localId
}

const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD', 'MID', 'DEF', 'FWD']
async function seed() {
  const env = await makeEnv()
  await env.clearFirestore()
  const coach = await account('coach@e2e.test')
  const player = await account('player1@e2e.test')
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const base = { teamIds: ['varsity'], primaryTeamId: 'varsity' }
    await setDoc(doc(db, `users/${coach}`), { ...base, name: 'Coach Test', email: 'coach@e2e.test', role: 'admin', initials: 'CT' })
    await setDoc(doc(db, `users/${player}`), { ...base, name: 'Player 1', email: 'player1@e2e.test', role: 'player', initials: 'P1', position: POS[0] })
    for (let i = 2; i <= 14; i++) {
      await setDoc(doc(db, `users/seed-p${i}`), { ...base, name: `Player ${i}`, email: `player${i}@e2e.test`, role: 'player', initials: `P${i}`, position: POS[i - 1] })
    }
  })
  await env.cleanup()
}

const server = await createServer({ mode: 'e2e', server: { port: 5199, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' })
let failed = 0
let browser
try {
  await seed()
  await server.listen()
  browser = await chromium.launch()
  mkdirSync('e2e/out', { recursive: true })
  for (const [name, fn] of Object.entries(tests)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    page.on('dialog', (d) => d.accept())
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const signIn = async (email) => {
      await page.goto('http://127.0.0.1:5199/')
      await page.waitForFunction(() => typeof window.__e2eSignIn === 'function')
      await page.evaluate((e) => window.__e2eSignIn(e, 'e2e-password'), email)
      // First sign-in shows the welcome tour: skip it.
      await page.getByText('Skip the tour').click({ timeout: 15000 })
      // …and the notifications prompt (headless browsers block them).
      await page.getByText('Not now').click({ timeout: 20000 }).catch(() => {})
    }
    try {
      await fn({ page, signIn })
      if (errors.length) throw new Error('page errors: ' + errors.join(' | '))
      console.log(`✓ ${name}`)
    } catch (e) {
      failed++
      console.error(`✗ ${name}\n  ${e.message.split('\n').slice(0, 6).join('\n  ')}`)
      await page.screenshot({ path: `e2e/out/${name.replace(/\W+/g, '-')}.png` }).catch(() => {})
    }
    await context.close()
  }
} catch (e) {
  failed++
  console.error('e2e setup failed:', e)
} finally {
  await browser?.close()
  await server.close()
}
console.log(failed ? `${failed} failed (screenshots in e2e/out)` : 'all passed')
process.exit(failed ? 1 : 0)
