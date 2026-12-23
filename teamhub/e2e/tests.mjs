// Each test gets a fresh browser page and a signIn(email) helper.
// Seeded accounts: coach@e2e.test (varsity coach), player1@e2e.test (player).
const STARTERS = ['Franco C.', 'Austin S.', 'Gavin H.', 'Alex S.', 'Cruz W.', 'Shubhan K.', 'Will O.', 'Kellen C.', 'Joey F.', 'Conor B.', 'Jackson D.']
const tab = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}$`, 'i') }).click()
const see = (page, text) => page.getByText(text).first().waitFor({ timeout: 15000 })

export const tests = {
  'game tracker: pass, sub, undo, goal types, overtime and shootout': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    // Detailed shot entry (spot sheet + assist picker); quick mode is the
    // default and records a shot in one tap.
    await page.evaluate(() => localStorage.setItem('brophy_track_detail', '1'))
    await tab(page, 'match')
    await page.getByText('Track a game').first().click()
    await page.getByText('New game', { exact: true }).click()
    await page.getByPlaceholder(/Opponent/).fill('E2E FC')
    for (const name of STARTERS) await page.getByRole('button', { name, exact: false }).first().click()
    await page.getByRole('button', { name: 'Start tracking' }).click()

    // Tracker is open: single tap = has the ball (passing), double tap =
    // action grid. Kick off with the keeper, pass to a defender.
    const tracker = page.locator('[data-no-reload]')
    const sheet = () => page.getByRole('dialog').last()
    await tracker.getByText('1st half').waitFor({ timeout: 15000 })
    await tracker.getByRole('button', { name: /Franco C\./ }).click()
    await tracker.getByRole('button', { name: /Austin S\./ }).click()
    await see(tracker, '1P') // Franco's pass is counted on his tile

    // Sub: Austin off, Cade on — asks for the position, defaults to Austin's.
    await tracker.getByRole('button', { name: 'Sub', exact: true }).click()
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

    // A penalty goal: double-tap Austin, Goal in the action grid, skip the
    // spot, Penalty, no assist.
    await tracker.getByRole('button', { name: /Austin S\./ }).dblclick()
    await sheet().getByRole('button', { name: /Goal/ }).first().click()
    await sheet().getByRole('button', { name: 'Skip', exact: true }).click()
    await sheet().getByRole('button', { name: 'Penalty', exact: true }).click()
    await sheet().getByRole('button', { name: 'No assist' }).click()
    // Their goal from a corner (the ball is theirs after our goal).
    await tracker.getByRole('button', { name: /Opp\s*goal/ }).click()
    await sheet().getByRole('button', { name: 'Corner', exact: true }).click()
    await sheet().getByRole('button', { name: 'Record the goal without a spot' }).click()

    // 1–1: halftime, end of regulation → overtime → shootout → final.
    await tracker.getByRole('button', { name: 'Halftime' }).click()
    await tracker.getByText('2nd half').waitFor()
    await tracker.getByRole('button', { name: 'End game' }).click()
    await sheet().getByRole('button', { name: 'Go to overtime' }).click()
    await tracker.getByText('Overtime 1').waitFor()
    await tracker.getByRole('button', { name: 'End period' }).click()
    await sheet().getByRole('button', { name: 'Penalty shootout' }).click()
    await sheet().getByRole('button', { name: 'Brophy scored' }).click()
    await see(page, /Brophy 1 – 0/)
    await sheet().getByRole('button', { name: 'End the game' }).click()
    await see(page, /PK 1–0/)
    await page.getByText(/PK 1–0/).first().click() // open the finished game
    await see(page, 'How goals happen')
    await see(page, 'Penalty')
  },

  'intelligence: quick-mode drill, then the coach-only Intelligence views': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    await tab(page, 'match')
    await page.getByText('Track a game').first().click()
    await page.getByText('New game', { exact: true }).click()
    await page.getByPlaceholder(/Opponent/).fill('Intel FC')
    for (const name of STARTERS) await page.getByRole('button', { name, exact: false }).first().click()
    await page.getByRole('button', { name: 'Start tracking' }).click()
    const tracker = page.locator('[data-no-reload]')
    const sheet = () => page.getByRole('dialog').last()
    await tracker.getByText('1st half').waitFor({ timeout: 15000 })
    // Acceptance drill (quick mode is the default): #4 → #6 → #10 → Blocked.
    await tracker.getByRole('button', { name: /Franco C\./ }).click()
    await tracker.getByRole('button', { name: /Austin S\./ }).click()
    await tracker.getByRole('button', { name: /Gavin H\./ }).click()
    await tracker.getByRole('button', { name: /^Shot blocked$/ }).click()
    await see(tracker, 'Loose ball')
    // No follow-up sheet in quick mode: the tracker is usable straight away.
    await tracker.getByRole('button', { name: 'Halftime' }).click()
    await tracker.getByText('2nd half').waitFor()
    // A one-tap goal so regulation doesn't end level.
    await tracker.getByRole('button', { name: /Alex S\./ }).click()
    await tracker.getByRole('button', { name: /^goal$/i }).first().click()
    await see(tracker, /BRO\s*1/)
    await tracker.getByRole('button', { name: 'End game' }).click()
    await sheet().getByRole('button', { name: /end the game/i }).first().click()
    await see(page, 'Intel FC')
    // Insights → Intelligence (Coach Hub).
    await tab(page, 'insights')
    await page.getByText('Intelligence', { exact: true }).first().click()
    await see(page, 'Intel FC')
    await see(page, 'What stood out')
    await page.screenshot({ path: 'e2e/out/intel-match.png', fullPage: true })
    await page.getByRole('tab', { name: 'Passing' }).click()
    await see(page, 'Franco C.')
    await see(page, '2 passes')
    await page.screenshot({ path: 'e2e/out/intel-passing.png', fullPage: true })
    await page.getByRole('tab', { name: 'Players' }).click()
    await see(page, 'Every player')
    await page.getByRole('tab', { name: 'Season' }).click()
    await see(page, 'Record (W-D-L)')
    await page.getByRole('tab', { name: 'Data' }).click()
    await see(page, 'Export entire season')
    await page.screenshot({ path: 'e2e/out/intel-data.png', fullPage: true })
  },

  'chat: a coach message reaches a player': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    // Header shortcut to team chat (Coach Hub).
    await page.getByRole('button', { name: /^Team chat/ }).first().click()
    const text = `e2e hello ${Date.now()}`
    await page.locator('main').getByText('Team', { exact: true }).first().click()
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
    // Players find chat in the Team tab (Player Hub); it carries the unread badge.
    await p2.locator('nav button').filter({ hasText: /^\d*\s*team\s*\d*$/i }).last().click()
    await p2.locator('main').getByText('Team', { exact: true }).first().click()
    await p2.getByText(text).first().waitFor({ timeout: 15000 })
    await other.close()
  },

  'events: coach adds a repeating event, a player answers, the coach sees it': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    await tab(page, 'team')
    await page.getByText('Calendar', { exact: true }).first().click()
    await page.getByRole('button', { name: /Add/ }).first().click()
    await page.getByPlaceholder('Event title').fill('E2E Practice')
    await page.getByLabel('Repeat every week').check()
    await see(page, /Adds \d+ events?/)
    await page.getByRole('button', { name: 'Add to Calendar' }).click()
    await see(page, /Added \d+ events\./)

    // The player sees today's session on Home and answers.
    const other = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } })
    const p2 = await other.newPage()
    p2.on('dialog', (d) => d.accept())
    await p2.goto('http://127.0.0.1:5199/')
    await p2.waitForFunction(() => typeof window.__e2eSignIn === 'function')
    await p2.evaluate(() => window.__e2eSignIn('player1@e2e.test', 'e2e-password'))
    await p2.getByText('Skip the tour').click({ timeout: 20000 }).catch(() => {})
    await p2.getByText('Not now').click({ timeout: 20000 }).catch(() => {})
    await p2.getByText('Are you coming?').first().waitFor({ timeout: 15000 })
    await p2.getByRole('button', { name: /I'm in/ }).first().click()
    await p2.getByText(/you're in/).first().waitFor({ timeout: 15000 })
    await other.close()

    // The coach opens the event: one player is in.
    await page.getByRole('button', { name: 'Upcoming' }).click()
    await page.getByText('E2E Practice').first().click()
    await see(page, "Who's coming")
    await see(page, 'Take attendance')
    await page.getByRole('button', { name: 'Take attendance' }).click()
    await page.getByRole('button', { name: 'Here', exact: true }).first().click()
    await see(page, /1 here, 0 missing/)
  },

  'lifting: log a workout and see it in the lift log': async ({ page, signIn }) => {
    await signIn('coach@e2e.test')
    await tab(page, 'practice')
    await page.getByText('Workouts', { exact: true }).first().click()
    await page.getByRole('button', { name: 'Team Workouts' }).click()
    await page.getByRole('button', { name: /Starter set/ }).click()
    await page.locator('button').filter({ hasText: /exercises?/ }).first().click({ timeout: 20000 })
    await page.getByRole('button', { name: 'Log this workout' }).click()
    const sheet = page.getByRole('dialog').last()
    await sheet.getByLabel(/set 1 reps/).first().fill('10')
    await sheet.getByRole('button', { name: 'Save to my log' }).click()
    await see(page, 'Saved to your lift log.')
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByRole('button', { name: /Back/ }).first().click()
    await page.getByRole('button', { name: /My lift log/ }).click()
    await see(page, 'History')
  },
}
