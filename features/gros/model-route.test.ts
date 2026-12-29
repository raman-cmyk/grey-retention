// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { aiSetup } from '@/features/ai/setup'
import { chatTier, deepChatEnv } from './model-route'
import type { ToolObservation } from './agent-contract'

const env = (values: Record<string, string>) =>
  values as unknown as NodeJS.ProcessEnv
const seen = (name: ToolObservation['tool']['name'], data: unknown = {}) => ({
  tool: { name, question: null, id: null },
  label: name,
  data
})

describe('GROS chat model routing', () => {
  it.each([
    'why are my sales low this month',
    'Compare November with October',
    'What is our LTV?',
    'audit my welcome flow',
    'Build a segment of lapsed buyers',
    'plan my december',
    'which campaign performed best?'
  ])('sends hard work to the deep model: %s', (question) => {
    expect(chatTier({ question, observations: [] })).toBe('deep')
  })

  it('reads what he wants to send with the deep model', () => {
    expect(
      chatTier({
        question: 'say sorry to christmas buyers',
        campaignContext: 'Send an email chat.',
        observations: []
      })
    ).toBe('deep')
  })
  it.each([
    'Write an email for our product drop',
    'make the subject shorter',
    'what discount codes do I have?',
    'Make it warmer'
  ])('keeps everyday chat on the cheap model: %s', (question) => {
    expect(chatTier({ question, observations: [] })).toBe('fast')
  })

  it.each([
    'what should I send next?',
    'how are sales this week',
    'who are my best customers',
    'sales are slow',
    'which email worked best',
    'any ideas to sell more jackets?'
  ])('gives advice about his store to the deep model: %s', (question) => {
    expect(chatTier({ question, observations: [] })).toBe('deep')
  })

  it.each([
    'where do I add a discount code?',
    'how do I connect Shopify?',
    'how can I invite my sales manager?',
    'thanks!'
  ])('keeps finding a page on the cheap model: %s', (question) => {
    expect(chatTier({ question, observations: [] })).toBe('fast')
  })

  it('stays with the deep model for a short follow-up to real numbers', () => {
    const priorEvidence = [seen('sent_emails')]
    const tier = (question: string, prior = priorEvidence) =>
      chatTier({ question, observations: [], priorEvidence: prior })
    expect(tier('and last month?')).toBe('deep')
    expect(tier('only the flows')).toBe('deep')
    expect(tier('and last month?', [])).toBe('fast')
    expect(tier('and last month?', [seen('calendar')])).toBe('fast')
    expect(tier('ok thanks')).toBe('fast')
    expect(tier('make the subject shorter')).toBe('fast')
  })

  it('treats month and sequence planning from Campaigns as hard work', () => {
    expect(
      chatTier({
        question: 'Mostly gift sets',
        campaignContext:
          'Help me plan campaigns for 2027-01 using my store’s calendar.',
        observations: []
      })
    ).toBe('deep')
    expect(
      chatTier({
        question: 'Sure',
        campaignContext: 'Help me plan one campaign for 2027-01-04.',
        observations: []
      })
    ).toBe('fast')
  })

  it('escalates once real account evidence needs reading, not after a failed read', () => {
    expect(
      chatTier({ question: 'ok', observations: [seen('flow_detail')] })
    ).toBe('deep')
    expect(
      chatTier({
        question: 'ok',
        observations: [seen('analytics', { error: 'unavailable' })]
      })
    ).toBe('fast')
    expect(chatTier({ question: 'ok', observations: [seen('catalog')] })).toBe(
      'fast'
    )
    expect(chatTier({ question: 'ok', observations: [], hasTable: true })).toBe(
      'deep'
    )
  })

  it('uses Claude only with a key, never under the fake provider, and has an off switch', () => {
    expect(deepChatEnv(env({ ANTHROPIC_API_KEY: 'k' }))).toMatchObject({
      AI_V2_PROVIDER: 'anthropic'
    })
    expect(deepChatEnv(env({}))).toBeNull()
    expect(
      deepChatEnv(env({ ANTHROPIC_API_KEY: 'k', AI_DEFAULT_PROVIDER: 'fake' }))
    ).toBeNull()
    expect(
      deepChatEnv(env({ ANTHROPIC_API_KEY: 'k', GROS_DEEP_CHAT: 'OFF' }))
    ).toBeNull()
  })
  it('picks Claude Sonnet, not the design model, for the deep tier', () => {
    const deep = deepChatEnv(env({ ANTHROPIC_API_KEY: 'k' }))!
    expect(aiSetup('copy', deep, true)).toMatchObject({
      provider: 'anthropic',
      model: 'claude-sonnet-5-5'
    })
  })
})
