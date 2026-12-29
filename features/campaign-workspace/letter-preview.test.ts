// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { InMemoryMemoryStore } from '@/features/agents/memory'
import { InMemoryRunLog, type AiCall } from '@/features/agents/runtime'
import { buildEmail, plannedEmail } from '@/features/email-build/build'
import { sampleOffers, sampleStoreSource } from '@/features/email-build/ports'
import { memoryFallbackLog } from '@/features/fallback/log'
import { setupFixture } from '@/tests/fixtures/campaign-setup'
import { previewLetter } from './letter-preview'
import type { SetupInput, SetupPreview } from './setup-contract'
import { setupPlan } from './setup-plan'
import type { SetupDb } from './setup-store'

/** GROS-ASK-003: the text email he reads is the one that is made. */
const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
const brief =
  'We are sorry: orders placed from December 20 are running late. They can take until January 15 to arrive.'
const input: SetupInput = {
  ...setupFixture,
  mode: 'single',
  title: 'Sorry for late orders',
  brief,
  date: day,
  channel: 'email_text',
  playbook: null,
  productIds: [],
  offerCode: 'CANDLE10',
  messageOnly: true,
  reference: null
}
const preview: SetupPreview = {
  timezone: 'America/New_York',
  messages: [
    {
      index: 0,
      title: input.title,
      goal: brief,
      channel: 'email_text',
      date: day,
      time: '10:00',
      instant: `${day}T15:00:00Z`,
      reference: null,
      skipped: false,
      reason: null
    }
  ],
  products: [],
  audience: { id: 'late', label: 'Late orders' },
  offer: { id: 'offer:CANDLE10', code: 'CANDLE10', percent: 10 },
  warnings: []
}
const answer = {
  subject: 'Your order is running late',
  preheader: 'We are sorry, and here is when to expect it.',
  greeting: 'Hi there,',
  body: [
    'We are sorry. If you ordered from December 20, your order is taking longer than it should.',
    'It can take until January 15 to arrive. You do not need to do anything.',
    'To say sorry, we would like to give you a little off your next order. The code is below.'
  ],
  signoff: 'Warmly,',
  ps: ''
}
const agentsWith = (content: unknown = answer) => {
  const ai = vi.fn<AiCall>(async () => ({
    ok: true,
    content,
    provider: 'gemini',
    model: 'test',
    costMicro: 0,
    inputTokens: 1,
    outputTokens: 1,
    settled: true
  }))
  return {
    ai,
    agents: { memory: new InMemoryMemoryStore(), log: new InMemoryRunLog(), ai }
  }
}
const tenant = '00000000-0000-4000-8000-000000000101'
const write = (
  agents: ReturnType<typeof agentsWith>['agents'] | null,
  change?: Parameters<typeof previewLetter>[2]['change']
) =>
  previewLetter(
    {} as SetupDb,
    tenant,
    { request: tenant, input, preview, ...(change ? { change } : {}) },
    { agents, stores: sampleStoreSource, offers: sampleOffers }
  )

describe('the text email in the chat', () => {
  it('carries his message and the real code, and the build makes exactly it', async () => {
    const { ai, agents } = agentsWith()
    const letter = await write(agents)
    expect(letter).toMatchObject({
      subject: answer.subject,
      body: answer.body,
      offer: { code: 'CANDLE10', percent: 10 }
    })
    const asked = JSON.stringify(ai.mock.calls[0]![0].request)
    expect(asked).toContain('gives the reader a discount code')
    expect(asked).not.toContain('There is no discount code')

    const slot = setupPlan(preview, brief, new Map(), letter!).batches[0]!.plan
      .slots[0]
    const planned = plannedEmail.parse(JSON.parse(JSON.stringify(slot)))
    const never = agentsWith()
    const made = await buildEmail(
      {
        planned,
        store: await sampleStoreSource.read(tenant),
        offers: sampleOffers
      },
      {
        tenantId: tenant,
        callerKey: 'email-build:b1',
        fallbacks: memoryFallbackLog(),
        agents: never.agents
      }
    )
    expect(never.ai).not.toHaveBeenCalled()
    expect(made.ok && made.email).toMatchObject({
      subject: answer.subject,
      copy: 'written',
      code: 'CANDLE10',
      productIds: []
    })
    if (made.ok)
      for (const words of answer.body) expect(made.email.html).toContain(words)
  })
  it('is never used with another discount than the one he saw', async () => {
    const letter = (await write(agentsWith().agents))!
    const slot = setupPlan(
      { ...preview, offer: null },
      brief,
      new Map(),
      letter
    ).batches[0]!.plan.slots[0]
    const made = await buildEmail(
      {
        planned: plannedEmail.parse(slot),
        store: await sampleStoreSource.read(tenant),
        offers: sampleOffers
      },
      {
        tenantId: tenant,
        callerKey: 'email-build:b1',
        fallbacks: memoryFallbackLog(),
        agents: agentsWith().agents
      }
    )
    expect(made).toEqual({ ok: false, code: 'copy_failed' })
  })
  it('never makes another email when the one he approved cannot go', async () => {
    const letter = (await write(agentsWith().agents))!
    const slot = setupPlan(preview, brief, new Map(), {
      ...letter,
      body: [...letter.body, 'It will be delivered tomorrow.']
    }).batches[0]!.plan.slots[0]
    const made = await buildEmail(
      {
        planned: plannedEmail.parse(slot),
        store: await sampleStoreSource.read(tenant),
        offers: sampleOffers
      },
      {
        tenantId: tenant,
        callerKey: 'email-build:b1',
        fallbacks: memoryFallbackLog(),
        agents: agentsWith().agents
      }
    )
    expect(made).toEqual({ ok: false, code: 'copy_failed' })
  })
  it('gives the writer the letter he read and what he wants different', async () => {
    const letter = (await write(agentsWith().agents))!
    const { ai, agents } = agentsWith({
      ...answer,
      subject: 'A warmer sorry from us'
    })
    const next = await write(agents, { ask: 'Warmer', previous: letter })
    expect(next?.subject).toBe('A warmer sorry from us')
    const asked = JSON.stringify(ai.mock.calls[0]![0].request)
    expect(asked).toContain('ownerChange')
    expect(asked).toContain('Warmer')
  })
  it('says nothing was written without the AI, or when every try fails', async () => {
    expect(await write(null)).toBeNull()
    expect(
      await write(
        agentsWith({ ...answer, body: ['It arrives by January 3.'] }).agents
      )
    ).toBeNull()
  })
})
