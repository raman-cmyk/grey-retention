import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { sampleStoreSource } from '@/features/email-build/ports'
import {
  flowStepOf,
  isTextStep,
  messagesOf,
  recipes,
  recipeStep,
  textPlans,
  type FlowKind,
  type FlowStep
} from './recipes'
import {
  checkFlowText,
  flowTextBrief,
  flowTextInstructions,
  maxTextWords,
  plainText,
  tidyText
} from './text-step'

const kinds = Object.keys(textPlans) as FlowKind[]
const step = (kind: FlowKind, over: Partial<FlowStep> = {}): FlowStep => {
  const plan = messagesOf(kind, true)
  const i = plan.findIndex((m) => m.channel === 'text')
  return {
    flow: '00000000-0000-4000-8000-000000000901',
    kind,
    position: i + 1,
    of: plan.length,
    waitHours: plan[i]!.waitHours,
    waitMinutes: plan[i]!.waitMinutes,
    texts: true,
    pack: null,
    ...over
  }
}
const store = await sampleStoreSource.read('fixture')
const check = (words: string, kind: FlowKind = 'cart') =>
  checkFlowText(words, {
    step: step(kind),
    store,
    sendAt: '2026-12-29T10:00:00.000Z'
  }).map((issue) => issue.message)

describe('the plan of a flow with texts (FLOW-115)', () => {
  it.each(kinds)('%s keeps its emails and adds texts in order', (kind) => {
    const plan = messagesOf(kind, true)
    const at = plan.map((m) => m.waitHours * 60 + m.waitMinutes)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(new Set(at).size).toBe(at.length)
    expect(plan.length).toBeLessThanOrEqual(6)
    // The flow's own emails, each once and in their own order. Welcome has
    // two of its three, as the design shows it.
    const emails = plan.flatMap((m) => (m.email === null ? [] : [m.email]))
    expect(emails).toEqual(emails.map((_, i) => i))
    expect(emails).toHaveLength(
      kind === 'welcome' ? 2 : recipes[kind].steps.length
    )
    expect(plan.some((m) => m.channel === 'text')).toBe(true)
  })
  it('texts a person who left their checkout once', () => {
    expect(
      messagesOf('checkout', true).filter((m) => m.channel === 'text')
    ).toHaveLength(1)
  })
  it('knows a text job from an email job', () => {
    expect(isTextStep(step('cart'))).toBe(true)
    expect(isTextStep(step('cart', { position: 1 }))).toBe(false)
    // The same place in a flow of emails alone is an email.
    expect(isTextStep(step('cart', { texts: undefined }))).toBe(false)
    expect(isTextStep(null)).toBe(false)
    const stored = {
      journeyFlow: { ...step('cart'), pack: null }
    }
    expect(isTextStep(flowStepOf(stored))).toBe(true)
    expect(recipeStep(step('cart', { position: 3 }))).toBe(
      recipes.cart.steps[1]
    )
  })
})

describe('what Claude is told about a text', () => {
  it('has the time, the reader and the owner’s own words', () => {
    expect(
      flowTextBrief(
        step('welcome'),
        [
          { id: 'a', job: 'j', words: 'Warmer', state: 'open', undo: false },
          { id: 'b', job: 'j', words: 'Shorter', state: 'done', undo: true }
        ] as never,
        ['Another text']
      )
    ).toMatchObject({
      message: 2,
      of: 4,
      sent: expect.stringMatching(/^10 minutes after /),
      max_characters: maxTextWords,
      reader: { links_to: recipes.welcome.reader.link },
      other_texts: ['Another text'],
      changes: { asked: ['Warmer'], earlier: ['Shorter'] }
    })
  })
  it('names its own tool and none for a design', () => {
    expect(flowTextInstructions).toContain('submit_text')
    expect(flowTextInstructions).not.toMatch(/submit_design|preview_design/)
  })
})

describe('the checks of a text', () => {
  const good =
    'You left something in your cart. It is still there whenever you want to take another look.'
  it('takes plain words in the normal length', () => {
    expect(check(good)).toEqual([])
    expect(
      check(
        'A subscription payment did not go through. You can ignore this if you already fixed it.',
        'subfailed'
      )
    ).toEqual([])
  })
  it('sends the plain quotes and dashes a phone does', () => {
    expect(tidyText(' It’s  “yours”\n— still… ')).toBe(
      'It\'s "yours" - still...'
    )
  })
  it.each([
    ['', 'Write the words'],
    ['a'.repeat(maxTextWords + 1), 'at most'],
    ['Hi {{ first_name }}, your cart is here', 'plain words only'],
    ['Your cart is <b>here</b>', 'plain words only'],
    ['Your cart is\u200b here', 'plain words only'],
    ['Your cart is here 🎉', 'emoji'],
    ['Your cart: https://store.example/cart', 'link'],
    ['Your cart is at store.com now', 'link'],
    ['Your cart is here. Reply STOP to opt out', 'opt out'],
    ['Your cart is here. Unsubscribe any time', 'opt out'],
    ['Questions? Reply to this text', 'reply'],
    ['Your cart is here until midnight tonight', 'date or deadline'],
    ['Your cart is here for $24', 'prices'],
    ['Your cart is here, now 20% off', 'discount'],
    ['Use your promo code on your cart', 'discount'],
    ['Take 10 percent off your cart', 'discount'],
    ['Buy one get one free on your cart', 'discount'],
    ['Finish up and get ten dollars back', 'prices'],
    ['Your cart expires in 24 hours', 'deadline'],
    ['Your cart is here. Come back by Friday', 'deadline'],
    ['Last chance to see your cart', 'deadline'],
    ['Only 2 left. Your cart is here', 'stock'],
    ['Your pick is selling out fast', 'stock']
  ])('refuses "%s"', (words, why) => {
    expect(check(words).join(' ')).toContain(why)
  })
  it('refuses the store’s own name in front and a product by name', () => {
    expect(
      check(`${store.brand.name}: your cart is still here`).join(' ')
    ).toContain('Klaviyo adds it')
    const product = store.products.find((p) => p.title.trim().includes(' '))!
    expect(check(`The ${product.title} is still in your cart`)).toContain(
      'Name no product. The reader’s can be a different one.'
    )
  })
  it.each([
    'We answer every question within a day, so ask away.',
    'It ends in a smile. Come and see what we make.',
    'Made by hand, one at a time, in a small workshop.',
    'Everything here was made to last for years.'
  ])('takes "%s"', (words) => {
    expect(
      check(words, 'welcome').filter((m) => !m.includes('facts sheet'))
    ).toEqual([])
  })
  it('lets a store say what it sells, where the flow knows no product', () => {
    const product = store.products.find((p) => p.title.trim().includes(' '))!
    const words = `Come and see how we make ${product.title.toLowerCase()}`
    expect(check(words, 'welcome')).not.toContain(
      'Name no product. The reader’s can be a different one.'
    )
  })
  it.each([' - your cart is here', ' here. Your cart waits', ', your cart'])(
    'refuses the name in front as "%s"',
    (rest) => {
      expect(check(`${store.brand.name}${rest}`).join(' ')).toContain(
        'Klaviyo adds it'
      )
    }
  )
  it('knows the reader of a late text', () => {
    const late = flowTextBrief(step('substart')).reader
    expect(late.did).toContain('almost a month ago')
    expect(late.say.join()).not.toContain('box')
  })
  it('refuses what is not true for this reader', () => {
    expect(
      check('Thanks for the first look, here is your code inside', 'winback')
        .length
    ).toBeGreaterThan(0)
  })
  it('knows words that are safe in Klaviyo', () => {
    expect(plainText(good)).toBe(true)
    for (const bad of [null, '', 'a {b', 'a\nb', 'a'.repeat(200)])
      expect(plainText(bad)).toBe(false)
  })
})
