import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bareDocument, slimDocument } from './bare-document'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup, publishBlockers } from './build'
import { compileTemplate, parseSchema } from './compile'
import { popupRuntime } from './runtime'
import { libraryOrder, libraryStyles } from './samples/library'
import { splitStyles } from './samples/split'
import { documentSteps, popupSteps } from './steps'

/** POP-LIB-050: the popups kept from the owner's 100 concepts. */

const brand = (extra: Partial<BrandInputs> = {}): BrandInputs => ({
  brandName: 'Field & Co',
  domain: 'shop.example.com',
  logo: null,
  colors: ['#0b7a3b'],
  fonts: [],
  photos: [],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 20,
  lists: [],
  privacyUrl: 'https://shop.example.com/privacy',
  ...extra
})
const compiled = (slug: string) => {
  const s = libraryStyles.find((x) => x.slug === slug)!
  return compileTemplate({
    html: s.html,
    css: s.css,
    schema: parseSchema(s.schema)
  })
}
const made = (slug: string, inputs = brand()) => {
  const s = libraryStyles.find((x) => x.slug === slug)!
  const c = compiled(slug).compiled
  const { content } = generateContent(c, inputs, {
    askFirst: s.category === 'Questions'
  })
  return { compiled: c, content }
}
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!
const step = () => $('.gros-root').dataset.step
const open = (slug: string) => {
  const m = made(slug)
  document.body.innerHTML = buildPopup(m.compiled, m.content, {
    brandName: 'Field & Co',
    mode: 'live'
  }).markup
  new Function(popupRuntime)()
}

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261231210000_popup_library.sql'),
  'utf8'
)
const quoted = [...sql.matchAll(/\$seed\$([\s\S]*?)\$seed\$/g)].map(
  (m) => m[1]!
)

describe('the library', () => {
  it('has each style once, in one order with the first three', () => {
    const slugs = libraryStyles.map((s) => s.slug)
    expect(slugs.length).toBeGreaterThanOrEqual(44)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(libraryStyles.map((s) => s.id)).size).toBe(slugs.length)
    expect([...libraryOrder].sort()).toEqual(
      [...slugs, ...splitStyles.map((s) => s.slug)].sort()
    )
  })

  it.each(libraryStyles.map((s, i) => [s.slug, i] as const))(
    '%s compiles cleanly and is stored as it is',
    (slug, i) => {
      const style = libraryStyles[i]!
      const { compiled: c, issues } = compiled(slug)
      expect(issues.filter((x) => x.severity !== 'note')).toEqual([])
      const [html, css, schema, stored] = quoted.slice(i * 5)
      expect(html).toBe(style.html)
      expect(css).toBe(style.css)
      expect(JSON.parse(schema!)).toEqual(style.schema)
      expect(parseSchema(style.schema)).toEqual(style.schema)
      expect(JSON.parse(stored!)).toEqual(c)
      expect(c.interaction.kind).toBe(
        style.category === 'Game' ? 'reveal' : 'none'
      )
      expect(style.description.length).toBeLessThan(90)
    }
  )

  it.each(libraryStyles.map((s) => [s.slug]))(
    '%s can be walked: its document says the pages it has',
    (slug) => {
      const { compiled: c, content } = made(slug, brand())
      const { document } = buildPopup(c, content, {
        brandName: 'Shop',
        mode: 'preview'
      })
      expect(documentSteps(document)).toEqual(popupSteps(c, content))
    }
  )

  it('tells shoppers nothing untrue: no invented numbers, clocks or odds', () => {
    for (const s of libraryStyles) {
      const words = [
        s.schema.copy!.heading,
        s.schema.copy!.body,
        s.schema.copy!.nextLabel ?? ''
      ].join(' ')
      expect(words, s.slug).not.toMatch(
        /%|people joined|only \d+ left|minutes|hurry|bigger|chance|odds/i
      )
    }
  })

  it.each(['spin-to-win', 'mystery-offer', 'before-you-go'])(
    '%s cannot go live without an offer to give',
    (slug) => {
      const { compiled: c, content } = made(slug, brand({ codes: [] }))
      expect(
        publishBlockers(c, content, new Set()).map((b) => b.field)
      ).toContain('offer')
    }
  )
})

describe('playing', () => {
  const sent: { type: string }[] = []
  beforeEach(() => {
    vi.useFakeTimers()
    sent.length = 0
    vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => {
      sent.push(m as { type: string })
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const tap = (el: HTMLElement, detail: number) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
  const games = libraryStyles.filter((s) => s.category === 'Game')

  it.each(games.map((s) => [s.slug]))(
    '%s ends in the reward, from its button alone',
    (slug) => {
      open(slug)
      const picks = Number($('.gros-root').dataset.picks)
      for (let i = 0; i < picks; i++) $('.gros-next').click()
      expect(step()).toBe('game')
      vi.advanceTimersByTime(5100)
      expect(step()).toBe('won')
      expect($('#gros-won-title').textContent).toBe('You’ve won 10% OFF')
    }
  )

  it('lets the wheel finish before the reward opens', () => {
    open('spin-to-win')
    tap($('[data-gros-card]'), 1)
    vi.advanceTimersByTime(3500)
    expect(step()).toBe('game')
    vi.advanceTimersByTime(1000)
    expect(step()).toBe('won')
  })

  it.each(['scratch-card', 'press-and-hold'])(
    '%s does not open on a plain tap',
    (slug) => {
      open(slug)
      tap($('[data-gros-card]'), 1)
      vi.advanceTimersByTime(3000)
      expect(step()).toBe('game')
    }
  )

  it('opens after a full hold, and starts again when let go early', () => {
    open('press-and-hold')
    const card = $('[data-gros-card]')
    const press = (type: string) =>
      card.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
    press('pointerdown')
    expect($('.gros-root').className).toContain('gros-holding')
    vi.advanceTimersByTime(900)
    press('pointerup')
    vi.advanceTimersByTime(3000)
    expect(step()).toBe('game')
    press('pointerdown')
    vi.advanceTimersByTime(1500)
    vi.advanceTimersByTime(1600)
    expect(step()).toBe('won')
  })

  it('asks a quiz’s own questions, then the email', () => {
    const { compiled: c, content } = made('product-finder')
    expect(content.questions.map((q) => q.text)).toEqual([
      'What are you shopping for?',
      'How often would you use it?',
      'What matters most to you?'
    ])
    expect(popupSteps(c, content)[0]).toBe('ask')
    open('this-or-that')
    expect(document.querySelector('.gros-progress')).toBeNull()
    $('.gros-option').click()
    vi.advanceTimersByTime(400)
    expect(step()).toBe('signup')
  })

  it('keeps a mystery offer secret until the email is in', () => {
    open('mystery-offer')
    const said = () =>
      [...$(`[data-gros-section="${step()}"]`).children]
        .filter((e) => !e.querySelector('.pz-none') && !e.matches('.pz-none'))
        .map((e) => e.textContent)
        .join(' ')
    expect(said()).not.toMatch(/10|discount code/)
    $('.gros-go').click()
    expect(step()).toBe('signup')
    expect(said()).not.toContain('10')
    expect($('[data-gros-section="phone"]').textContent).toContain('10% OFF')
  })

  it('asks "Want 10% off?" as a question', () => {
    open('yes-or-no')
    expect($('#gros-title').textContent).toBe('Want 10% OFF?')
  })
})

describe('light pictures', () => {
  it('sends the script once and puts it back byte for byte', () => {
    const { compiled: c, content } = made('spin-to-win')
    const { document: doc } = buildPopup(c, content, {
      brandName: 'Field & Co',
      mode: 'preview'
    })
    const slim = slimDocument(doc)
    expect(slim).not.toContain(popupRuntime)
    expect(slim.length).toBeLessThan(doc.length - 15_000)
    expect(bareDocument(slim)).toBe(bareDocument(doc))
  })
})
