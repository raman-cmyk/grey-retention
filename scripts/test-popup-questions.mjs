// POP-001 first-party data: real-browser walkthrough of a popup that asks
// three questions before the sign-up, against scripts/popup-storefront.mts
// (start it first; the /ask page serves the question popup). Screenshots go
// to POPUP_SHOTS or /tmp/popup-questions-shots.
import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const out = process.env.POPUP_SHOTS ?? '/tmp/popup-questions-shots'
fs.mkdirSync(out, { recursive: true })
const results = []
const ok = (name) => results.push('ok   ' + name)
const state = () => fetch('http://127.0.0.1:4200/__state').then((r) => r.json())

async function walk(browser, options, label, email) {
  const ctx = await browser.newContext(options)
  const page = await ctx.newPage()
  await page.goto('http://localhost:4100/ask')
  const frame = page.locator('iframe[title="Sign-up popup"]')
  await frame.waitFor({ state: 'attached', timeout: 5000 })
  const f = page.frameLocator('iframe[title="Sign-up popup"]')
  await f.locator('.gros-dialog').waitFor()
  const root = f.locator('.gros-root')

  // The game first (this style plays one), then the questions.
  const cards = f.locator('[data-gros-card]')
  for (const i of [0, 4, 8]) {
    await cards.nth(i).click({ force: true })
    await page.waitForTimeout(120)
  }
  await page.waitForTimeout(1200)
  await f.locator('.gros-next').click({ force: true })
  await f.locator('[data-gros-section="ask"]').waitFor({ state: 'visible' })
  assert.equal(await root.getAttribute('data-step'), 'ask')
  assert.equal(await root.getAttribute('data-question'), '0')
  assert.equal(
    await f.locator('.gros-progress').textContent(),
    'Question 1 of 3'
  )
  assert.ok(await f.locator('.gros-back').isHidden(), 'no Back on question 1')
  // Focus moved into the first question's answers.
  assert.equal(
    await f.locator(':focus').getAttribute('class'),
    'gros-option',
    'focus lands on an answer'
  )
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${label}-1-question.png` })
  ok(`${label}: after the game, question 1 of 3 shows with a progress bar`)

  // Answer 1 by click, 2 by keyboard, go back once, forward again.
  const q = (i) => f.locator(`[data-gros-question="${i}"]`)
  await q(0).locator('.gros-option', { hasText: 'A gift' }).click()
  await q(1).waitFor({ state: 'visible' })
  assert.equal(await root.getAttribute('data-question'), '1')
  assert.equal(
    await f.locator('.gros-progress').textContent(),
    'Question 2 of 3'
  )
  assert.ok(
    await f.locator('.gros-back').isVisible(),
    'Back shows from question 2'
  )
  await f.locator('.gros-back').click()
  await q(0).waitFor({ state: 'visible' })
  assert.equal(
    await q(0)
      .locator('.gros-option', { hasText: 'A gift' })
      .getAttribute('aria-pressed'),
    'true',
    'the earlier answer stays chosen'
  )
  ok(`${label}: Back returns to question 1 with the answer still chosen`)
  await q(0).locator('.gros-option', { hasText: 'Both' }).click()
  await q(1).waitFor({ state: 'visible' })
  await page.waitForTimeout(100)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter') // second option of question 2
  await q(2).waitFor({ state: 'visible' })
  assert.equal(
    await f.locator('.gros-progress').textContent(),
    'Question 3 of 3'
  )
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${label}-2-question-3.png` })
  await q(2).locator('.gros-option', { hasText: 'A friend' }).click()
  await f.locator('#gros-email').waitFor({ state: 'visible' })
  assert.equal(await root.getAttribute('data-step'), 'signup')
  ok(`${label}: three answers lead to the sign-up form`)

  await f.locator('#gros-email').fill(email)
  await f.locator('.gros-submit').click()
  await f.locator('.gros-success-heading').waitFor({ state: 'visible' })
  assert.equal(await f.locator('.gros-code-text').textContent(), 'WELCOME10')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${label}-3-success.png` })
  const s = await state()
  const mine = s.signups.find((x) => x.email === email.toLowerCase())
  assert.ok(mine, 'the sign-up reached the server')
  assert.deepEqual(mine.answers, [
    { question: 'Who are you shopping for today?', answer: 'Both' },
    {
      question: 'What would you like to hear about from Field & Co?',
      answer: 'Deals and offers'
    },
    { question: 'How did you find Field & Co?', answer: 'A friend' }
  ])
  ok(`${label}: the server stored exactly the three answers with the sign-up`)
  await ctx.close()
}

;(async () => {
  await fetch('http://127.0.0.1:4200/__reset')
  const browser = await chromium.launch()
  await walk(
    browser,
    { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
    'desktop',
    'Ask-Desktop@example.com'
  )
  await walk(
    browser,
    { ...devices['iPhone 13'] },
    'mobile',
    'ask-mobile@example.com'
  )

  // Tampered answers never reach the store: a made-up question and a
  // wrong option are dropped by the server, the sign-up is still kept.
  {
    const r = await fetch(
      'http://127.0.0.1:4200/api/popups/v1/gp_' + 'e'.repeat(32) + '/signup',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:4100'
        },
        body: JSON.stringify({
          submissionId: '00000000-0000-4000-8000-00000000a1a1',
          email: 'tamper@example.com',
          phone: null,
          smsConsent: false,
          answers: [
            { question: 'What is your salary?', answer: 'A lot' },
            { question: 'How did you find Field & Co?', answer: 'Nowhere' },
            { question: 'Who are you shopping for today?', answer: 'Myself' }
          ]
        })
      }
    )
    assert.equal(r.status, 200)
    const s = await state()
    const t = s.signups.find((x) => x.email === 'tamper@example.com')
    assert.deepEqual(t.answers, [
      { question: 'Who are you shopping for today?', answer: 'Myself' }
    ])
    ok(
      'tampered answers are dropped; only a real answer to a real question is kept'
    )
  }

  await browser.close()
  console.log(results.join('\n'))
  console.log(`\n${results.length} checks passed. Screenshots: ${out}`)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
