import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
import { compileTemplate, parseSchema } from './compile'
import { questionLimits, type Question } from './content'
import { popupRuntime } from './runtime'
import { libraryStyles } from './samples/library'
import { moreStyles } from './samples/library-more'
import { splitStyles } from './samples/split'

/** POP-LIB-100: the rest of the owner's 100 popup ideas. */

const brand: BrandInputs = {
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
  privacyUrl: 'https://shop.example.com/privacy'
}
const styleOf = (slug: string) => moreStyles.find((s) => s.slug === slug)!
const compiled = (slug: string) => {
  const s = styleOf(slug)
  return compileTemplate({
    html: s.html,
    css: s.css,
    schema: parseSchema(s.schema)
  })
}
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!
const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)]
const step = () => $('.gros-root').dataset.step
const open = (slug: string, questions?: Question[]) => {
  const c = compiled(slug).compiled
  const { content } = generateContent(c, brand, {
    askFirst: styleOf(slug).category === 'Questions'
  })
  if (questions) content.questions = questions
  document.body.innerHTML = buildPopup(c, content, {
    brandName: 'Field & Co',
    mode: 'live'
  }).markup
  new Function(popupRuntime)()
}

const sql = readFileSync(
  join(
    process.cwd(),
    'supabase/migrations/20270101000100_popup_library_more.sql'
  ),
  'utf8'
)
const quoted = [...sql.matchAll(/\$seed\$([\s\S]*?)\$seed\$/g)].map(
  (m) => m[1]!
)

describe('the rest of the library', () => {
  it('adds 35 styles, none of them there before', () => {
    const every = [...libraryStyles, ...splitStyles, ...moreStyles]
    expect(moreStyles).toHaveLength(35)
    expect(quoted).toHaveLength(35 * 5)
    expect(new Set(every.map((s) => s.slug)).size).toBe(every.length)
    expect(new Set(every.map((s) => s.id)).size).toBe(every.length)
    expect(new Set(every.map((s) => s.title)).size).toBe(every.length)
  })

  it.each(moreStyles.map((s, i) => [s.slug, i] as const))(
    '%s compiles cleanly and is stored as it is',
    (slug, i) => {
      const style = moreStyles[i]!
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

  it('tells shoppers nothing untrue: no invented numbers, clocks or odds', () => {
    for (const s of moreStyles) {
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
})

describe('the new ways to play', () => {
  it('keeps only options that can be played', () => {
    const kept = (o: object) => parseSchema({ layout: 'split', ...o })
    expect(kept({ play: 'tap', taps: 500 }).taps).toBe(20)
    expect(kept({ play: 'order', order: [2, 1] }).order).toEqual([2, 1])
    expect(kept({ play: 'order', order: [1, 1] }).order).toBeUndefined()
    expect(kept({ taps: 5, order: [2, 1] })).not.toHaveProperty('taps')
  })
})

describe('playing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const tap = (el: HTMLElement) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  const games = moreStyles.filter((s) => s.category === 'Game')

  it.each(games.map((s) => [s.slug]))(
    '%s ends in the reward, from its button alone',
    (slug) => {
      open(slug)
      const picks = Number($('.gros-root').dataset.picks)
      for (let i = 0; i < picks; i++) {
        expect($('.gros-root').className).not.toContain('gros-revealed')
        $('.gros-next').click()
      }
      expect(step()).toBe('game')
      vi.advanceTimersByTime(5100)
      expect(step()).toBe('won')
      expect($('#gros-won-title').textContent).toBe('You’ve won 10% OFF')
    }
  )

  it('fills the circle one tap at a time', () => {
    open('tap-race')
    const card = $('[data-gros-card]')
    for (let i = 0; i < 9; i++) tap(card)
    vi.advanceTimersByTime(5100)
    expect(step()).toBe('game')
    expect($('.gros-root').style.getPropertyValue('--gros-tapped')).toBe('0.9')
    tap(card)
    vi.advanceTimersByTime(5100)
    expect(step()).toBe('won')
  })

  it('takes the letters only in the right order', () => {
    open('word-scramble')
    const cards = all('[data-gros-card]')
    tap(cards[0]!)
    expect($('.gros-root').dataset.picked ?? '0').toBe('0')
    vi.advanceTimersByTime(50)
    expect($('.gros-live').textContent).toBe('Not that one. Try another.')
    for (const i of [2, 3, 0, 1]) tap(cards[i]!)
    expect($('.gros-root').dataset.picked).toBe('4')
    vi.advanceTimersByTime(5100)
    expect(step()).toBe('won')
  })

  it('takes what was ranked first out of the next question', () => {
    open('rank-your-top-3')
    const left = (q: number) =>
      all(`[data-gros-question="${q}"] .gros-option`)
        .filter((o) => !o.hidden)
        .map((o) => o.textContent)
    const pick = (q: number, name: string) => {
      all(`[data-gros-question="${q}"] .gros-option`)
        .find((o) => o.textContent === name)!
        .click()
      vi.advanceTimersByTime(400)
    }
    pick(0, 'Price')
    expect(left(1)).toEqual(['Quality', 'Speed', 'Style'])
    pick(1, 'Style')
    expect(left(2)).toEqual(['Quality', 'Speed'])
    // Going back to change the first answer frees the others again.
    $('.gros-back').click()
    $('.gros-back').click()
    pick(0, 'Style')
    expect(left(1)).toEqual(['Quality', 'Price', 'Speed'])
  })

  it('never empties a question whose answers were edited', () => {
    open('rank-your-top-3', [
      { text: 'One?', options: ['Yes', 'No'] },
      { text: 'Two?', options: ['Yes', 'No'] },
      { text: 'Three?', options: ['Yes', 'Maybe', 'No'] }
    ])
    for (const q of [0, 1, 2]) {
      const left = all(`[data-gros-question="${q}"] .gros-option`).filter(
        (o) => !o.hidden
      )
      expect(left.length).toBe(q === 2 ? 3 : 2)
      left[0]!.click()
      vi.advanceTimersByTime(400)
    }
    expect(step()).toBe('signup')
  })

  it('says each choice by name', () => {
    open('word-scramble')
    expect(all('[data-gros-card]')[2]!.getAttribute('aria-label')).toBe(
      'G, choice 3 of 4'
    )
    open('claw-machine')
    expect($('[data-gros-card]').getAttribute('aria-label')).toBe('Play')
  })

  it('offers all twelve months', () => {
    expect(questionLimits.options).toBe(12)
    open('birthday-club')
    expect(all('.gros-option')).toHaveLength(12)
  })
})
