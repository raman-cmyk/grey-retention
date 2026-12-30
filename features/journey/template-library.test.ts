import { describe, expect, it } from 'vitest'
import { flowKinds, flowPlanSchema, messagesOf, recipes } from './recipes'
import {
  checkCard,
  movedOrder,
  originalCards,
  originalKey,
  planFor,
  storeTemplates,
  templateKeySchema,
  templateLibrary,
  type TemplateCard
} from './template-library'
import { templateFor, templates } from './templates'

const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
const own = `own-${id}`
const cart = originalCards.get('cart')!
const saved = (card: Partial<TemplateCard>, key = 'cart', revision = 2) => ({
  key,
  revision,
  card: { ...cart, ...card }
})
const changed = (
  change: (messages: TemplateCard['messages']) => void,
  card = cart
) => {
  const copy = structuredClone(card)
  change(copy.messages)
  return checkCard(copy)
}

describe('the flow templates admins manage (FLOW-TEMPLATES-001)', () => {
  it('starts from GROS’s own, each one valid as it is and the same flow', () => {
    expect(originalCards.size).toBe(29)
    for (const [key, card] of originalCards) {
      expect([key, checkCard(card)]).toEqual([key, { card }])
      const texts = card.messages.some((m) => m.channel === 'text')
      expect(key).toBe(originalKey(card.kind, texts))
      const plan = planFor(card)
      expect(flowPlanSchema.parse(plan)).toEqual(plan)
      expect(JSON.stringify(plan)).not.toContain('example')
      // Saved without a change, it builds what the recipe builds.
      const facts = (from: ReturnType<typeof messagesOf>) =>
        from.map(({ step, ...m }) => ({
          ...m,
          said: [
            step.title,
            step.goal,
            step.angle,
            step.products,
            step.offer,
            step.reader
          ]
        }))
      expect(facts(messagesOf(card.kind, texts, plan))).toEqual(
        facts(messagesOf(card.kind, texts))
      )
    }
  })

  it('shows stores what was saved, without the hidden ones', () => {
    const library = templateLibrary([
      saved({ name: 'My cart' }),
      saved({ name: 'Brand new' }, own, 1),
      saved({ hidden: true, kind: 'browse' }, 'browse')
    ])
    const shown = storeTemplates(library)
    expect(shown.find((t) => t.key === 'cart')).toMatchObject({
      name: 'My cart',
      revision: 2
    })
    expect(shown.at(-1)).toMatchObject({ key: own, name: 'Brand new' })
    expect(shown.some((t) => t.key === 'browse')).toBe(false)
    expect(shown).toHaveLength(29)
    // The originals carry no version: they build from the app's recipe.
    expect(templates.every((t) => t.revision === undefined)).toBe(true)
    // With the only one hidden, the journey has none to offer for it.
    expect(templateFor(recipes.browse.slot, shown)).toBeNull()
  })

  it('falls back to the original when a saved card cannot be used', () => {
    const library = templateLibrary([
      { key: 'cart', revision: 4, card: { name: 'Half a card' } },
      saved({ kind: 'browse' }, 'checkout', 3),
      { key: own, revision: 2, card: null }
    ])
    expect(library).toHaveLength(29)
    expect(library.find((t) => t.key === 'cart')).toMatchObject({
      card: cart,
      changed: false,
      revision: 4
    })
    expect(library.find((t) => t.key === 'checkout')).toMatchObject({
      changed: false
    })
  })

  it('keeps an order, and moves a template inside its own menu', () => {
    const library = templateLibrary([], ['cart-text', 'cart'])
    expect(library.slice(0, 3).map((t) => t.key)).toEqual([
      'cart-text',
      'cart',
      'checkout'
    ])
    const order = movedOrder(library, 'checkout', 'later')!
    expect(
      templateLibrary([], order)
        .filter((t) => t.card.group === 'checkout')
        .map((t) => t.key)
    ).toEqual(['checkout-text', 'checkout'])
    expect(movedOrder(library, 'cart-text', 'earlier')).toBeNull()
  })

  it('puts messages in the order they are sent, and keeps every rule', () => {
    const sorted = changed((m) => (m[0]!.waitHours = 40))
    expect(
      'card' in sorted && sorted.card.messages.map((m) => m.waitHours)
    ).toEqual([24, 40])
    expect(changed((m) => (m[0]!.waitHours = 24))).toMatchObject({
      error: expect.stringContaining('has to go out before Email 2')
    })
    expect(changed((m) => (m[1]!.title = ' '))).toEqual({
      error: 'Message 2: Say what it is about.'
    })
    const text = originalCards.get('cart-text')!
    expect(changed((m) => (m[1]!.waitHours = 100), text)).toMatchObject({
      error: expect.stringContaining('first 48 hours')
    })
    expect(changed((m) => m.splice(0, 2))).toHaveProperty('error')
  })

  it('takes a design in place of a headline, and drops what a flow cannot have', () => {
    const blank = (design?: string) =>
      changed((m) => {
        const [first] = m
        if (first?.channel !== 'email') return
        first.example = { ...first.example, title: '', design }
        first.products = 3
        first.offer = { pick: 'highest', angle: 'Say the code.' }
      })
    expect(blank()).toEqual({
      error: 'Message 1: Write a headline, or upload a design.'
    })
    const kept = blank(id)
    // A cart email is about the reader's product and never has a code.
    expect('card' in kept && planFor(kept.card)[0]).not.toHaveProperty('offer')
    expect('card' in kept && planFor(kept.card)[0]).not.toHaveProperty(
      'products'
    )
  })

  it('knows its keys', () => {
    for (const kind of flowKinds)
      expect(templateKeySchema.safeParse(kind).success).toBe(true)
    expect(templateKeySchema.safeParse(own).success).toBe(true)
    for (const bad of ['own-1', 'other', ''])
      expect(templateKeySchema.safeParse(bad).success).toBe(false)
  })
})
