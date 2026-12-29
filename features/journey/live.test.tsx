import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'

vi.mock('server-only', () => ({}))
const world = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/env/server', async (original) => ({
  ...(await original<object>()),
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase', ADAPTER_MODE: 'real' })
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: {
          mode: 'live',
          status: 'connected',
          updated_at: 'v1',
          account_currency: 'EUR'
        },
        error: null
      })
    }
    return { from: () => query }
  }
}))
vi.mock('@/features/connections/live-klaviyo', () => ({
  klaviyoMode: () => 'live'
}))
vi.mock('@/features/popups/lists', () => ({
  liveKlaviyoClient: async () => world.client
}))

import { flowsPath } from '@/lib/providers/klaviyo/history'
import { clickRate, liveFlows, rangeOf } from './live'
import { LiveScreen } from './live-screen'
import { forgetFlows, forgetJourneys, liveView } from './read'

const owner = (tenantId = 'a') =>
  ({ kind: 'client', tenantId, tenantRole: 'owner' }) as ClientRequestContext
const recorded = recordedFlowsTransport(() => new Date())
let asked: Record<string, unknown>[] = []
type Answer = Awaited<ReturnType<KlaviyoTransport>>
/** The recorded store, whose report or flows may answer differently. */
const store = (
  over: {
    report?: (answer: Answer) => Answer
    all?: (answer: Answer, url: string) => Answer
  } = {}
) => {
  world.client = {
    client: klaviyoClient(`pk_${'0'.repeat(34)}`, {
      maxWaits: 0,
      transport: async (r) => {
        // The recorded store has one page; a later one is its first again.
        const answer = await recorded({
          ...r,
          url: r.url.replace(/&page(\[|%5B)cursor(\]|%5D)=p$/, '')
        })
        if (r.method === 'POST') {
          asked.push(JSON.parse(r.body!).data.attributes)
          return over.report?.(answer) ?? answer
        }
        return over.all?.(answer, r.url) ?? answer
      }
    })
  }
}
beforeEach(() => {
  asked = []
  forgetJourneys()
  store()
})
afterEach(cleanup)

const shown = async (range: 7 | 30 | 90 = 30) => {
  const view = await liveView(owner(), range)
  if (view.state !== 'ready') throw new Error(view.state)
  return view
}

describe('live flows (FLOW-106)', () => {
  it('adds up each flow’s emails and texts, best sales first', async () => {
    const { live, notes } = await shown()
    expect(notes).toEqual([])
    expect(live.rows.map((r) => [r.name, r.place, r.total?.sales])).toEqual([
      ['Checkout reminder (Jan)', 'Left checkout', 4386],
      ['New subs 2025 FINAL', 'Welcome', 3120],
      ['Post purchase v3', 'Thank you', 1315]
    ])
    // The total is what the rows say, never more.
    expect(live.total).toEqual({
      sent: 2517,
      delivered: 2517,
      clicked: 331,
      sales: 8821
    })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({
      timeframe: { key: 'last_30_days' },
      conversion_metric_id: 'MtrOrd'
    })
  })

  it('asks Klaviyo once per range, not on every view', async () => {
    await Promise.all([shown(), shown()])
    await shown()
    expect(asked).toHaveLength(1)
    await shown(7)
    expect(asked).toHaveLength(2)
    expect(asked[1]).toMatchObject({ timeframe: { key: 'last_7_days' } })
    // Another store never sees them.
    await liveView(owner('b'), 7)
    expect(asked).toHaveLength(3)
  })

  it('shows the flows without numbers when the report fails', async () => {
    store({ report: () => ({ status: 429, headers: {}, body: '' }) })
    const { live, notes } = await shown()
    expect(live.rows).toHaveLength(3)
    expect(live.total).toBeNull()
    expect(notes).toEqual([
      'No numbers right now. Klaviyo answers this twice a minute. Try again in a minute.'
    ])
    render(
      <LiveScreen live={live} range={30} currency="EUR" notes={notes} retry />
    )
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/journey/live?days=30'
    )
    // Unknown is never shown as zero.
    expect(screen.queryByText(/Sales/)).toBeNull()
    expect(screen.queryByText(/€0/)).toBeNull()
    cleanup()
    // A failure is not remembered.
    store()
    expect((await shown()).live.total).not.toBeNull()
  })

  it('does not add up half an answer', async () => {
    store({
      report: (answer) => ({
        ...answer,
        body: JSON.stringify({
          ...JSON.parse(answer.body),
          links: { next: 'https://a.klaviyo.com/api/flow-values-reports?p=2' }
        })
      })
    })
    const { live, notes } = await shown()
    expect(live.total).toBeNull()
    expect(notes[0]).toContain('did not give all of them')
  })

  it('never says nothing is live when Klaviyo did not answer in full', async () => {
    // Every flow is listed as live or not; none of their steps can be read.
    store({
      all: (answer, url) =>
        /\/api\/flows\/Flw/.test(url)
          ? { status: 429, headers: { 'retry-after': '60' }, body: '' }
          : answer
    })
    const { live, notes } = await shown()
    expect(live.rows.map((r) => r.id)).toEqual(['FlwChk', 'FlwWel', 'FlwPost'])
    expect(live.rows[0]!.place).toBe('Not checked yet')
    expect(live.total?.sales).toBe(8821)
    expect(notes).toEqual([])

    render(
      <LiveScreen
        live={{ rows: [], total: null }}
        range={30}
        currency={null}
        notes={[
          'Klaviyo did not list all your flows, so some may be missing here.'
        ]}
        retry
      />
    )
    expect(screen.queryByText('No flow is live yet')).toBeNull()
    expect(
      screen.getByRole('heading', { name: 'No live flow found' })
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Build flows' })).toBeNull()
  })

  it('offers no quick retry when the day’s answers are used up', async () => {
    store({
      report: () => ({
        status: 429,
        headers: { 'retry-after': '30000' },
        body: ''
      })
    })
    const view = await shown()
    expect(view.notes[0]).toContain('for today')
    expect(view.retry).toBe(false)
  })

  it('shows a flow GROS just turned on or off at once', async () => {
    expect((await shown()).live.rows).toHaveLength(3)
    store({
      all: (answer) => ({
        ...answer,
        body: answer.body.replaceAll('"live"', '"draft"')
      })
    })
    // Remembered, also for another store's change.
    await forgetFlows('b')
    expect((await shown()).live.rows).toHaveLength(3)
    await forgetFlows('a')
    expect((await shown()).live.rows).toHaveLength(0)
  })

  it('reads the whole list of a store with many flows', async () => {
    let pages = 0
    store({
      all: (answer, url) => {
        if (!/\/api\/flows\/?\?/.test(url)) return answer
        pages++
        if (pages === 4) return answer
        return {
          ...answer,
          body: JSON.stringify({
            ...JSON.parse(answer.body),
            data: [],
            links: { next: `https://a.klaviyo.com${flowsPath}&page[cursor]=p` }
          })
        }
      }
    })
    const { live, notes } = await shown()
    expect(pages).toBe(4)
    expect(live.rows).toHaveLength(3)
    expect(notes).toEqual([])
  })

  it('keeps the numbers of the other flows when one has a hole', () => {
    const flow = (id: string) => ({
      id,
      name: id,
      status: 'live' as const,
      channels: []
    })
    const one = { sent: 9, delivered: 9, clicked: 1, sales: 5 }
    const { rows, total } = liveFlows(
      { stages: [], other: [flow('x'), flow('y')] },
      new Map([
        ['x', one],
        ['y', { ...one, sales: 0 }]
      ]),
      new Set(['y'])
    )
    expect(rows.map((r) => r.total)).toEqual([one, null])
    expect(total).toBeNull()
  })

  it('does not call a number Klaviyo left out zero', async () => {
    store({
      report: (answer) => ({
        ...answer,
        body: answer.body.replace(
          /"conversion_value":\d+/,
          '"conversion_value":null'
        )
      })
    })
    const { live, notes } = await shown()
    expect(live.total).toBeNull()
    expect(live.rows.filter((r) => r.total === null)).toHaveLength(1)
    expect(notes[0]).toContain('did not give every number')
  })

  it('does not call an answer whole when it has numbers of no flow', async () => {
    store({
      report: (answer) => ({
        ...answer,
        body: answer.body.replace(/"flow_id":"[^"]+"/, '"flow_id":null')
      })
    })
    expect((await shown()).live.total).toBeNull()
  })

  it('asks again soon after a list with holes', async () => {
    const clock = vi.spyOn(Date, 'now')
    try {
      store({
        all: (answer, url) =>
          /\/api\/metrics\/?(\?|$)/.test(url)
            ? {
                ...answer,
                body: answer.body
                  .replaceAll('"Placed Order"', '"Something else"')
                  .replace('"data":[', '"data":[{"id":"x"},')
              }
            : answer
      })
      expect((await shown()).live.total).toBeNull()
      store()
      const later = Date.now() + 3 * 60_000
      clock.mockImplementation(() => later)
      expect((await shown()).live.total).not.toBeNull()
    } finally {
      clock.mockRestore()
    }
  })

  it('does not blame the store for events Klaviyo did not list', async () => {
    store({
      all: (answer, url) =>
        /\/api\/metrics\/?(\?|$)/.test(url)
          ? {
              ...answer,
              body: answer.body
                .replaceAll('"Placed Order"', '"Something else"')
                .replace('"data":[', '"data":[{"id":"x"},')
            }
          : answer
    })
    const { notes } = await shown()
    expect(notes[0]).toContain('did not list all your events')
    expect(asked).toHaveLength(0)
  })

  it('says when the store’s orders do not reach Klaviyo', async () => {
    store({
      all: (answer) => ({
        ...answer,
        body: answer.body.replaceAll('"Placed Order"', '"Something else"')
      })
    })
    const { live, notes } = await shown()
    expect(live.rows.length).toBeGreaterThan(0)
    expect(notes[0]).toContain('no orders')
    expect(asked).toHaveLength(0)
  })

  it('shows money in the account’s currency, and the open range', async () => {
    const { live, currency } = await shown()
    expect(currency).toBe('EUR')
    render(
      <LiveScreen
        live={live}
        range={30}
        currency={currency}
        notes={[]}
        retry={false}
      />
    )
    expect(screen.getByText('€8,821')).toBeVisible()
    const row = screen.getByText('Checkout reminder (Jan)').closest('li')!
    expect(row).toHaveTextContent('675')
    expect(row).toHaveTextContent('13%')
    expect(
      within(row).getByRole('link', {
        name: 'See flow Checkout reminder (Jan)'
      })
    ).toHaveAttribute('href', '/journey/FlwChk')
    expect(screen.getByRole('link', { name: '30 days' })).toHaveAttribute(
      'aria-current',
      'true'
    )
    expect(screen.getByRole('link', { name: '7 days' })).toHaveAttribute(
      'href',
      '/journey/live?days=7'
    )
  })

  it('leaves out flows that are off, and says when none is live', async () => {
    store({
      all: (answer) => ({
        ...answer,
        body: answer.body.replaceAll('"live"', '"draft"')
      })
    })
    const { live, notes } = await shown()
    expect(live.rows).toEqual([])
    expect(asked).toHaveLength(0)
    render(
      <LiveScreen
        live={live}
        range={30}
        currency={null}
        notes={notes}
        retry={false}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'No flow is live yet' })
    ).toBeVisible()
  })

  it('a live flow that sent nothing is zero, not unknown', () => {
    const flow = { id: 'x', name: 'x', status: 'live' as const, channels: [] }
    const { rows } = liveFlows({ stages: [], other: [flow] }, new Map())
    expect(rows[0]!.total?.sent).toBe(0)
    expect(clickRate(rows[0]!.total!)).toBeNull()
  })

  it('takes only the ranges it offers', () => {
    expect(rangeOf('7')).toBe(7)
    expect(rangeOf('365')).toBe(30)
    expect(rangeOf(undefined)).toBe(30)
  })
})
