import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import {
  klaviyoClient,
  KlaviyoError,
  type KlaviyoResponse,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import {
  flowDefinitionPath,
  readFlowDefinition,
  readMetricNames,
  type ConditionGroups,
  type FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import { FlowScreen } from './flow-screen'
import { JourneyScreen } from './journey-screen'
import { journeyMap, placeOf, signalOf, signalState, slotOf } from './map'
import { readJourney } from './read'
import {
  messageAfter,
  openMessage,
  parseChoices,
  sequence,
  type Row
} from './sequence'
import { recipes } from './recipes'
import { SetupScreen } from './setup-screen'
import { atWords, conditionWords, splitQuestion, wayWords } from './words'

const now = new Date('2026-12-27T12:00:00Z')
const key = `pk_${'0'.repeat(34)}`
const recorded = recordedFlowsTransport(() => now)
const clientOf = (transport: KlaviyoTransport) =>
  klaviyoClient(key, { transport, maxWaits: 0 })
const client = clientOf(recorded)
const flow = (id: string) => readFlowDefinition(client, id)
const refuse = (
  status: number,
  headers: Record<string, string> = {}
): KlaviyoResponse => ({ status, headers, body: '{"errors":[]}' })

const line = (rows: Row[]) =>
  rows.map((r) =>
    r.kind === 'message'
      ? `${r.at} ${r.message.id}`
      : r.kind === 'split'
        ? `${r.split.id}:${r.chosen}`
        : r.kind
  )

beforeEach(() => void vi.useFakeTimers({ now, toFake: ['Date'] }))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a flow with splits', () => {
  it('follows the chosen way, also in a split inside a split', async () => {
    const post = await flow('FlwPost')
    // With no choice: the first way that sends something.
    expect(line(sequence(post, {}))).toEqual([
      'Now P1',
      'P3:yes',
      'Day 5 P4',
      'Day 14 P6',
      'P7:no',
      'Day 14 P8'
    ])
    expect(line(sequence(post, { P3: 'no' }))).toEqual([
      'Now P1',
      'P3:no',
      'Day 5 P9'
    ])
    expect(line(sequence(post, { P7: 'yes' })).slice(-2)).toEqual([
      'P7:yes',
      'end'
    ])
    // A way that is not there any more falls back instead of breaking.
    expect(line(sequence(post, { P3: 'gone' }))[1]).toBe('P3:yes')
  })

  it('opens the first message after the split, or the last before an empty way', async () => {
    const post = await flow('FlwPost')
    expect(messageAfter(post, { P3: 'no' }, 'P3')).toBe('P9')
    expect(messageAfter(post, { P7: 'yes' }, 'P7')).toBe('P6')
    expect(openMessage(sequence(post, { P3: 'no' }), 'P4')?.id).toBe('P1')
  })

  it('reads a split with more than two ways', async () => {
    const vip = await flow('FlwVip')
    const [split] = sequence(vip, {})
    expect(
      split?.kind === 'split' &&
        split.split.ways.map((w, i) => wayWords(w, i + 1, () => null))
    ).toEqual(['United States', 'United Kingdom', 'Everyone else'])
    expect(line(sequence(vip, { V1: 'else' }))).toEqual(['V1:else', 'Now V4'])
  })

  it('never loops, and keeps a step it does not know', () => {
    const loop: Pick<FlowDefinition, 'actions' | 'entry'> = {
      entry: 'a',
      actions: new Map([
        ['a', { kind: 'other', id: 'a', type: 'brand-new', next: 'b' }],
        [
          'b',
          {
            kind: 'wait',
            id: 'b',
            hours: 0,
            exact: false,
            backInStock: false,
            next: 'a'
          }
        ]
      ])
    }
    expect(sequence(loop, {})).toEqual([
      { kind: 'other', id: 'a', words: 'A step only Klaviyo shows' }
    ])
  })

  it('takes only well-formed choices from the address', () => {
    expect(parseChoices('P3.no,P7.yes')).toEqual({ P3: 'no', P7: 'yes' })
    expect(parseChoices('P3,x.y.z,<a>.b,.no')).toEqual({})
    expect(parseChoices(['P3.no'])).toEqual({})
  })
})

const ask = (rule: ConditionGroups) => ({ rule, name: null })

describe('words', () => {
  const name = (id: string) => (id === 'O' ? 'Placed Order' : null)
  const ordered = (operator: string, value: number) => ({
    type: 'profile-metric',
    metric_id: 'O',
    measurement: 'count',
    measurement_filter: { operator, value },
    timeframe_filter: { operator: 'flow-start' }
  })
  it('says a rule plainly', () => {
    expect(conditionWords(ordered('greater-than', 0), name)).toBe(
      'Ordered since this started'
    )
    expect(conditionWords(ordered('equals', 0), name)).toBe(
      'Has not ordered since this started'
    )
    expect(conditionWords(ordered('greater-than-or-equal', 2), name)).toBe(
      'Ordered 2 times or more since this started'
    )
  })
  it('keeps what makes a rule different', () => {
    const country = (value: string[]) => ({
      type: 'profile-property',
      property: 'country',
      filter: { operator: 'in', value }
    })
    expect(conditionWords(country(['US', 'UK', 'CA', 'AU', 'NZ']), name)).toBe(
      'Country is US, UK, CA and 2 more'
    )
    const consent = (subscription: string) => ({
      type: 'profile-marketing-consent',
      consent: {
        channel: 'email',
        can_receive_marketing: true,
        consent_status: { subscription }
      }
    })
    expect(conditionWords(consent('subscribed'), name)).toBe(
      'Subscribed to emails'
    )
    expect(conditionWords(consent('never_subscribed'), name)).toBeNull()
    expect(
      conditionWords(
        {
          type: 'profile-not-in-flow',
          timeframe_filter: { operator: 'alltime' }
        },
        name
      )
    ).toBe('First time in this flow')
    expect(
      conditionWords(
        {
          type: 'profile-group-membership',
          is_member: true,
          timeframe_filter: { operator: 'in-the-last' }
        },
        name
      )
    ).toBeNull()
  })
  it('never guesses a rule it cannot say', () => {
    expect(splitQuestion(ask([[{ type: 'brand-new' }]]), name)).toBe(
      'A rule set in Klaviyo'
    )
    expect(
      splitQuestion(ask([[{ ...ordered('equals', 0), metric_id: 'X' }]]), name)
    ).toBe('A rule set in Klaviyo')
    expect(
      splitQuestion(ask([[ordered('greater-than', 0)], [{ type: 'x' }]]), name)
    ).toBe('Ordered since this started? (1 more rule)')
  })
  it('says times from the start', () => {
    expect([0, 0.5, 1, 3, 24, 330].map(atWords)).toEqual([
      'Now',
      '30 min',
      '1 hour',
      '3 hours',
      'Day 1',
      'Day 13'
    ])
  })
})

describe('the journey map', () => {
  it('places a flow by what starts it, never by its name', async () => {
    const journey = await readJourney(client, now)
    const slots = Object.fromEntries(
      journey.stages.flatMap((s) =>
        s.slots.map((x) => [x.key, x.flows.map((f) => f.name)])
      )
    )
    expect(slots.checkout).toEqual(['Checkout reminder (Jan)'])
    // A checkout flow is not taken for a cart flow.
    expect(slots.cart).toEqual([])
    expect(slots.welcome).toEqual(['New subs 2025 FINAL'])
    expect(slots.order).toEqual(['Post purchase v3'])
    expect(slots.winBack).toEqual(['comeback test'])
    expect(journey.other.map((f) => f.name)).toEqual(['VIP by country'])
    expect(journey.stages.find((s) => s.key === 'first')?.live).toBe(1)
    // A flow that is off is not live.
    expect(journey.stages.find((s) => s.key === 'leaving')?.live).toBe(0)
  })

  it('tells a win back from a last try by when it first writes', () => {
    const flow = (id: string, days: number) => ({
      id,
      name: id,
      status: 'live' as const,
      triggers: [{ type: 'metric', id: 'O', filters: [] }],
      filters: [],
      entry: '1',
      actions: new Map([
        ['1', { id: '1', kind: 'wait' as const, hours: days * 24, next: '2' }],
        ['2', { id: '2', kind: 'message' as const, next: null }]
      ])
    })
    const map = journeyMap({
      flows: [flow('back', 90), flow('last', 180)] as never,
      metrics: [{ id: 'O', name: 'Placed Order', from: 'Shopify' }],
      metricsComplete: true,
      lastEvents: new Map(),
      now
    })
    const names = (key: string) =>
      map.stages
        .flatMap((s) => s.slots)
        .find((s) => s.key === key)
        ?.flows.map((f) => f.name)
    expect(names('winBack')).toEqual(['back'])
    expect(names('lost')).toEqual(['last'])
  })

  it('places flows that start the same way by who gets them and when', () => {
    const metrics = [
      { id: 'O', name: 'Placed Order', from: 'Shopify' },
      { id: 'S', name: 'Fulfilled Order', from: 'Shopify' },
      { id: 'B', name: 'Subscription started on Recharge', from: 'Recharge' },
      { id: 'K', name: 'Order skipped on Recharge', from: 'Recharge' }
    ]
    const made = (
      id: string,
      trigger: string,
      days: number,
      filters: unknown[] = []
    ) => ({
      id,
      name: id,
      status: 'live' as const,
      triggers: [
        { type: trigger === 'L' ? 'list' : 'metric', id: trigger, filters: [] }
      ],
      filters,
      entry: '1',
      actions: new Map([
        ['1', { id: '1', kind: 'wait' as const, hours: days * 24, next: '2' }],
        ['2', { id: '2', kind: 'message' as const, next: null }]
      ])
    })
    const orders = (operator: string, value: number, more = {}) => ({
      type: 'profile-metric',
      metric_id: 'O',
      measurement: 'count',
      measurement_filter: { type: 'numeric', operator, value },
      timeframe_filter: { type: 'date', operator: 'alltime' },
      ...more
    })
    const place = (...args: Parameters<typeof made>) =>
      placeOf(made(...args) as never, new Map(metrics.map((m) => [m.id, m])))
    expect(place('a', 'O', 0, [[orders('equals', 2)]])).toBe('second')
    expect(place('a', 'O', 0, [[orders('greater-than', 1)]])).toBe('second')
    expect(place('a', 'O', 0, [[orders('greater-than-or-equal', 3)]])).toBe(
      'best'
    )
    // A first order, this flow's own days, one product, or one of two rules.
    for (const rules of [
      [[orders('equals', 1)]],
      [[orders('less-than', 5)]],
      [
        [
          orders('equals', 2, {
            timeframe_filter: { type: 'date', operator: 'flow-start' }
          })
        ]
      ],
      [[orders('equals', 2, { metric_filters: [{ property: 'Items' }] })]],
      [[orders('equals', 2), { type: 'profile-property' }]]
    ])
      expect(place('a', 'O', 0, rules)).toBe('order')
    expect(place('a', 'O', 90, [[orders('equals', 2)]])).toBe('winBack')
    expect(place('a', 'L', 2)).toBe('welcome')
    expect(place('a', 'L', 7)).toBe('firstProduct')
    expect(place('a', 'S', 1)).toBe('shipped')
    expect(place('a', 'S', 14)).toBe('checkIn')
    expect(place('a', 'B', 20)).toBe('subCheckIn')
    expect(place('a', 'K', 0)).toBe('subSkipped')

    // Its own place, and named where it would double up.
    const map = journeyMap({
      flows: [made('Come again', 'O', 0, [[orders('equals', 2)]])] as never,
      metrics,
      metricsComplete: true,
      lastEvents: new Map([['O', now.toISOString()]]),
      now
    })
    const slot = (key: string) =>
      map.stages.flatMap((s) => s.slots).find((s) => s.key === key)!
    expect(slot('second').flows.map((f) => f.name)).toEqual(['Come again'])
    expect(slot('second').beside).toEqual([])
    // FLOW-114: nobody has one order and two, so the thank yous can stand
    // beside each other. One that asks for no number doubles up with all.
    expect(slot('order').flows).toEqual([])
    expect(slot('order').beside).toEqual([])
    const all = journeyMap({
      flows: [made('Thanks', 'O', 0), made('Later', 'O', 10)] as never,
      metrics,
      metricsComplete: true,
      lastEvents: new Map([['O', now.toISOString()]]),
      now
    })
    const beside = (key: string) =>
      all.stages
        .flatMap((s) => s.slots)
        .find((s) => s.key === key)!
        .beside.map((f) => f.name)
    expect(['order', 'second', 'best', 'again'].map(beside)).toEqual([
      [],
      ['Thanks'],
      ['Thanks'],
      []
    ])
  })

  it('knows the subscription apps’ own ways to name an event', () => {
    for (const [name, key] of [
      ['Subscription started on Recharge', 'subStarted'],
      ['Skio: New Subscription Created', 'subStarted'],
      ['Commerce Subscription Started', 'subStarted'],
      ['Skio: Subscription Cancelled', 'subCancelled'],
      ['Skio: Subscription Paused', 'subSkipped'],
      ['Skio: Upcoming Order', 'subUpcoming'],
      ['Commerce Contract Order Skipped', 'subSkipped'],
      ['Retextion - Subscription Started', 'subStarted'],
      // Loop's own list: help.loopwork.co, and its older names.
      ['loop_subscription_started', 'subStarted'],
      ['loop_subscription_created', 'subStarted'],
      ['loop_upcoming_order', 'subUpcoming'],
      ['loop_order_upcoming', 'subUpcoming'],
      ['loop_order_skipped', 'subSkipped'],
      ['loop_subscription_paused', 'subSkipped'],
      ['loop_billing_attempt_failed', 'subFailed'],
      ['loop_payment_attempt_failed', 'subFailed'],
      ['loop_subscription_cancelled', 'subCancelled'],
      ['loop_subscription_expired', 'subCancelled'],
      ['loop_subscription_reactivated', null],
      ['loop_order_unskipped', null],
      ['loop_order_processed', null],
      ['Retextion - Order Upcoming', 'subUpcoming'],
      ['Subscription Charge Failed on Recharge', 'subFailed'],
      ['Checkout Payment Failed', null],
      ['Subscription Payment Failed', 'subFailed'],
      ['Subscription reactivated on Recharge', null]
    ] as const)
      expect(signalOf({ id: 'x', name, from: 'An app' })).toBe(key)
  })

  it('tells the owner of a subscription app to send its sample events', () => {
    const signal = (key: 'subStarted' | 'delivered') => ({
      key,
      state: 'missing' as const,
      last: null
    })
    const journey = {
      signals: [signal('subStarted'), signal('delivered')]
    } as never
    const { rerender } = render(<SetupScreen journey={journey} now={now} />)
    const row = (name: string) => screen.getByText(name).closest('li')!
    expect(row('Starts a subscription')).toHaveTextContent(
      'send its sample events'
    )
    expect(screen.queryByRole('link', { name: 'Open Klaviyo' })).toBeNull()
    rerender(<SetupScreen journey={journey} now={now} asked="delivered" />)
    expect(row('Order delivered')).toHaveTextContent('Open Integrations')
    expect(screen.getByRole('link', { name: 'Open Klaviyo' })).toBeVisible()
  })

  it('people who take a Loop subscription up again leave Cancelled', () => {
    const again = recipes.subcancelled.stopEvents![0]!.names
    for (const name of [
      'loop_subscription_reactivated',
      'loop_subscription_resumed',
      'loop_subscription_started',
      'Subscription reactivated on Recharge'
    ])
      expect(again.test(name)).toBe(true)
    expect(again.test('loop_subscription_cancelled')).toBe(false)
  })

  it('leaves subscribers out for a store without subscriptions', () => {
    const map = journeyMap({
      flows: [],
      metrics: [{ id: 'O', name: 'Placed Order', from: 'Shopify' }],
      metricsComplete: true,
      lastEvents: new Map([['O', now.toISOString()]]),
      now
    })
    expect(map.stages.map((s) => s.key)).not.toContain('subscribers')
    expect(map.signals.map((s) => s.key)).not.toContain('subFailed')
  })

  it('a failed read is unknown, never missing', () => {
    const at = (days: number) =>
      new Date(now.getTime() - days * 86_400_000).toISOString()
    expect(signalState([], true, now)).toBe('missing')
    expect(signalState([], false, now)).toBe('unknown')
    expect(signalState([undefined], true, now)).toBe('unknown')
    expect(signalState([null], true, now)).toBe('quiet')
    expect(signalState([at(31)], true, now)).toBe('quiet')
    expect(signalState([at(2), undefined], true, now)).toBe('arriving')
  })

  it('does not take Klaviyo’s own events for store signals', () => {
    for (const name of ['Received Email', 'Clicked SMS', 'Bounced Email'])
      expect(signalOf({ id: 'x', name, from: 'Klaviyo' })).toBeNull()
  })
})

describe('reading Klaviyo', () => {
  it('only ever reads', async () => {
    const methods = new Set<string>()
    await readJourney(
      clientOf((r) => (methods.add(r.method), recorded(r))),
      now
    )
    expect([...methods]).toEqual(['GET'])
  })

  it('shows the rest when one flow cannot be read, and says which', async () => {
    const journey = await readJourney(
      clientOf(async (r) =>
        r.url.includes('/api/flows/FlwChk') ? refuse(500) : recorded(r)
      ),
      now
    )
    expect(journey.unread).toEqual([
      { id: 'FlwChk', name: 'Checkout reminder (Jan)', status: 'live' }
    ])
    expect(journey.other).toHaveLength(1)
    // One flow was not read, so an empty place may not be empty.
    render(<JourneyScreen journey={journey} stage="left" />)
    expect(screen.queryByText('Not built yet')).toBeNull()
    expect(screen.getByText('Not found yet')).toBeVisible()
    expect(
      screen.getByText(
        'GROS has not read all of your flows yet, so some may be missing here'
      )
    ).toBeVisible()
    // Flows without a place are on Live flows only, never listed here.
    expect(screen.queryByText('Other flows in Klaviyo')).toBeNull()
    expect(screen.queryByText('VIP by country')).toBeNull()
    // The arch does not say "0 of 5 live" either: that one may be live.
    expect(
      screen.getByRole('link', { name: /Abandoners\s*0 live found/ })
    ).toBeVisible()
    expect(screen.queryByText('0 of 5 live')).toBeNull()
  })

  it('waits out a short rate limit', async () => {
    let refused = 0
    const journey = await readJourney(
      clientOf(async (r) =>
        r.url.includes('/api/flows/FlwPost') && refused++ === 0
          ? refuse(429, { 'retry-after': '1' })
          : recorded(r)
      ),
      now
    )
    expect(journey.unread).toEqual([])
  })

  it('stops asking when Klaviyo says to wait longer than we can', async () => {
    let asked = 0
    const journey = await readJourney(
      clientOf(async (r) => {
        if (!r.url.includes('/api/flows/')) return recorded(r)
        asked++
        return refuse(429, { 'retry-after': '90' })
      }),
      now
    )
    // The three that were already on their way, and no more.
    expect(asked).toBe(3)
    expect(journey.unread).toHaveLength(5)
    expect(journey.failed).toBe(true)
  })

  it('stops when the key no longer works', async () => {
    await expect(
      readJourney(
        clientOf(async (r) =>
          r.url.includes('/api/flows/') ? refuse(401) : recorded(r)
        ),
        now
      )
    ).rejects.toMatchObject({ kind: 'bad_key' })
  })

  it('refuses an id that is not one, before asking', () => {
    expect(() => flowDefinitionPath('../accounts')).toThrow(KlaviyoError)
  })
})

/** The screen of one made-up flow. */
const show = async (definition: Record<string, unknown>, status = 'live') => {
  const made = await readFlowDefinition(
    clientOf(async () => ({
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: {
          type: 'flow',
          id: 'Made',
          attributes: { name: 'Made', status, definition }
        }
      })
    })),
    'Made'
  )
  const metrics = await readMetricNames(client, () => true)
  render(
    <FlowScreen
      flow={made}
      metrics={metrics.records}
      client={client}
      choices={{}}
      asked={undefined}
    />
  )
  return made
}
const sends = (
  type: string,
  message: Record<string, unknown>,
  data: Record<string, unknown> = {}
) => ({ id: 'M', type, links: { next: null }, data: { message, ...data } })
const over200 = {
  condition_groups: [
    {
      conditions: [
        {
          type: 'metric-property',
          metric_id: 'MtrOrd',
          field: '$value',
          filter: { type: 'numeric', operator: 'greater-than', value: 200 }
        }
      ]
    }
  ]
}

describe('what a flow really does is never left out', () => {
  it('says which orders start it', async () => {
    await show({
      triggers: [{ type: 'metric', id: 'MtrOrd', trigger_filter: over200 }],
      entry_action_id: 'M',
      actions: [sends('send-sms', { body: 'Hi' }, { status: 'live' })]
    })
    expect(screen.getByText('Places an order')).toBeVisible()
    expect(screen.getByText('Only if: Value is over 200')).toBeVisible()
  })

  it('a wait until a day of the week is not a fixed day', async () => {
    const made = await show({
      triggers: [{ type: 'metric', id: 'MtrOrd' }],
      entry_action_id: 'W',
      actions: [
        {
          id: 'W',
          type: 'time-delay',
          links: { next: 'M' },
          data: { unit: 'days', value: 1, delay_until_weekdays: ['monday'] }
        },
        sends('send-sms', { body: 'Hi' }, { status: 'live' })
      ]
    })
    expect(line(sequence(made, {}))).toEqual(['Day 1 or later M'])
    // It still belongs with the other order flows.
    const names = await readMetricNames(client, () => true)
    expect(slotOf(made, new Map(names.records.map((m) => [m.id, m])))).toBe(
      'order'
    )
  })

  it('names a message that is manual or off in a live flow, and who gets it', async () => {
    await show({
      triggers: [{ type: 'list', id: 'L' }],
      entry_action_id: 'M',
      actions: [
        sends(
          'send-whatsapp',
          { name: 'Hello on WhatsApp', additional_filters: over200 },
          { status: 'manual' }
        )
      ]
    })
    expect(
      screen.getByRole('link', {
        name: 'WhatsApp, Now: Hello on WhatsApp, Manual'
      })
    ).toBeVisible()
    expect(screen.getByText('Open Klaviyo to see this message')).toBeVisible()
    expect(screen.getByText('Only if: Value is over 200')).toBeVisible()
  })

  it('says a test is running only while it runs', async () => {
    const test = (experiment_status: string) => ({
      triggers: [{ type: 'list', id: 'L' }],
      entry_action_id: 'T',
      actions: [
        {
          id: 'T',
          type: 'ab-test',
          links: { next: null },
          data: {
            status: 'live',
            experiment_status,
            main_action: sends('send-sms', { body: 'Hi' })
          }
        }
      ]
    })
    await show(test('completed'))
    expect(screen.queryByText(/Klaviyo is testing versions/)).toBeNull()
    cleanup()
    await show(test('live'))
    expect(screen.getByText(/Klaviyo is testing versions/)).toBeVisible()
  })
})

describe('the screens', () => {
  it('shows a live flow with the store’s own name, and what is missing', async () => {
    const journey = await readJourney(client, now)
    render(
      <JourneyScreen
        journey={journey}
        stage="left"
        building={{
          flows: [],
          request: null,
          why: 'The workspace owner can build it'
        }}
      />
    )
    expect(screen.getByText('Checkout reminder (Jan)')).toBeVisible()
    expect(
      screen.getAllByRole('link', {
        name: 'See flow Checkout reminder (Jan)'
      })[0]
    ).toHaveAttribute('href', '/journey/FlwChk')
    // Back in stock never reached Klaviyo; Added to cart did.
    expect(screen.getByRole('link', { name: 'Connect' })).toHaveAttribute(
      'href',
      '/journey/setup?signal=backInStock'
    )
    // The places without a flow stand apart, and are the owner's to build.
    const empty = within(screen.getByRole('region', { name: 'Not built yet' }))
    expect(
      empty
        .getAllByRole('listitem')
        .map((row) => row.querySelector('p')?.textContent)
    ).toEqual([
      'Left a cart',
      'Browsed and left',
      'Visited and left',
      'Back in stock'
    ])
    // FLOW-ICONS-001: icons and a count, never a picture of a design.
    const [cart] = empty.getAllByRole('listitem')
    expect(cart).toHaveTextContent('2 emails')
    expect(cart!.querySelectorAll('.lucide-mail')).toHaveLength(2)
    expect(cart!.querySelector('img, iframe')).toBeNull()
    expect(empty.queryByText('Live')).toBeNull()
    expect(empty.getAllByText('The workspace owner can build it')).toHaveLength(
      3
    )
    expect(screen.queryByRole('link', { name: 'See template' })).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Browse templates' })
    ).toHaveAttribute('href', '/journey/templates')
  })

  it('CAMP-NEXT-001: says which flows are missing, and nothing for live ones', async () => {
    const journey = await readJourney(client, now)
    const full = { ...journey, complete: true, other: [] }
    const bare = {
      ...full,
      afterOrder: [],
      stages: full.stages.map((s) => ({
        ...s,
        live: 0,
        slots: s.slots.map((slot) => ({
          ...slot,
          flows: [],
          beside: [],
          state: slot.signal ? ('arriving' as const) : null
        }))
      }))
    }
    const pair = { bought: 'Day Cream', show: 'Night Oil' }
    const { rerender } = render(
      <JourneyScreen journey={bare} stage="first" crossSell={pair} />
    )
    // Next order, and the cross-sell for new buyers.
    expect(screen.getAllByText('You’re missing this flow')).toHaveLength(2)
    expect(screen.getByText('Show Night Oil to new buyers')).toBeVisible()
    expect(
      screen.getByRole('link', { name: /Slipping away.*1 missing/ })
    ).toBeVisible()
    const live = {
      ...bare,
      afterOrder: ['Meet Night Oil'],
      stages: bare.stages.map((s) => ({
        ...s,
        slots: s.slots.map((slot) => ({
          ...slot,
          flows: [
            {
              id: slot.key,
              name: slot.name,
              status: 'live' as const,
              channels: ['email' as const]
            }
          ]
        }))
      }))
    }
    rerender(<JourneyScreen journey={live} stage="first" crossSell={pair} />)
    expect(screen.queryByText(/missing/)).toBeNull()
  })

  it('opens each side of a split from its own link', async () => {
    const [post, metrics] = await Promise.all([
      flow('FlwPost'),
      readMetricNames(client, () => true)
    ])
    render(
      <FlowScreen
        flow={post}
        metrics={metrics.records}
        client={client}
        choices={{}}
        asked={undefined}
      />
    )
    const group = screen.getByRole('group', {
      name: 'Includes Bench mat?'
    })
    expect(within(group).getByRole('link', { name: 'Yes' })).toHaveAttribute(
      'aria-current',
      'true'
    )
    expect(within(group).getByRole('link', { name: 'No' })).toHaveAttribute(
      'href',
      '/journey/FlwPost?path=P3.no&message=P9'
    )
    expect(
      screen.getByRole('link', { name: 'Open in Klaviyo' })
    ).toHaveAttribute('href', 'https://www.klaviyo.com/flow/FlwPost/edit')
  })

  it('lists signals with what to connect', async () => {
    render(<SetupScreen journey={await readJourney(client, now)} now={now} />)
    const row = (name: string) => screen.getByText(name).closest('li')!
    // The first missing one is open, with what to do.
    expect(row('Order delivered')).toHaveTextContent(
      'Connect your shipping app'
    )
    expect(row('Order delivered')).toHaveTextContent('Needs you')
    expect(screen.getAllByRole('button', { name: /^Check now/ })).toHaveLength(
      1
    )
    expect(row('Places an order')).toHaveTextContent('Can start 6 flows')
    expect(row('Order shipped')).toHaveTextContent('Quiet')
    expect(row('Starts checkout')).toHaveTextContent('Arriving')
  })
})
