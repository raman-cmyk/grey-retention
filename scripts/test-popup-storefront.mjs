// POP-001: real-browser walkthrough of the storefront embed against
// scripts/popup-storefront.mts (start it first). Screenshots go to
// POPUP_SHOTS or /tmp/popup-storefront-shots.
// Real-browser walkthrough of the storefront embed against the local harness.
import { chromium, devices } from '@playwright/test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const out = process.env.POPUP_SHOTS ?? '/tmp/popup-storefront-shots'
fs.mkdirSync(out, { recursive: true })
const results = []
const ok = (name) => {
  results.push('ok   ' + name)
}
const state = () => fetch('http://127.0.0.1:4200/__state').then((r) => r.json())
const frameOf = (page) => page.frameLocator('iframe[title="Sign-up popup"]')

async function cards(f) {
  return f.locator('[data-gros-card]')
}

/** Plays whatever comes before the email, as a shopper would. */
async function play(page, f, root, press) {
  const before = Date.now()
  while (Date.now() - before < 20_000) {
    const step = await root.getAttribute('data-step')
    if (step === 'signup') return
    if (step === 'ask') await press(f.locator('.gros-option:visible').first())
    else if (step !== 'game') await press(f.locator('.gros-go:visible').first())
    else {
      const kind = await root.getAttribute('data-play')
      const left =
        Number(await root.getAttribute('data-picks')) -
        Number((await root.getAttribute('data-picked')) ?? 0)
      const card = f.locator('[data-gros-card]:not(.gros-picked)').first()
      if (left > 0 && kind) {
        // Scratch or hold: the pointer itself, on the card.
        const b = await card.boundingBox()
        await page.mouse.move(b.x + 6, b.y + 12)
        await page.mouse.down()
        if (kind === 'hold') await page.waitForTimeout(1800)
        else
          for (let y = 12; y < b.height; y += 24)
            for (const x of [6, b.width - 6])
              await page.mouse.move(b.x + x, b.y + y, { steps: 6 })
        await page.mouse.up()
      } else if (left > 0) await press(card)
      else await page.waitForTimeout(200)
    }
    await page.waitForTimeout(350)
  }
  throw new Error('the game never reached the email')
}

;(async () => {
  await fetch('http://127.0.0.1:4200/__reset')
  const browser = await chromium.launch()
  const desktop = {
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2
  }

  // 1. Desktop: delay, game, signup, success.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    const logs = []
    page.on('console', (m) => logs.push(m.type() + ': ' + m.text()))
    const s0 = await state()
    const views0 = s0.events.filter((e) => e.includes('|view|')).length
    const subs0 = s0.events.filter((e) => e.includes('|submit|')).length
    const t0 = Date.now()
    await page.goto('http://localhost:4100/')
    const frame = page.locator('iframe[title="Sign-up popup"]')
    await frame.waitFor({ state: 'attached', timeout: 5000 })
    const waited = Date.now() - t0
    assert.ok(waited >= 900, 'waits for the delay (' + waited + 'ms)')
    ok('popup opens after the 1 second delay (' + waited + ' ms)')
    assert.equal(await frame.getAttribute('sandbox'), 'allow-scripts')
    ok('frame sandbox is allow-scripts only')
    const f = frameOf(page)
    await f.locator('.gros-dialog').waitFor()
    await page.waitForTimeout(400)
    await page.screenshot({ path: out + '/1-desktop-game.png' })
    const c = await cards(f)
    assert.equal(await c.count(), 9)
    ok('nine cards render')
    assert.equal(await f.locator('.mc-pct').first().textContent(), '10%')
    const pcts = await f.locator('.mc-pct').allTextContents()
    assert.ok(pcts.every((p) => p === '10%'))
    ok('every card says the approved 10%')
    await c.nth(4).click()
    await c.nth(4).click({ force: true })
    assert.equal(await f.locator('.gros-root').getAttribute('data-picked'), '1')
    ok('clicking the same card twice counts once')
    await c.nth(0).focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(100)
    assert.equal(await f.locator('.gros-root').getAttribute('data-picked'), '2')
    ok('Enter picks a focused card')
    await c.nth(8).click()
    await page.waitForTimeout(1600)
    assert.equal(await f.locator('.gros-root').getAttribute('data-picked'), '3')
    const flipped = await f
      .locator('.mc-card')
      .evaluateAll((els) =>
        els.map(
          (e) =>
            getComputedStyle(e.querySelector('.mc-inner')).transform !==
              'none' &&
            getComputedStyle(e.querySelector('.mc-inner')).transform !==
              'matrix(1, 0, 0, 1, 0, 0)'
        )
      )
    assert.deepEqual(
      flipped.map((x, i) => (x ? i : -1)).filter((i) => i >= 0),
      [0, 4, 8]
    )
    ok('exactly the three picked cards flip (CSS :has + @property state)')
    const next = f.locator('.gros-next')
    assert.ok(await next.isVisible())
    assert.ok(await next.evaluate((el) => el === document.activeElement))
    ok('the Next button appears and takes focus after the reveal')
    await c.nth(2).click({ force: true })
    assert.equal(await f.locator('.gros-root').getAttribute('data-picked'), '3')
    ok('a fourth pick is ignored')
    await page.screenshot({ path: out + '/2-desktop-revealed.png' })
    await next.click({ force: true })
    await f.locator('#gros-email').waitFor()
    assert.ok(
      await f
        .locator('#gros-email')
        .evaluate((el) => el === document.activeElement)
    )
    ok('signup step focuses the email field')
    await f.locator('#gros-email').fill('not-an-email')
    await f.locator('.gros-submit').click()
    assert.equal(
      await f.locator('#gros-email').getAttribute('aria-invalid'),
      'true'
    )
    ok('a bad email shows an error and nothing is sent')
    await page.screenshot({ path: out + '/3-desktop-signup-error.png' })
    // A server failure first: the popup says so and offers to try again.
    await fetch('http://127.0.0.1:4200/__fail?n=1')
    await f.locator('#gros-email').fill('ana@example.com')
    await f.locator('.gros-submit').click()
    await f.locator('.gros-form-error').waitFor({ state: 'visible' })
    assert.match(
      await f.locator('.gros-form-error').textContent(),
      /could not save your sign-up/
    )
    assert.equal(await f.locator('.gros-submit').textContent(), 'Try again')
    ok('a server failure shows a retryable error ("Try again")')
    await f.locator('.gros-submit').click()
    await f.locator('.gros-success-heading').waitFor({ state: 'visible' })
    assert.equal(await f.locator('.gros-code-text').textContent(), 'WELCOME10')
    assert.ok(await f.locator('.gros-confirm').isHidden())
    ok(
      'retry succeeds: success step shows the code; no "check your inbox" (Klaviyo did not confirm)'
    )
    await page.screenshot({ path: out + '/4-desktop-success.png' })
    let s = await state()
    assert.equal(s.signups.length, 1)
    assert.equal(s.signups[0].state, 'held')
    assert.equal(s.signups[0].email, 'ana@example.com')
    ok('one sign-up stored, state held (sample mode, nothing sent to Klaviyo)')
    assert.equal(
      s.events.filter((e) => e.includes('|view|')).length,
      views0 + 1
    )
    assert.equal(
      s.events.filter((e) => e.includes('|submit|')).length,
      subs0 + 1
    )
    ok('one view and one submission counted')
    await f.locator('.gros-dismiss').click()
    await page.waitForTimeout(200)
    assert.equal(await page.locator('iframe[title="Sign-up popup"]').count(), 0)
    ok('Close after success removes the popup')
    // Reload: stays closed after a sign-up; no second view.
    await page.reload()
    await page.waitForTimeout(2500)
    assert.equal(await page.locator('iframe[title="Sign-up popup"]').count(), 0)
    s = await state()
    assert.equal(
      s.events.filter((e) => e.includes('|view|')).length,
      views0 + 1
    )
    ok('after a sign-up the popup stays closed on the next page load')
    const bad = logs.filter(
      (l) =>
        l.startsWith('error') &&
        !l.includes('503') &&
        !l.includes('focus-without-user-activation')
    )
    assert.equal(bad.length, 0, logs.join('\n'))
    ok(
      'no unexpected console errors (the 503 was the deliberate failure test; Chromium logs a focus-without-user-activation notice for the timed open)'
    )
    await ctx.close()
  }

  // 2. Dismiss → teaser; checkout excluded; duplicate email.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    await page.goto('http://localhost:4100/checkout')
    await page.waitForTimeout(2500)
    assert.equal(await page.locator('iframe[title="Sign-up popup"]').count(), 0)
    ok('never shows on /checkout (excluded page)')
    await page.goto('http://localhost:4100/products/shirt')
    await page
      .locator('iframe[title="Sign-up popup"]')
      .waitFor({ timeout: 5000 })
    const f = frameOf(page)
    await f.locator('.gros-dialog').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    assert.ok(
      !(await page.locator('iframe[title="Sign-up popup"]').isVisible())
    )
    ok('Escape closes the popup')
    const teaserText = await page.evaluate(() => {
      const hosts = [...document.body.children].filter(
        (e) => e.tagName === 'DIV' && e.style.position === 'fixed'
      )
      return hosts.length
    })
    assert.equal(teaserText, 1)
    ok('a reopen tab (teaser) appears after a dismissal')
    await page.screenshot({ path: out + '/5-desktop-teaser.png' })
    await page.reload()
    await page.waitForTimeout(2500)
    assert.ok(
      !(await page
        .locator('iframe[title="Sign-up popup"]')
        .isVisible()
        .catch(() => false))
    )
    ok('after a dismissal the popup does not open again by itself (7 days)')
    // The teaser reopens it; a repeat email is reported, not double counted.
    await page.mouse.click(60, 776)
    await page
      .locator('iframe[title="Sign-up popup"]')
      .waitFor({ state: 'visible', timeout: 3000 })
    ok('the teaser reopens the popup')
    const c = f.locator('[data-gros-card]')
    for (const i of [1, 3, 5]) {
      await c.nth(i).click()
      await page.waitForTimeout(60)
    }
    await page.waitForTimeout(1200)
    await f.locator('.gros-next').click({ force: true })
    await f.locator('#gros-email').fill('ANA@example.com')
    await f.locator('.gros-submit').click()
    await f.locator('.gros-success-heading').waitFor({ state: 'visible' })
    assert.ok(await f.locator('.gros-already').isVisible())
    const s = await state()
    assert.equal(
      s.signups.filter((x) => x.email === 'ana@example.com').length,
      1
    )
    ok('the same email again says "already signed up" and is not stored twice')
    await ctx.close()
  }

  // 3. Mobile: bottom sheet, touch.
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] })
    const page = await ctx.newPage()
    await page.goto('http://localhost:4100/')
    await page
      .locator('iframe[title="Sign-up popup"]')
      .waitFor({ timeout: 5000 })
    const f = frameOf(page)
    await f.locator('.gros-dialog').waitFor()
    await page.waitForTimeout(500)
    await page.screenshot({ path: out + '/6-mobile-game.png' })
    const box = await f.locator('.gros-dialog').boundingBox()
    const vp = page.viewportSize()
    assert.ok(box.width <= vp.width + 1, 'fits the narrow screen')
    ok(
      'fits a ' +
        vp.width +
        'px screen (dialog ' +
        Math.round(box.width) +
        'px wide)'
    )
    const c = f.locator('[data-gros-card]')
    for (const i of [0, 1, 2]) {
      await c.nth(i).tap()
      await page.waitForTimeout(80)
    }
    await page.waitForTimeout(1500)
    assert.equal(await f.locator('.gros-root').getAttribute('data-picked'), '3')
    ok('touch picks work')
    await page.screenshot({ path: out + '/7-mobile-revealed.png' })
    await f.locator('.gros-next').tap({ force: true })
    await f.locator('#gros-email').fill('mobile@example.com')
    await page.screenshot({ path: out + '/8-mobile-signup.png' })
    await f.locator('.gros-submit').tap()
    await f.locator('.gros-success-heading').waitFor({ state: 'visible' })
    await page.screenshot({ path: out + '/9-mobile-success.png' })
    ok('mobile sign-up succeeds')
    await ctx.close()
  }

  // 4. Reduced motion: focus moves to Next at once.
  {
    const ctx = await browser.newContext({
      ...desktop,
      reducedMotion: 'reduce'
    })
    const page = await ctx.newPage()
    await page.goto('http://localhost:4100/')
    await page
      .locator('iframe[title="Sign-up popup"]')
      .waitFor({ timeout: 5000 })
    const f = frameOf(page)
    const c = f.locator('[data-gros-card]')
    for (const i of [6, 7, 8]) await c.nth(i).click()
    await page.waitForTimeout(400)
    assert.ok(
      await f
        .locator('.gros-next')
        .evaluate((el) => el === document.activeElement)
    )
    const dur = await f
      .locator('.mc-inner')
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration)
    assert.match(dur, /^0\.00001s|^1e-05s|^0s/)
    ok('reduced motion: no flip animation, focus moves at once (' + dur + ')')
    await ctx.close()
  }

  // 5. A website that is not allowed sees nothing.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    await page.goto('http://127.0.0.1:4100/')
    await page.waitForTimeout(2500)
    assert.equal(await page.locator('iframe').count(), 0)
    ok('a website that is not on the allowed list shows nothing')
    await page.goto('http://localhost:4100/paused')
    await page.waitForTimeout(2500)
    assert.equal(await page.locator('iframe').count(), 0)
    ok('a paused popup shows nothing')
    await ctx.close()
  }

  // 6. Hostile markup stays inside the frame.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    const logs = []
    page.on('console', (m) => logs.push(m.text()))
    const requests = []
    page.on('request', (r) => requests.push(r.url()))
    await page.goto('http://localhost:4100/hostile')
    await page.waitForTimeout(2500)
    const frame = page.frames().find((fr) => fr !== page.mainFrame())
    if (frame) {
      await frame.click('#top').catch(() => {})
      await frame.click('#go').catch(() => {})
    }
    await page.waitForTimeout(800)
    assert.equal(page.url(), 'http://localhost:4100/hostile')
    assert.equal(
      await page.evaluate(() => document.body.dataset.pwned ?? null),
      null
    )
    assert.ok(
      !requests.some((u) => u.includes('evil.example.com')),
      requests.join('\n')
    )
    ok(
      'hostile markup: no handler ran, no top navigation, no form post, no request to evil.example.com'
    )
    await page.screenshot({ path: out + '/10-hostile-contained.png' })
    await ctx.close()
  }

  // 7. A storefront with a strict CSP: the popup steps aside cleanly.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    const logs = []
    page.on('console', (m) => logs.push(m.text()))
    await page.goto('http://localhost:4100/strict')
    await page.waitForTimeout(7500)
    assert.equal(await page.locator('iframe').count(), 0)
    assert.ok(
      logs.some((l) => l.includes('GROS popup: it did not start')),
      logs.join('\n')
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.style.overflow),
      ''
    )
    ok(
      'strict storefront CSP: popup removed after 5 s with a console hint; page scroll restored'
    )
    await ctx.close()
  }

  // 8. SMS: separate consent.
  {
    const ctx = await browser.newContext(desktop)
    const page = await ctx.newPage()
    await page.goto('http://localhost:4100/sms')
    await page
      .locator('iframe[title="Sign-up popup"]')
      .waitFor({ timeout: 5000 })
    const f = frameOf(page)
    const c = f.locator('[data-gros-card]')
    for (const i of [0, 4, 8]) await c.nth(i).click()
    await page.waitForTimeout(1300)
    await f.locator('.gros-next').click({ force: true })
    await f.locator('#gros-email').fill('sms@example.com')
    await f.locator('#gros-phone').fill('+1 555 123 4567')
    await f.locator('.gros-submit').click()
    assert.match(
      await f.locator('#gros-phone-error').textContent(),
      /Tick the box/
    )
    ok('a phone number without the SMS box ticked is refused')
    await page.screenshot({ path: out + '/11-desktop-sms-consent.png' })
    await f.locator('#gros-sms').check()
    await f.locator('.gros-submit').click()
    await f.locator('.gros-success-heading').waitFor({ state: 'visible' })
    const s = await state()
    const row = s.signups.find((x) => x.email === 'sms@example.com')
    assert.equal(row.phone, '+15551234567')
    assert.equal(row.sms, true)
    ok('with the box ticked, the number and its separate consent are stored')
    await ctx.close()
  }

  // 9. The library's own styles, on a laptop and a phone: closed, opened again
  // from the small button, played, signed up. The code is emailed as GROS sets
  // it, or shown when the owner asks. POPUP_STYLES=all runs every style.
  const few =
    'spin-to-win,scratch-card,pick-a-card,press-and-hold,quick-quiz,welcome-offer'
  const all = await fetch('http://localhost:4100/styles').then((r) => r.json())
  const wanted = process.env.POPUP_STYLES ?? few
  const problems = []
  const visits = (wanted === 'all' ? all : wanted.split(',')).flatMap(
    (slug) => [
      [slug, 'laptop', { viewport: { width: 1280, height: 620 } }],
      [slug, 'phone', devices['iPhone SE']]
    ]
  )
  const walk = async ([slug, size, options]) => {
    const onScreen = size === 'phone'
    const ctx = await browser.newContext({
      ...options,
      defaultBrowserType: undefined
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(6000)
    const where = `${slug} on a ${size}`
    const shot = (name) =>
      page.screenshot({ path: `${out}/style-${slug}-${size}-${name}.png` })
    try {
      await page.goto(
        `http://localhost:4100/style/${slug}${onScreen ? '/code' : ''}`
      )
      const frame = page.locator('iframe[title="Sign-up popup"]')
      const f = frameOf(page)
      const root = f.locator('.gros-root')
      const close = f.locator('.gros-close')
      const press = (b) => (size === 'phone' ? b.tap() : b.click())
      await close.waitFor()
      await page.waitForTimeout(500)
      await shot('1-open')
      await press(close)
      await frame.waitFor({ state: 'hidden' })
      await page.waitForTimeout(500)
      await shot('2-small-button')
      // The small button lives in a closed shadow root: press where it is.
      const at = await page.evaluate(() => {
        const host = [...document.body.children].find(
          (e) => e.tagName === 'DIV' && getComputedStyle(e).position === 'fixed'
        )
        const b = host?.getBoundingClientRect()
        return b && { x: b.x, y: b.y, w: b.width, h: b.height }
      })
      assert.ok(at && at.w > 20 && at.h > 20, 'no small button')
      await page.mouse.click(at.x + at.w / 2, at.y + at.h / 2)
      await frame.waitFor({ state: 'visible' })
      await play(page, f, root, press)
      await f.locator('#gros-email').waitFor()
      await shot('3-email')
      const submit = f.locator('.gros-submit')
      const box = await submit.boundingBox()
      const height = page.viewportSize().height
      assert.ok(
        box && box.y + box.height <= height + 1,
        'the sign-up button is below the screen'
      )
      const email = `${slug}-${size}@example.com`
      await f.locator('#gros-email').fill(email)
      await press(submit)
      // The phone number has its own page: given on a phone, skipped here.
      const skip = f.locator('.gros-skip')
      await skip.or(f.locator('.gros-success-heading')).first().waitFor()
      const asked = await skip.isVisible()
      if (asked)
        if (onScreen) {
          await f.locator('#gros-phone').fill('555 123 4567')
          await press(f.locator('.gros-submit-phone'))
        } else await press(skip)
      await f.locator('[data-gros-section="success"]').waitFor()
      await shot('4-done')
      const code = f.locator('.gros-code-text')
      if (onScreen) assert.equal((await code.textContent()).trim(), 'WELCOME10')
      else assert.equal(await code.filter({ visible: true }).count(), 0)
      const s = await state()
      const mine = s.signups.filter((x) => x.email === email)
      assert.equal(mine.length, 1)
      if (onScreen && asked) assert.equal(mine[0].phone, '+15551234567')
      ok(
        `${where}: closed, reopened, played, signed up, code ${onScreen ? 'shown' : 'emailed'}`
      )
    } catch (error) {
      await shot('failed').catch(() => {})
      problems.push(`${where}: ${String(error.message).split('\n')[0]}`)
    }
    await ctx.close()
  }
  // Four visitors at a time.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (visits.length) await walk(visits.shift())
    })
  )
  assert.deepEqual(problems, [])

  await browser.close()
  console.log(results.join('\n'))
})().catch((e) => {
  console.log(results.join('\n'))
  console.error('FAILED:', e)
  process.exit(1)
})
