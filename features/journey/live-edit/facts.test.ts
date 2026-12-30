import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import {
  readFlowDefinition,
  type NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { FlowResults } from '../read'
import { resultsData, whoGetsIt, within } from './facts'
import { editContext, liveFlowEditInstructions } from './talk'

const flow = await readFlowDefinition(
  klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport: recordedFlowsTransport(() => new Date())
  }),
  'FlwChk'
)
const total = (sent: number, clicked: number, sales: number) => ({
  sent,
  delivered: sent,
  clicked,
  sales
})
const messages = [...flow.actions.values()].flatMap((a) =>
  a.kind === 'message' ? [a] : []
)
const [first, second, third] = messages
const ready = (
  did: ReturnType<typeof total>[],
  over: Partial<Extract<FlowResults, { state: 'ready' }>> = {}
): FlowResults => ({
  state: 'ready',
  updating: false,
  at: Date.parse('2026-12-29T10:00:00Z'),
  currency: 'EUR',
  total: total(
    did.reduce((n, d) => n + d.sent, 0),
    did.reduce((n, d) => n + d.clicked, 0),
    did.reduce((n, d) => n + d.sales, 0)
  ),
  messages: new Map(did.map((d, i) => [messages[i]!.messageId!, d])),
  ...over
})

describe('what GROS knows about a running flow (GROS-SMART-004)', () => {
  it('gives each message its own numbers, by the step it can change', () => {
    const data = resultsData(
      flow,
      ready([total(210, 46, 1480), total(264, 32, 2266), total(40, 2, 90)])
    )
    expect(data).toMatchObject({
      period: 'last 30 days',
      read_at: '2026-12-29T10:00:00.000Z',
      whole_flow: { sent: 514, clicked: '16%', sales: '€3,836' },
      messages: [
        {
          step: first!.id,
          sent: 210,
          clicked: '22%',
          sales: '€1,480',
          sales_per_message_sent: '€7.05'
        },
        { step: second!.id, sent: 264, clicked: '12%', sales: '€2,266' },
        { step: third!.id, sent: 40, clicked: '5%', too_few_to_judge: true }
      ]
    })
    expect(JSON.stringify(data).match(/too_few/g)).toHaveLength(1)
    expect(data).not.toHaveProperty('whole_flow_note')
  })

  it('never calls an unknown number zero', () => {
    expect(
      resultsData(flow, ready([total(210, 46, 1480)], { messages: null }))
        .messages
    ).toEqual(messages.map((m) => ({ step: m.id, note: 'not known' })))
    // One that is there and was not sent is zero, and has no share.
    expect(
      resultsData(flow, ready([total(210, 46, 1480)])).messages
    ).toMatchObject([{ sent: 210 }, { sent: 0, clicked: null }, { sent: 0 }])
  })

  it('says of a test that only its main version is counted', () => {
    const tested = {
      ...flow,
      actions: new Map(
        [...flow.actions].map(([id, a]) => [
          id,
          id === first!.id ? { ...a, testing: true } : a
        ])
      )
    } as typeof flow
    const data = resultsData(
      tested,
      ready([total(210, 46, 1480)], { total: total(400, 80, 3000) })
    )
    const [main] = data.messages as Record<string, unknown>[]
    expect(main).toMatchObject({ sent: 210, note: expect.any(String) })
    expect(main).not.toHaveProperty('sales')
    expect(main).not.toHaveProperty('sales_per_message_sent')
    expect(data).toHaveProperty('whole_flow_note')
  })

  it('gives the reason when there are no numbers, and no number', () => {
    const none = { state: 'none', note: 'No orders yet.' } as FlowResults
    expect(resultsData(flow, none)).toEqual({ none: 'No orders yet.' })
    expect(resultsData(flow, null)).toEqual({
      none: expect.stringContaining('in time')
    })
    expect(resultsData({ ...flow, status: 'draft' }, null)).toEqual({
      none: expect.stringContaining('off in Klaviyo')
    })
  })

  it('knows what starts the flow and who is left out', () => {
    const start = flow.triggers[0]!.id!
    const ordered = flow.filters
      .flat()
      .flatMap((c) => ('metric_id' in c ? [String(c.metric_id)] : []))
    const metrics = [
      { id: start, name: 'Checkout Started', from: 'Shopify' },
      ...ordered.map((id) => ({ id, name: 'Placed Order', from: 'Shopify' }))
    ] as unknown as NamedMetric[]
    expect(whoGetsIt(flow, metrics)).toMatchInlineSnapshot(`
      {
        "enters_only_if": [],
        "profile_filters": [
          "Has not ordered since this started",
        ],
        "starts_when": "Starts checkout",
      }
    `)
    expect(whoGetsIt({ ...flow, triggers: [] }, []).starts_when).toBe(
      'nothing starts it yet'
    )
  })

  it('goes into what the AI reads, beside the draft', () => {
    const context = editContext(
      flow,
      [
        {
          id: 'c1',
          ask: 'a1',
          words: 'other subject',
          step: second!.id,
          place: 'First email',
          label: 'Subject',
          out: false,
          what: { kind: 'subject', from: second!.subject, to: 'New one' }
        }
      ],
      first!.id,
      null,
      { metrics: [], results: ready([total(210, 46, 1480)]) }
    )
    expect(JSON.stringify(context.flow)).toContain('New one')
    expect(context.results).toMatchObject({ whole_flow: { sent: 210 } })
    // Every field the instructions speak of is really there.
    for (const field of ['starts_when', 'enters_only_if', 'profile_filters']) {
      expect(context.flow).toHaveProperty(field)
      expect(liveFlowEditInstructions).toContain(field)
    }
  })

  it('does not wait long for a number', async () => {
    vi.useFakeTimers()
    const slow = within(5000, new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(5000)
    expect(await slow).toBeNull()
    expect(await within(5000, Promise.resolve('there'))).toBe('there')
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
  })
})
