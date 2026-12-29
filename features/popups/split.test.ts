import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
import { compileTemplate, parseSchema } from './compile'
import { popupRuntime } from './runtime'
import { splitStyles } from './samples/split'
import { accentColor, headlineParts } from './split'
import { popupSteps } from './steps'
import { slotDefaults } from './slots'

/** POP-SPLIT-001: the owner's own layout, one thing per page. */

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

const made = (slug: string, inputs = brand()) => {
  const style = splitStyles.find((s) => s.slug === slug)!
  const { compiled } = compileTemplate({
    html: style.html,
    css: style.css,
    schema: parseSchema(style.schema)
  })
  const { content } = generateContent(compiled, inputs, {
    askFirst: slug === 'quick-quiz'
  })
  return { compiled, content }
}

const sent: { type: string; [k: string]: unknown }[] = []
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!
const step = () => $('.gros-root').dataset.step
const open = ({ compiled, content }: ReturnType<typeof made>) => {
  document.body.innerHTML = buildPopup(compiled, content, {
    brandName: 'Field & Co',
    mode: 'live'
  }).markup
  new Function(popupRuntime)()
}
const answer = (extra: Record<string, unknown> = {}) =>
  window.dispatchEvent(
    new MessageEvent('message', {
      source: window,
      data: {
        gros: 'popup',
        v: 1,
        type: 'result',
        ok: true,
        state: 'received',
        code: null,
        doubleOptIn: false,
        ...extra
      }
    })
  )
const signUp = () => {
  $<HTMLInputElement>('#gros-email').value = 'ana@example.com'
  $('.gros-submit').click()
}
const submits = () => sent.filter((m) => m.type === 'submit')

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

describe('the pages', () => {
  it.each([
    ['pick-a-card', ['game', 'won', 'signup', 'phone', 'success']],
    ['quick-quiz', ['ask', 'signup', 'phone', 'success']],
    ['welcome-offer', ['hook', 'signup', 'phone', 'success']]
  ])('%s has one thing per page', (slug, pages) => {
    const { compiled, content } = made(slug)
    expect(popupSteps(compiled, content)).toEqual(pages)
    open({ compiled, content })
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-gros-section]')].map(
        (s) => s.dataset.grosSection
      )
    ).toEqual(expect.arrayContaining(pages))
    expect(step()).toBe(pages[0])
  })

  it('has no phone page when the owner turns phone numbers off', () => {
    const { compiled, content } = made('welcome-offer')
    const off = { ...content, sms: { enabled: false } }
    expect(popupSteps(compiled, off)).toEqual(['hook', 'signup', 'success'])
    open({ compiled, content: off })
    $('.gros-go').click()
    signUp()
    answer()
    expect(step()).toBe('success')
  })

  it('leaves other layouts as they are', () => {
    const { compiled } = compileTemplate({ html: '<b>Hi</b>', css: '' })
    expect(
      popupSteps(compiled, { questions: [], sms: { enabled: true } })
    ).toEqual(['signup', 'success'])
  })
})

describe('a visit', () => {
  it('turns one card over, shows the reward, saves the email, then asks the phone', () => {
    open(made('pick-a-card'))
    const cards = document.querySelectorAll<HTMLElement>('[data-gros-card]')
    expect(cards).toHaveLength(6)
    cards[4]!.click()
    vi.advanceTimersByTime(1200)
    expect(step()).toBe('won')
    expect($('#gros-won-title').textContent).toBe('You’ve won 10% OFF')
    $('[data-gros-section="won"] .gros-go').click()
    expect(step()).toBe('signup')
    signUp()
    expect(submits()).toEqual([
      expect.objectContaining({
        email: 'ana@example.com',
        phone: null,
        smsConsent: false
      })
    ])
    answer({ state: 'requested', doubleOptIn: true })
    expect(step()).toBe('phone')
    $<HTMLInputElement>('#gros-phone').value = '(555) 123-4567'
    $('.gros-submit-phone').click()
    expect(submits()[1]).toMatchObject({
      email: 'ana@example.com',
      phone: '+15551234567',
      smsConsent: true
    })
    // The second answer is about the phone: the first one still counts.
    answer({ state: 'duplicate' })
    expect(step()).toBe('success')
    expect($('.gros-already').hidden).toBe(true)
    expect($('.gros-confirm').hidden).toBe(false)
  })

  it('turns a card over from the button too, so it is never a dead end', () => {
    open(made('pick-a-card'))
    $('.gros-next').click()
    vi.advanceTimersByTime(1200)
    expect(step()).toBe('won')
  })

  it.each([
    ['AU', '+61', '0412 345 678', '+61412345678'],
    ['US', '+1', '1 555 123 4567', '+15551234567'],
    ['typed with +', '+1', '+44 7700 900123', '+447700900123'],
    ['typed with 00', '+1', '0044 7700 900123', '+447700900123']
  ])('reads a phone number: %s', (_, dial, typed, wanted) => {
    open(made('welcome-offer'))
    $('.gros-go').click()
    signUp()
    answer()
    $<HTMLSelectElement>('#gros-dial').value = dial
    $<HTMLInputElement>('#gros-phone').value = typed
    $('.gros-submit-phone').click()
    expect(submits()[1]!.phone).toBe(wanted)
  })

  it('asks again for a number that is too short, and sends nothing', () => {
    open(made('welcome-offer'))
    $('.gros-go').click()
    signUp()
    answer()
    $<HTMLInputElement>('#gros-phone').value = '555'
    $('.gros-submit-phone').click()
    expect(submits()).toHaveLength(1)
    expect($('#gros-phone-error').hidden).toBe(false)
  })

  it('welcomes a visitor who skips the phone page', () => {
    open(made('welcome-offer'))
    $('.gros-go').click()
    signUp()
    answer()
    $('.gros-skip').click()
    expect(step()).toBe('success')
    expect(submits()).toHaveLength(1)
  })

  it('counts closing on the phone page as done: the email is saved', () => {
    open(made('welcome-offer'))
    $('.gros-go').click()
    signUp()
    answer()
    $('.gros-close').click()
    expect(sent.at(-1)).toMatchObject({ type: 'close', reason: 'done' })
  })

  it('does not ask a known address for its phone', () => {
    open(made('welcome-offer'))
    $('.gros-go').click()
    signUp()
    answer({ state: 'duplicate' })
    expect(step()).toBe('success')
    expect($('.gros-already').hidden).toBe(false)
  })
})

describe('the words', () => {
  it('never promises a discount the store does not give', () => {
    for (const { slug } of splitStyles) {
      const { compiled, content } = made(slug, brand({ codes: [] }))
      const { markup } = buildPopup(compiled, content, {
        brandName: 'Field & Co',
        mode: 'live'
      })
      const text = new DOMParser().parseFromString(markup, 'text/html').body
        .textContent!
      expect(text).not.toMatch(/\d\s*%|discount|You’ve won/i)
    }
  })

  it('points at the inbox only when a code is emailed', () => {
    open(made('welcome-offer'))
    expect(document.querySelector('.gros-spam')).not.toBeNull()
    open(made('welcome-offer', brand({ codes: [] })))
    expect(document.querySelector('.gros-spam')).toBeNull()
  })

  it('shows the phone wording in full beside the button', () => {
    open(made('welcome-offer'))
    const words = $('#gros-sms-words').textContent!
    expect(words).toContain('from Field & Co')
    expect(words).toContain('Consent is not a condition of purchase')
    expect(words).toContain('STOP')
  })

  it('escapes the brand’s name', () => {
    const { compiled, content } = made(
      'welcome-offer',
      brand({ brandName: '<img src=x onerror=alert(1)>' })
    )
    const { markup } = buildPopup(compiled, content, {
      brandName: '<img src=x onerror=alert(1)>',
      mode: 'live'
    })
    expect(markup).not.toContain('<img src=x')
  })

  it('puts the part that matters in the brand’s colour', () => {
    expect(headlineParts('You’ve got 10% off', ['10% off'])).toEqual({
      lead: 'You’ve got',
      accent: '10% OFF'
    })
    expect(headlineParts('Try your luck', [null])).toEqual({
      lead: '',
      accent: 'Try your luck'
    })
  })

  it('uses the text colour when the brand’s colour cannot be read', () => {
    const values = { ...slotDefaults, surface: '#ffffff', text: '#111111' }
    expect(accentColor({ ...values, primary: '#f7f3a0' })).toBe('#111111')
    expect(accentColor({ ...values, primary: '#0b7a3b' })).toBe('#0b7a3b')
  })
})
