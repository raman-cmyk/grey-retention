import { useState } from 'react'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/gros/agent-action', () => ({
  askAssistant: async () => ({ chat: 'chat', turn: 'turn' })
}))
vi.mock('@/features/brand-rules/offer-card', () => ({
  RuleOfferCard: () => null
}))
vi.mock('@/features/offers/actions', () => ({
  addDiscountCode: vi.fn(),
  makeDiscountCode: vi.fn()
}))
vi.mock('./setup-client', () => ({
  setupCall: async () => ({
    options: {
      timezone: 'UTC',
      products: [{ id: 'mask', title: 'Clay Mask' }],
      audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
      offers: []
    }
  })
}))
vi.mock('@/features/onboarding/catalog/read', () => ({
  listCatalog: async () => [{ title: 'Clay Mask' }]
}))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: async () => ({ history: { currency: 'USD' } })
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
import { SendChat, type SendTalk } from './send-chat'
import { noAnswers, sendSeed } from './send-brief'
import { segmentCall } from '@/features/segments/service'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'

const ctx = {
  tenantId: 'example',
  userId: 'owner',
  tenantRole: 'owner',
  timezone: 'UTC'
} as ClientRequestContext
const rpc = vi.fn()
const db = { rpc } as unknown as Parameters<typeof segmentCall>[2]
const providerWrites = vi.fn()
const client = {
  get: vi.fn(async (path: string) => ({
    data: path.startsWith('/api/metrics')
      ? [
          {
            id: 'Ord',
            type: 'metric',
            attributes: {
              name: 'Placed Order',
              integration: { name: 'Shopify' }
            }
          }
        ]
      : [],
    links: {}
  })),
  createDescribedSegment: providerWrites
} as unknown as KlaviyoClient
const ai = vi.fn(async () => ({
  ok: true,
  provider: 'anthropic',
  content: {
    name: 'Mask customers',
    include: [{ kind: 'bought_product', products: ['Clay Mask'] }],
    exclude: [{ kind: 'purchased', at_least: 1, within_days: 7 }],
    left_out: null
  }
}))
const ready = vi.fn()
const stores = vi.fn()
function Conversation() {
  const [talk, setTalk] = useState<SendTalk>({
    step: 1,
    answers: { ...noAnswers },
    products: [],
    log: [],
    chat: null,
    ask: null,
    rewrite: null
  })
  return (
    <SendChat
      talk={talk}
      answers={talk.answers}
      today="2027-01-02"
      change={(update) => setTalk((t) => ({ ...t, ...update(t) }))}
      restart={() => {}}
      ready={ready}
      onStore={stores}
    />
  )
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('starting and abandoning ten different email conversations creates zero Klaviyo segments', async () => {
  const operations: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      if (String(url).endsWith('/campaign-segments')) {
        const request = JSON.parse(init!.body as string)
        operations.push(request.op)
        return Response.json(
          await segmentCall(request, ctx, db, {
            connect: async () => client,
            ai: ai as never
          })
        )
      }
      return Response.json({
        id: 'turn',
        chat: 'chat',
        status: 'succeeded',
        progress: '',
        canResume: false,
        body: JSON.stringify({
          format: 'gros-answer-v1',
          source: '',
          blocks: [
            {
              type: 'text',
              text: 'I’ll preview the audience for this campaign.'
            }
          ],
          campaignUi: {
            type: 'email',
            title: 'A personal note',
            products: [],
            offer: 'none',
            message: 'A note for mask customers.',
            audience: null,
            who: 'Clay Mask customers excluding orders in the last seven days',
            format: 'text',
            ask: [],
            date: null,
            time: null
          }
        })
      })
    })
  )
  for (let n = 0; n < 10; n++) {
    const view = render(<Conversation />)
    fireEvent.change(screen.getByLabelText('Message to GROS'), {
      target: {
        value: `Preview idea ${n} for previous mask customers, excluding recent orders`
      }
    })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText(
      /I'll target people who have bought Clay Mask and exclude anyone who/
    )
    expect(screen.queryByText(/I made .* in Klaviyo/)).toBeNull()
    const answers = ready.mock.lastCall![0]
    expect(
      sendSeed(answers, [], null).audienceProposal?.segment.exclude
    ).toEqual([{ kind: 'purchased', atLeast: 1, withinDays: 7 }])
    view.unmount() // Abandon without creating or scheduling the email.
  }
  expect(operations).toEqual(Array(10).fill('propose'))
  expect(providerWrites).not.toHaveBeenCalled()
  expect(rpc).not.toHaveBeenCalled()
  expect(
    stores.mock.calls.every(([store]) =>
      store.audiences.every((a: { id: string }) => a.id === 'Engaged90')
    )
  ).toBe(true)
})
