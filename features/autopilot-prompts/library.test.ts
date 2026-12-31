// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { industries } from '@/features/intelligence/taxonomy'
import {
  checkCard,
  leftOut,
  maxStrategies,
  originalCards,
  promptLibrary,
  promptsFor,
  type IndustryCard,
  type SavedPrompt,
  type StrategyCard
} from './library'
import { generalKey } from './limits'
import { readAutopilotPrompts } from './read'

const industry = (change: Partial<IndustryCard> = {}): IndustryCard => ({
  kind: 'industry',
  name: 'Coffee',
  text: 'Write in the morning.',
  off: false,
  words: ['coffee', 'espresso'],
  ...change
})
const strategy = (change: Partial<StrategyCard> = {}): StrategyCard => ({
  kind: 'strategy',
  name: 'Fresh roast',
  when: 'A new roast is in.',
  text: 'Say which roast.',
  off: false,
  industries: null,
  ...change
})
const saved = (key: string, card: unknown, revision = 1): SavedPrompt => ({
  key,
  card,
  revision
})
const cafe = {
  industry: 'food_drink' as const,
  words: 'Sells coffee beans, and mugs.'
}

describe('the Autopilot prompts (AUTO-PROMPT-001)', () => {
  it('GROS’s own all pass its own checks, one for every industry', () => {
    for (const [key, card] of originalCards)
      expect([key, checkCard(key, card)]).toEqual([key, { card }])
    for (const i of industries)
      expect(originalCards.has(`industry-${i}`)).toBe(true)
    const on = [...originalCards.values()].filter((c) => c.kind === 'strategy')
    expect(on.length).toBeLessThan(maxStrategies)
  })

  it('says what is wrong with a card', () => {
    const error = (key: string, card: unknown) => checkCard(key, card)
    expect(error('own-1', strategy({ when: ' ' }))).toEqual({
      error: 'Say when to use it.'
    })
    expect(error('own-1', industry({ words: [] }))).toEqual({
      error: 'Write at least one word for what these stores sell.'
    })
    expect(error(generalKey, industry({ off: true }))).toHaveProperty('error')
    expect(error('own-1', industry({ words: ['&&'] }))).toHaveProperty('error')
    // Nothing chosen is never quietly every store.
    expect(error('own-1', strategy({ industries: [] }))).toEqual({
      error: 'Choose at least one industry, or every store.'
    })
    // A key keeps its kind, and only a known or an own key is saved.
    expect(error('industry-pet', strategy())).toHaveProperty('error')
    expect(error('strategy-unknown', strategy())).toHaveProperty('error')
    expect(
      checkCard('own-1', industry({ words: ['Coffee', 'coffee'] }))
    ).toEqual({ card: industry({ words: ['coffee'] }) })
  })

  it('uses what an admin saved, and the original when it cannot be read', () => {
    const mine = { ...originalCards.get('industry-pet')!, text: 'Be funny.' }
    const pet = (card: unknown) =>
      promptsFor(promptLibrary([saved('industry-pet', card, 2)]), {
        industry: 'pet',
        words: ''
      }).text
    expect(pet(mine)).toContain('Be funny.')
    expect(pet({ kind: 'industry' })).toContain('the animal is the hero')
    expect(pet(null)).toContain('the animal is the hero')
  })

  it('an own industry wins by its words, whole words only', () => {
    const library = promptLibrary([saved('own-1', industry())])
    expect(promptsFor(library, cafe).industry).toEqual({
      key: 'own-1',
      name: 'Coffee'
    })
    expect(
      promptsFor(library, { ...cafe, words: 'Coffeecake tins' }).industry.key
    ).toBe('industry-food_drink')
    const off = promptLibrary([
      saved('own-1', industry({ off: true })),
      saved('industry-food_drink', {
        ...originalCards.get('industry-food_drink')!,
        off: true
      })
    ])
    expect(promptsFor(off, cafe).industry.key).toBe(generalKey)
  })

  it('gives the strategies of the store’s industry first, never one that is off or for others', () => {
    const library = promptLibrary([
      saved('own-1', industry()),
      saved('own-2', strategy({ name: 'Any store' })),
      saved('own-3', strategy({ name: 'Off', off: true })),
      saved('own-4', strategy({ name: 'Pets', industries: ['industry-pet'] })),
      saved(
        'own-5',
        strategy({ name: 'Wide', industries: ['industry-food_drink'] })
      ),
      saved('own-6', strategy({ name: 'Niche', industries: ['own-1'] }))
    ])
    const { strategies, text } = promptsFor(library, cafe)
    expect(strategies.slice(0, 3).map((s) => s.name)).toEqual([
      'Niche',
      'Wide',
      'Any store'
    ])
    expect(strategies).toHaveLength(maxStrategies)
    // Thirteen fit this store, so the last one is said to be left out.
    expect([...leftOut(promptLibrary())]).toEqual([])
    const more = Array.from({ length: 3 }, (_, i) =>
      saved(`own-${i}`, strategy({ name: `Mine ${i}` }))
    )
    expect([...leftOut(promptLibrary(more))]).toEqual(['strategy-story'])
    expect(strategies.map((s) => s.name)).not.toContain('Off')
    expect(strategies.map((s) => s.name)).not.toContain('Pets')
    // Every key it may name is in the text, with the limits last.
    for (const s of strategies) expect(text).toContain(`[${s.key}] ${s.name}`)
    expect(text).toMatch(/never wins over the store owner’s own rules/)
    expect(text).toContain('own writing style decides how the words sound')
  })
})

describe('readAutopilotPrompts', () => {
  const select = vi.fn()
  const db = { from: () => ({ select }) } as never
  beforeEach(() => select.mockReset())

  it('gives the text and a version that changes with it', async () => {
    select.mockResolvedValueOnce({ data: [], error: null })
    const before = await readAutopilotPrompts(db, cafe)
    select.mockResolvedValueOnce({
      data: [saved('own-1', industry())],
      error: null
    })
    const after = await readAutopilotPrompts(db, cafe)
    expect(before.version).toMatch(/^[0-9a-f]{12}$/)
    expect(after.version).not.toBe(before.version)
    expect(await readAutopilotPrompts(null, cafe)).toEqual(before)
  })

  it('throws when the prompts cannot be read', async () => {
    select.mockResolvedValue({ data: null, error: { code: '08006' } })
    await expect(readAutopilotPrompts(db, cafe)).rejects.toEqual({
      code: '08006'
    })
  })
})
