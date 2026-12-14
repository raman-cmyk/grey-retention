import { test, expect, type Page } from '@playwright/test'
import { generateContent } from '../../features/popups/brand-values'
import { buildPopup } from '../../features/popups/build'
import { compileTemplate, suggestSchema } from '../../features/popups/compile'
import {
  nineCardCss,
  nineCardHtml
} from '../../features/popups/samples/nine-card'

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
