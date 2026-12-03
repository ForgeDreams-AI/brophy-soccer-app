// Each test gets a fresh browser page and a signIn(email) helper.
// Seeded accounts: coach@e2e.test (varsity coach), player1@e2e.test (player).
const STARTERS = ['Franco C.', 'Austin S.', 'Gavin H.', 'Alex S.', 'Cruz W.', 'Shubhan K.', 'Will O.', 'Kellen C.', 'Joey F.', 'Conor B.', 'Jackson D.']
const tab = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}$`, 'i') }).click()
const see = (page, text) => page.getByText(text).first().waitFor({ timeout: 15000 })

export const tests = {
  'game tracker: start a game, pass, sub into a position, undo': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    await tab(page, 'coach')
    await page.getByText('Game Stats').first().click()
    await page.getByText('New game').click()
    await page.getByPlaceholder(/Opponent/).fill('E2E FC')
    for (const name of STARTERS) await page.getByRole('button', { name, exact: false }).first().click()
    await page.getByRole('button', { name: 'Start tracking' }).click()

    // Tracker is open: kick off with the keeper, pass to a defender.
    const tracker = page.locator('[data-no-reload]')
    await tracker.getByText('1st half').waitFor({ timeout: 15000 })
    await tracker.getByRole('button', { name: /Franco C\./ }).click()
    await tracker.getByRole('button', { name: /Austin S\./ }).click()
    await see(tracker, '1P') // Franco's pass is counted on his tile

    // Sub: Austin off, Cade on — asks for the position, defaults to Austin's.
    await tracker.getByRole('button', { name: 'Sub', exact: true }).click()
    const sheet = () => page.getByRole('dialog').last()
    await sheet().getByRole('button', { name: /Austin S\./ }).click()
    await sheet().getByRole('button', { name: /Cade C\./ }).click()
    await see(page, 'Where does Cade C. play?')
    await page.getByRole('button', { name: 'Make the sub' }).click()
    await see(page, 'Cade C. on for Austin S.')
    await tracker.getByRole('button', { name: /Cade C\./ }).waitFor()

    // Undo takes the sub back.
    await tracker.getByRole('button', { name: 'Undo', exact: true }).click()
    await see(page, /Undid: Substitution/)
    await tracker.getByRole('button', { name: /Austin S\./ }).waitFor()
  },

  'chat: a coach message reaches a player': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    await tab(page, 'chat')
    const text = `e2e hello ${Date.now()}`
    await page.getByText('Team', { exact: true }).click()
    const box = page.getByLabel('Message', { exact: true })
    await box.fill(text)
    await box.press('Enter')
    await see(page, text)
    // The player sees it too.
    const other = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } })
    const p2 = await other.newPage()
    await p2.goto('http://127.0.0.1:5199/')
    await p2.waitForFunction(() => typeof window.__e2eSignIn === 'function')
    await p2.evaluate(() => window.__e2eSignIn('player1@e2e.test', 'e2e-password'))
    await p2.getByText('Skip the tour').click({ timeout: 20000 }).catch(() => {})
    await p2.getByText('Not now').click({ timeout: 20000 }).catch(() => {})
    await p2.locator('button').filter({ hasText: /^\d*\s*chat\s*\d*$/i }).last().click() // carries an unread badge
    await p2.getByText('Team', { exact: true }).click()
    await p2.getByText(text).first().waitFor({ timeout: 15000 })
    await other.close()
  },
}
