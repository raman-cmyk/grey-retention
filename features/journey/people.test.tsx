import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import { JourneyScreen } from './journey-screen'
import {
  journeyPeople,
  shortCount,
  type JourneyEvents,
  type JourneyPeople
} from './people'
import { readJourney } from './read'

vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({ buildFlow: vi.fn() }))

const now = Date.parse('2026-12-28T12:00:00Z')
const ago = (days: number) => now - days * 86_400_000
const order = (profile: string, days: number) => ({
  profile,
  at: ago(days),
  value: 10,
  items: [],
  discounted: null
})
const seen = (...events: [profile: string, days: number][]) => ({
  events: events.map(([profile, days]) => ({ profile, at: ago(days) })),
  complete: true
})
const nothing: JourneyEvents = {
  signedUp: seen(),
  left: seen(),
  subStarted: seen(),
  subEnded: seen(),
  orders: seen()
}
const orders = [
  order('new', 3),
  order('twice', 200),
  order('twice', 10),
  order('best', 60),
  order('best', 30),
  order('best', 1),
  // Three orders, but none for a while.
  order('quiet', 300),
  order('quiet', 200),
  order('quiet', 45),
  order('gone', 180)
]

afterEach(cleanup)

describe('how many people are in each group (FLOW-112)', () => {
  it('puts everyone who ordered in exactly one group', () => {
    const people = journeyPeople({ now, orders, ordersComplete: true }, nothing)
    expect(people).toMatchObject({
      first: 1,
      repeat: 1,
      best: 1,
      leaving: 1,
      lost: 1
    })
  })

  it('leaves out people who ordered, or ordered after they left', () => {
    const people = journeyPeople(
      { now, orders, ordersComplete: true },
      {
        ...nothing,
        signedUp: seen(['new', 5], ['lead', 4], ['lead', 2]),
        // `new` left a cart and then bought; `twice` left one after buying.
        left: seen(['new', 4], ['twice', 2], ['lead', 1]),
        // `back` stopped and started again.
        subStarted: seen(['a', 90], ['b', 90], ['back', 90], ['back', 5]),
        subEnded: seen(['b', 10], ['back', 20])
      }
    )
    expect(people).toMatchObject({ signedUp: 1, left: 2, subscribers: 2 })
  })

  it('counts orders from a second source, and one order only once', () => {
    const people = journeyPeople(
      { now, orders: [order('a', 5), order('b', 5)], ordersComplete: true },
      {
        ...nothing,
        signedUp: seen(['c', 20], ['d', 20]),
        // The same order of `a`, seen by both; a second one of `b`.
        orders: seen(['a', 5.01], ['b', 30], ['c', 2])
      }
    )
    expect(people).toMatchObject({ first: 2, repeat: 1, signedUp: 1 })
  })

  it('says nothing it cannot know', () => {
    const unread = { events: [], complete: false }
    const cut = journeyPeople({ now, orders, ordersComplete: false }, nothing)
    // Without the older orders a loyal customer would look like a new one.
    expect({ ...cut, subscribers: null }).toEqual({
      signedUp: null,
      left: null,
      first: null,
      repeat: null,
      subscribers: null,
      best: null,
      leaving: null,
      lost: null
    })
    expect(
      journeyPeople({ now, orders: [], ordersComplete: true }, nothing).first
    ).toBeNull()
    expect(
      journeyPeople(
        { now, orders, ordersComplete: true },
        { ...nothing, left: unread, subEnded: unread }
      )
    ).toMatchObject({ left: null, subscribers: null, signedUp: 0, first: 1 })
    // Another app's orders were not read: anyone may have bought there.
    for (const read of [null, { ...nothing, orders: unread }])
      expect(
        journeyPeople({ now, orders, ordersComplete: true }, read)
      ).toMatchObject({ signedUp: null, left: null, first: null })
  })

  it('writes a number short enough for a circle', () => {
    expect(
      [0, 640, 999, 1000, 2449, 9949, 9950, 12_800, 999_499, 1_240_000].map(
        shortCount
      )
    ).toEqual([
      '0',
      '640',
      '999',
      '1k',
      '2.4k',
      '9.9k',
      '10k',
      '13k',
      '999k',
      '1.2M'
    ])
  })
})

describe('the numbers on the Customer journey', () => {
  const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport: recordedFlowsTransport(() => new Date(now))
  })
  const people: JourneyPeople = {
    signedUp: 2410,
    left: 640,
    first: 1100,
    repeat: 0,
    subscribers: null,
    best: 95,
    leaving: 520,
    lost: 1900
  }
  const stages = () =>
    within(screen.getByRole('navigation', { name: 'Customer journey' }))

  it('shows people in the circles, and the open group in full', async () => {
    const journey = await readJourney(client, new Date(now))
    render(<JourneyScreen journey={journey} stage="signedUp" people={people} />)
    expect(screen.getByText('2,410')).toBeVisible()
    expect(
      screen.getByText('Signed up in the last 90 days, no order yet')
    ).toBeVisible()
    expect(
      stages().getByRole('link', {
        name: /^640 people,\s*Abandoners\s*1 flow live$/
      })
    ).toBeVisible()
    expect(
      stages().getByRole('link', { name: /^0 people,\s*Repeat buyers/ })
    ).toBeVisible()
    // Not counted: no number of flows that looks like one of people.
    expect(
      stages().getByRole('link', { name: /^Subscribers/ })
    ).not.toHaveTextContent(/^\d/)
    expect(stages().getAllByRole('link')).toHaveLength(9)
  })

  it('never shows a number of flows as people', async () => {
    // The remembered part belongs to the Flows page's own address.
    window.history.pushState({}, '', '/journey')
    const journey = await readJourney(client, new Date(now))
    const view = render(
      <JourneyScreen journey={journey} stage="left" counting />
    )
    for (const link of stages().getAllByRole('link'))
      expect(link.querySelector('svg')).not.toBeNull()
    expect(screen.getByText('flow live for abandoners')).toBeVisible()
    expect(document.cookie).toContain('gros-journey-stage=left')
    view.rerender(
      <JourneyScreen journey={journey} stage="left" uncounted="Why not" />
    )
    expect(screen.getByText('Why not')).toBeVisible()
    view.rerender(<JourneyScreen journey={journey} stage="left" counting />)
    expect(screen.getByText(/^Counting your customers/)).toBeVisible()
  })

  it('shows a flow that starts the same way instead of Build', async () => {
    const journey = await readJourney(client, new Date(now))
    const first = journey.stages.find((s) => s.key === 'first')!
    const slot = first.slots.find((s) => s.key === 'order')!
    slot.beside = [{ ...slot.flows[0]!, name: 'Come again' }]
    slot.flows = []
    render(
      <JourneyScreen
        journey={journey}
        stage="first"
        building={{ flows: [], request: crypto.randomUUID() }}
      />
    )
    expect(
      screen.getByText('Your flow “Come again” starts the same way')
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Build it: Thank you' })
    ).toBeNull()
  })
})
