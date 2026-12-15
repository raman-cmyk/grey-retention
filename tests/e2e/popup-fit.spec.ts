import { test, expect, type Page } from '@playwright/test'
import { generateContent } from '../../features/popups/brand-values'
import { buildPopup } from '../../features/popups/build'
import { compileTemplate, suggestSchema } from '../../features/popups/compile'
import {
  nineCardCss,
  nineCardHtml
} from '../../features/popups/samples/nine-card'
import {
  askFirstCss,
  askFirstHtml
} from '../../features/popups/samples/ask-first'

// POP-FIX-104: the nine-card game fits its box. Before and after the reveal,
// the whole popup (logo, heading, body, hint, 3×3 cards, claim button and
// "No thanks") is visible without scrolling inside it, on a desktop screen,
// in the editor's desktop preview and on a small phone. The popup keeps one
// height across its steps. Drawn straight from the renderer: no app needed.

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const template = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled

const { content } = generateContent(template, {
  brandName: 'Sample Store',
  domain: 'store.example.com',
  logo: 'https://cdn.example.com/logo.png',
  colors: ['#2f5d46'],
  fonts: [],
  photos: [{ url: 'https://cdn.example.com/photo.jpg', kind: 'lifestyle' }],
  codes: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 10,
  lists: []
})
// A long auto-filled body line, as the AI writes them.
content.values.body =
  'Join the Sample Store email list for new arrivals, members-only news, early access to seasonal collections and private sales every month.'

const sizes = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'editor desktop preview', width: 960, height: 640 },
  { name: 'mobile', width: 375, height: 667 }
]

const picture = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#cfd5cb"/></svg>`

async function draw(page: Page, mode: 'live' | 'preview') {
  await page.route('https://cdn.example.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: route.request().url().endsWith('logo.png')
        ? picture(320, 80)
        : picture(600, 800)
    })
  )
  const built = buildPopup(template, content, {
    brandName: 'Sample Store',
    mode
  })
  await page.setContent(built.document)
  await page.evaluate(() => document.fonts.ready)
}

/** Nothing is cut off and the popup itself does not scroll. */
async function expectAllVisible(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('.gros-dialog')!
    const box = dialog.getBoundingClientRect()
    const one = (selector: string) =>
      document.querySelector<HTMLElement>(selector)
    const parts: [string, HTMLElement | null][] = [
      ['logo', one('.gros-logo-wrap')],
      ['heading', one('[data-gros-section="game"] .gros-heading')],
      ['body', one('[data-gros-section="game"] .gros-text')],
      ['hint', one('[data-gros-section="game"] .gros-hint')],
      ['claim button', one('.gros-next')],
      ['No thanks', one('.gros-dismiss')],
      ...[...document.querySelectorAll<HTMLElement>('[data-gros-card]')].map(
        (el, i) => [`card ${i + 1}`, el] as [string, HTMLElement]
      )
    ]
    const cut = parts.flatMap(([name, el]) => {
      if (!el) return [`${name}: missing`]
      const r = el.getBoundingClientRect()
      if (r.height === 0 || getComputedStyle(el).display === 'none')
        return [`${name}: not shown`]
      const inside =
        r.top >= Math.max(box.top, 0) - 1 &&
        r.bottom <= Math.min(box.bottom, window.innerHeight) + 1
      return inside
        ? []
        : [`${name}: cut off (${Math.round(r.top)}–${Math.round(r.bottom)})`]
    })
    return {
      scrolls: dialog.scrollHeight > dialog.clientHeight + 1,
      cut,
      cards: document.querySelectorAll('[data-gros-card]').length
    }
  })
  expect(report.cards, label).toBe(9)
  expect(report.scrolls, `${label}: the popup scrolls inside itself`).toBe(
    false
  )
  expect(report.cut, label).toEqual([])
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chromium',
    'Each check sets its own screen size.'
  )
})

for (const size of sizes) {
  test(`POP-FIX-104 the nine-card game fits ${size.name} (${size.width}×${size.height}) before and after the reveal`, async ({
    page
  }) => {
    await page.setViewportSize(size)
    await draw(page, 'live')
    await expectAllVisible(page, `${size.name}, before playing`)

    const cards = page.locator('[data-gros-card]')
    for (const i of [0, 4, 8]) await cards.nth(i).click()
    const claim = page.getByRole('button', { name: 'Claim my reward' })
    await expect(claim).toBeVisible()
    await expect(claim).toBeFocused({ timeout: 3_000 })
    await expectAllVisible(page, `${size.name}, after the reveal`)
    const scrolled = await page.evaluate(
      () => document.querySelector<HTMLElement>('.gros-dialog')!.scrollTop
    )
    expect(scrolled, 'focus did not scroll the popup').toBe(0)
  })

  test(`POP-FIX-104 the popup keeps one height across its steps at ${size.name}`, async ({
    page
  }) => {
    await page.setViewportSize(size)
    await draw(page, 'preview')
    const height = () =>
      page.evaluate(
        () => document.querySelector<HTMLElement>('.gros-dialog')!.offsetHeight
      )
    const go = (step: string) =>
      page.evaluate((s) => {
        window.postMessage(
          { gros: 'popup', v: 1, type: 'preview_step', step: s },
          '*'
        )
      }, step)
    // Play first, so the reveal lock of the hidden game is switched on.
    const cards = page.locator('[data-gros-card]')
    for (const i of [0, 4, 8]) await cards.nth(i).click()
    const game = await height()
    for (const step of ['signup', 'success', 'game']) {
      await go(step)
      await expect(page.locator('.gros-root')).toHaveAttribute(
        'data-step',
        step
      )
      expect(Math.abs((await height()) - game), step).toBeLessThanOrEqual(1)
      if (step === 'signup') {
        // Nothing from the hidden game step covers the sign-up form.
        const free = await page.evaluate(() =>
          ['#gros-email', '.gros-submit'].every((selector) => {
            const el = document.querySelector<HTMLElement>(selector)!
            const r = el.getBoundingClientRect()
            return (
              document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2
              ) === el
            )
          })
        )
        expect(free, 'the sign-up form takes clicks').toBe(true)
        await page.getByRole('button', { name: 'Sign me up' }).click()
      }
    }
  })
}

// POP-FIX-106: the question template ("Ask first") has no game, so fit()
// does not run there. Its steps size themselves: no step scrolls inside the
// popup at desktop and phone sizes, and the tallest step (the five-option
// question) never makes another step reserve its height.
const askFirstTemplate = (() => {
  const draft = compileTemplate({ html: askFirstHtml, css: askFirstCss })
  return compileTemplate({
    html: askFirstHtml,
    css: askFirstCss,
    schema: suggestSchema(draft.compiled)
  }).compiled
})()
const askFirstContent = generateContent(
  askFirstTemplate,
  {
    brandName: 'Sample Store',
    domain: 'store.example.com',
    logo: 'https://cdn.example.com/logo.png',
    colors: ['#2f5d46'],
    fonts: [],
    photos: [{ url: 'https://cdn.example.com/photo.jpg', kind: 'lifestyle' }],
    codes: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        code: 'WELCOME10',
        percent: 10
      }
    ],
    maxDiscountPercent: 10,
    lists: []
  },
  { askFirst: true }
).content

/** The shown step: inside the popup and the screen, no inner scroll. */
async function expectStepFits(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('.gros-dialog')!
    const box = dialog.getBoundingClientRect()
    const step = document.querySelector<HTMLElement>(
      '.gros-body > .gros-step:not([hidden])'
    )
    const parts = step
      ? [
          ...step.querySelectorAll<HTMLElement>(
            '.gros-heading, .gros-q:not([hidden]) .gros-question, .gros-q:not([hidden]) .gros-option, #gros-email, .gros-submit, .gros-dismiss'
          )
        ].filter((el) => !el.closest('[hidden]'))
      : []
    const cut = parts.flatMap((el) => {
      const r = el.getBoundingClientRect()
      const inside =
        r.top >= Math.max(box.top, 0) - 1 &&
        r.bottom <= Math.min(box.bottom, window.innerHeight) + 1
      return inside
        ? []
        : [
            `${el.className || el.id}: cut off (${Math.round(r.top)}–${Math.round(r.bottom)})`
          ]
    })
    return {
      step: step?.dataset.grosSection ?? null,
      parts: parts.length,
      scrolls: dialog.scrollHeight > dialog.clientHeight + 1,
      cut
    }
  })
  expect(report.step, label).not.toBeNull()
  expect(report.parts, `${label}: nothing to check`).toBeGreaterThan(0)
  expect(report.scrolls, `${label}: the popup scrolls inside itself`).toBe(
    false
  )
  expect(report.cut, label).toEqual([])
}

for (const size of sizes.filter((s) => s.name !== 'editor desktop preview')) {
  test(`POP-FIX-106 the question template fits every step at ${size.name} (${size.width}×${size.height})`, async ({
    page
  }) => {
    await page.setViewportSize(size)
    await page.route('https://cdn.example.com/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: route.request().url().endsWith('logo.png')
          ? picture(320, 80)
          : picture(600, 800)
      })
    )
    const built = buildPopup(askFirstTemplate, askFirstContent, {
      brandName: 'Sample Store',
      mode: 'preview'
    })
    await page.setContent(built.document)
    await page.evaluate(() => document.fonts.ready)
    const root = page.locator('.gros-root')
    await expect(root).toHaveAttribute('data-step', 'ask')
    // Each question in turn, answered by its first option.
    const questions = askFirstContent.questions.length
    expect(questions).toBeGreaterThan(0)
    for (let i = 0; i < questions; i++) {
      const shown = page.locator(`[data-gros-question="${i}"]`)
      await expect(shown).toBeVisible()
      await expectStepFits(page, `${size.name}, question ${i + 1}`)
      await shown.locator('.gros-option').first().click()
    }
    await expect(root).toHaveAttribute('data-step', 'signup')
    await expectStepFits(page, `${size.name}, sign-up`)
    // Hidden steps take no room here (no fit() to keep a shared height).
    expect(
      await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '.gros-body > .gros-step[hidden]'
          )
        ].every((el) => getComputedStyle(el).display === 'none')
      )
    ).toBe(true)
    await page.evaluate(() =>
      window.postMessage(
        { gros: 'popup', v: 1, type: 'preview_step', step: 'success' },
        '*'
      )
    )
    await expect(root).toHaveAttribute('data-step', 'success')
    await expectStepFits(page, `${size.name}, success`)
  })
}

// POP-AUTO-101: "Fits desktop and phone" on the Ready to go live screen is
// the runtime's own report. A preview says `fit` with `ok` for the step it
// fitted; both styles fit every step at 1440×900 and 375×667.
for (const size of sizes.filter((s) => s.name !== 'editor desktop preview')) {
  for (const style of [
    { name: 'nine-card game', template, content },
    {
      name: 'question template',
      template: askFirstTemplate,
      content: askFirstContent
    }
  ])
    test(`POP-AUTO-101 the ${style.name} reports that it fits at ${size.name} (${size.width}×${size.height})`, async ({
      page
    }) => {
      await page.setViewportSize(size)
      await page.route('https://cdn.example.com/**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: route.request().url().endsWith('logo.png')
            ? picture(320, 80)
            : picture(600, 800)
        })
      )
      const built = buildPopup(style.template, style.content, {
        brandName: 'Sample Store',
        mode: 'preview'
      })
      await page.setContent(built.document)
      await page.evaluate(() => document.fonts.ready)
      // The frame posts to its parent; on its own page that is itself.
      await page.evaluate(() => {
        const w = window as unknown as { fits: { step: string; ok: boolean }[] }
        w.fits = []
        window.addEventListener('message', (e) => {
          if (e.data?.type === 'fit') w.fits.push(e.data)
        })
      })
      for (const step of ['ask', 'game', 'signup', 'success'])
        await page.evaluate((s) => {
          window.postMessage(
            { gros: 'popup', v: 1, type: 'preview_step', step: s },
            '*'
          )
        }, step)
      // A game keeps one height for all steps and is fitted on resize.
      await page.evaluate(() => window.dispatchEvent(new Event('resize')))
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { fits: unknown[] }).fits.length
          )
        )
        .toBeGreaterThan(0)
      const fits = await page.evaluate(
        () =>
          (window as unknown as { fits: { step: string; ok: boolean }[] }).fits
      )
      expect(
        fits.filter((f) => !f.ok),
        JSON.stringify(fits)
      ).toEqual([])
      // A live popup never reports.
      const live = buildPopup(style.template, style.content, {
        brandName: 'Sample Store',
        mode: 'live'
      })
      await page.setContent(live.document)
      const heard = await page.evaluate(
        () =>
          new Promise<number>((done) => {
            let n = 0
            window.addEventListener('message', (e) => {
              if (e.data?.type === 'fit') n++
            })
            window.dispatchEvent(new Event('resize'))
            setTimeout(() => done(n), 300)
          })
      )
      expect(heard).toBe(0)
    })
}

// POP-IMG-101: phones keep the popup's photo as a short strip above the
// words (cropped around its subject); it is dropped only when the popup
// still cannot fit after the words and spacing were tightened.
test('POP-IMG-101 a phone shows the photo as a strip above the sign-up form', async ({
  page
}) => {
  const simple = compileTemplate({
    html: '<p>{{gros:body}}</p>',
    css: ''
  }).compiled
  const withPhoto = generateContent(simple, {
    brandName: 'Sample Store',
    domain: 'store.example.com',
    logo: 'https://cdn.example.com/logo.png',
    colors: ['#2f5d46'],
    fonts: [],
    photos: [
      {
        url: 'https://cdn.example.com/photo.jpg',
        kind: 'lifestyle',
        source: 'site',
        check: {
          hasText: false,
          textCoverage: 0,
          type: 'lifestyle',
          hasBadgesOrArrows: false,
          hasWatermark: false,
          focalX: 0.5,
          focalY: 0.3
        }
      }
    ],
    codes: [],
    maxDiscountPercent: null,
    lists: []
  }).content
  await page.setViewportSize({ width: 375, height: 667 })
  await page.route('https://cdn.example.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: route.request().url().endsWith('logo.png')
        ? picture(320, 80)
        : picture(600, 800)
    })
  )
  const built = buildPopup(simple, withPhoto, {
    brandName: 'Sample Store',
    mode: 'live'
  })
  await page.setContent(built.document)
  await page.evaluate(() => document.fonts.ready)
  const report = await page.evaluate(() => {
    const media = document.querySelector<HTMLElement>('.gros-media')
    const dialog = document.querySelector<HTMLElement>('.gros-dialog')!
    const email = document.querySelector<HTMLElement>('#gros-email')!
    const m = media?.getBoundingClientRect()
    const e = email.getBoundingClientRect()
    return {
      shown: !!media && getComputedStyle(media).display !== 'none',
      height: m ? Math.round(m.height) : 0,
      above: m ? m.bottom <= e.top + 1 : false,
      scrolls: dialog.scrollHeight > dialog.clientHeight + 1,
      emailInside: e.bottom <= window.innerHeight + 1
    }
  })
  expect(report.shown, 'the photo is shown on a phone').toBe(true)
  expect(report.height).toBeGreaterThanOrEqual(60)
  expect(report.height).toBeLessThanOrEqual(140)
  expect(report.above, 'the strip sits above the form').toBe(true)
  expect(report.scrolls).toBe(false)
  expect(report.emailInside).toBe(true)
})
