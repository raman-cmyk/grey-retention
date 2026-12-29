import { describe, expect, it, vi } from 'vitest'
import {
  lessonsBlock,
  maxRulesInPrompt,
  selectRules,
  type MemoryRule
} from '@/features/agents/memory'
import { decisionSchema } from '@/features/gros/agent-contract'
import { emptyCheckpoint } from '@/features/gros/agent-contract'
import { finalAnswer } from '@/features/gros/agent'
import { readAnswer } from '@/features/gros/answer'
import { brandWritingContext } from '@/features/client-design/copy'
import { ruleHeard, type RuleHeard } from './heard'
import { ruleOffer } from './rules'
import { cleanWords, hasWord, quotedWords, ruleKey, rulesAsData } from './words'

vi.mock('server-only', () => ({}))

const heard = (over: Partial<RuleHeard> = {}): RuleHeard => ({
  kind: 'dont',
  rule: 'Never say “cheap”.',
  words: ['cheap'],
  because: 'said_always',
  quote: 'never say cheap',
  earlier_quote: null,
  ...over
})
const said = (over = {}) => ({
  latest: 'Please never say  Cheap about us again',
  earlier: [] as string[],
  known: [] as string[],
  ...over
})

describe('when GROS may offer a hard rule', () => {
  it('offers it with the owner’s own words', () => {
    expect(ruleOffer(heard(), said())).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      kind: 'dont',
      rule: 'Never say “cheap”.',
      words: ['cheap'],
      said: 'never say cheap'
    })
    expect(ruleOffer(null, said())).toBeNull()
  })
  it('drops it when his latest message does not say it', () => {
    expect(
      ruleOffer(heard(), said({ latest: 'No 20% off in this email' }))
    ).toBeNull()
    // Said before, not now.
    expect(
      ruleOffer(heard(), said({ latest: 'ok', earlier: ['never say cheap'] }))
    ).toBeNull()
  })
  it('needs the earlier words too when he said it again', () => {
    const again = heard({
      because: 'said_again',
      earlier_quote: 'cheap sounds bad'
    })
    expect(ruleOffer(again, said())).toBeNull()
    expect(
      ruleOffer(again, said({ earlier: ['“Cheap sounds bad”, change it'] }))
    ).not.toBeNull()
    expect(
      ruleOffer(heard({ because: 'said_again' }), said({ earlier: ['x'] }))
    ).toBeNull()
  })
  it('never offers a rule he has, turned down or was offered', () => {
    expect(
      ruleOffer(heard(), said({ known: ['never say "CHEAP"'] }))
    ).toBeNull()
  })
  it('bans only words he wrote, and never for a do', () => {
    expect(
      ruleOffer(heard({ words: ['cheap', 'budget'] }), said())?.words
    ).toEqual(['cheap'])
    expect(ruleOffer(heard({ kind: 'do' }), said())?.words).toEqual([])
  })
  it('an odd offer never costs the answer', () => {
    expect(ruleHeard.parse({ kind: 'maybe' })).toBeNull()
    const decision = { message: 'Hi', tools: [], followUps: [], draft: null }
    expect(decisionSchema.parse({ ...decision, rule: { a: 1 } }).rule).toBe(
      null
    )
    expect(decisionSchema.parse(decision).rule).toBe(null)
  })
  it('keeps the offer in the saved answer', () => {
    const offer = ruleOffer(heard(), said())!
    const decision = { message: 'Done.', tools: [], followUps: [], draft: null }
    const saved = JSON.stringify(
      finalAnswer(decision, emptyCheckpoint(), undefined, offer)
    )
    expect(readAnswer(saved)?.rule).toEqual(offer)
    expect(
      readAnswer(JSON.stringify(finalAnswer(decision, emptyCheckpoint())))?.rule
    ).toBeUndefined()
  })
})

describe('the words code refuses', () => {
  it('takes the quoted words of a don’t', () => {
    expect(quotedWords('dont', 'Never say “cheap” or "20% off"')).toEqual([
      'cheap',
      '20% off'
    ])
    expect(quotedWords('do', 'Say “thank you”')).toEqual([])
    expect(quotedWords('dont', 'Never discount the gift box')).toEqual([])
  })
  it('leaves out bare numbers, each word once', () => {
    expect(cleanWords(['20%', 'Cheap!', 'cheap', 'x'])).toEqual(['cheap'])
    expect(cleanWords(['don’t miss'])).toEqual(["don't miss"])
  })
  it('blocks a longer phrase too', () => {
    expect(quotedWords('dont', 'Never say “buy now, pay later today”')).toEqual(
      ['buy now, pay later today']
    )
  })
  it('finds a word only as a whole word, with either apostrophe', () => {
    expect(hasWord('So CHEAP!', 'cheap')).toBe(true)
    expect(hasWord('Cheaper', 'cheap')).toBe(false)
    expect(hasWord('You don’t miss out', "don't miss")).toBe(true)
    expect(hasWord('Now 20% off.', '20% off')).toBe(true)
  })
  it('knows one rule in two spellings', () => {
    expect(ruleKey('Never say “Cheap”.')).toBe(ruleKey('never say cheap'))
  })
})

const memory = (over: Partial<MemoryRule>): MemoryRule => ({
  id: 'r',
  tenantId: '00000000-0000-4000-8000-000000000101',
  industry: null,
  kind: 'dont',
  rule: 'Never say “cheap”.',
  why: 'never say cheap',
  appliesTo: [],
  confidence: 1,
  source: 'owner_rule',
  evidenceCount: 1,
  status: 'active',
  expiresAt: null,
  createdAt: '2026-12-29T10:00:00Z',
  ...over
})

describe('what every agent reads', () => {
  it('keeps every owner rule, above the limited lessons', () => {
    const rules = [
      ...Array.from({ length: 25 }, (_, i) =>
        memory({ id: `l${i}`, source: 'results', pinned: true, rule: 'Lesson' })
      ),
      ...Array.from({ length: 30 }, (_, i) => memory({ id: `o${i}` })),
      memory({ id: 'gone', status: 'retired' })
    ]
    const chosen = selectRules(rules, {
      tenantId: memory({}).tenantId,
      industry: null,
      agent: 'any',
      now: '2026-12-29T12:00:00Z'
    })
    expect(chosen).toHaveLength(30 + maxRulesInPrompt)
    expect(chosen.slice(0, 30).every((r) => r.source === 'owner_rule')).toBe(
      true
    )
    expect(chosen.some((r) => r.id === 'gone')).toBe(false)
    const block = lessonsBlock(chosen)
    expect(block).toMatch(/^The store owner's hard rules/)
    expect(block).toContain('- NEVER: Never say “cheap”.')
    expect(block.indexOf('NEVER')).toBeLessThan(block.indexOf('Lessons'))
  })
  it('says nothing about hard rules when there are none', () => {
    expect(lessonsBlock([memory({ source: 'results' })])).not.toContain(
      'hard rules for this brand'
    )
  })
  it('gives Claude the rules with the brand’s voice', () => {
    const rule = {
      id: 'a',
      kind: 'dont' as const,
      rule: 'Never say “cheap”.',
      words: ['cheap'],
      revision: 1
    }
    expect(
      brandWritingContext({ ownerRules: [rule] } as never).owner_rules
    ).toMatchObject({
      do: [],
      never: ['Never say “cheap”.'],
      never_use_these_words: ['cheap']
    })
    expect(rulesAsData([])).toBeUndefined()
  })
})
