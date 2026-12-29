import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
import {
  klaviyoClient,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import { readJourney } from './read'
import { parsePopup, readKlaviyoPopups, type SitePopups } from './site-popups'
import { combine } from './site-popups-read'
import { goTo, showFlows } from './testing'
import { popupsCaption, Visitors } from './visitors'

afterEach(cleanup)
const recorded = recordedFlowsTransport(() => new Date())
const clientOf = (transport: KlaviyoTransport) =>
  klaviyoClient(`pk_${'0'.repeat(34)}`, { transport, maxWaits: 0 })
const read = (transport: KlaviyoTransport = recorded) =>
  readKlaviyoPopups(clientOf(transport), () => true)

const version = (over: object) => ({
  type: 'popup',
  status: 'live',
  specialties: [],
  triggers: [{ type: 'delay' }],
  steps: [],
  ...over
})
const answer = (...versions: object[]) => ({
  data: { attributes: { definition: { versions } } }
})
const none: SitePopups = {
  live: [],
  waiting: [],
  backInStock: [],
  off: 0,
  tools: [],
  site: true,
  unread: null
}
const gros = (over: object = {}) => ({
  formId: null,
  shown: true,
  seen: true,
  popup: {
    id: 'g1',
    from: 'gros' as const,
    name: 'Card game',
    says: null,
    stats: { views: 10, submissions: 1 }
  },
  ...over
})

describe('the store’s live Klaviyo popups (FLOW-110)', () => {
  it('reads what the popup says and its numbers, and only reads', async () => {
    const asked: string[] = []
    const popups = await read((r) => {
      asked.push(`${r.method} ${new URL(r.url).pathname}`)
      return recorded(r)
    })
    expect(popups).toEqual({
      popups: [
        {
          id: 'FrmPop',
          name: 'Popup new 2',
          says: 'Get 10% off your first mat',
          backInStock: false,
          stats: { views: 6240, submissions: 287 }
        },
        expect.objectContaining({ id: 'FrmBis', backInStock: true })
      ],
      off: 1,
      complete: true
    })
    // The form that is off is not opened.
    expect(asked).toEqual([
      'GET /api/forms',
      'GET /api/forms/FrmPop',
      'GET /api/forms/FrmBis',
      'POST /api/form-values-reports'
    ])
  })

  it('a form built into the page is no popup, and an unknown answer is not "none"', () => {
    expect(parsePopup(answer(version({ type: 'embed' })))).toBe('none')
    expect(parsePopup(answer(version({ status: 'draft' })))).toBe('unknown')
    expect(parsePopup({})).toBe('unknown')
    // Only the live version counts, not a draft beside it.
    expect(
      parsePopup(
        answer(version({ status: 'draft' }), version({ type: 'embed' }))
      )
    ).toBe('none')
    // One test version that opens by itself is enough.
    expect(
      parsePopup(
        answer(version({ triggers: [{ type: 'back_in_stock' }] }), version({}))
      )
    ).toMatchObject({ backInStock: false })
  })

  it('a form that could not be read leaves the answer open', async () => {
    const popups = await read((r) =>
      r.url.includes('/api/forms/FrmPop')
        ? Promise.resolve({ status: 503, headers: {}, body: '' })
        : recorded(r)
    )
    expect(popups.complete).toBe(false)
    expect(combine(popups, [], []).unread).not.toBeNull()
  })
})

describe('putting the sources together', () => {
  it('counts a GROS popup kept as a Klaviyo form once', async () => {
    const klaviyo = await read()
    const both = combine(klaviyo, [gros({ formId: 'FrmPop' })], [])
    expect(both.live.map((p) => p.id)).toEqual(['g1'])
    expect(both.live[0]!.stats).toEqual({ views: 6240, submissions: 287 })
  })

  it('a back in stock form is never the visitors’ popup', async () => {
    const klaviyo = await read()
    const only = {
      ...klaviyo,
      popups: klaviyo.popups.filter((p) => p.backInStock)
    }
    const seen = combine(only, [], [])
    expect(seen.live).toEqual([])
    expect(seen.backInStock).toEqual(['Back in stock'])
    expect(popupsCaption(seen)).toBe('No popup live')
  })

  it('a popup the website never asked for is not live', () => {
    const read = { popups: [], off: 0, complete: true }
    const seen = combine(read, [gros({ seen: false })], [])
    expect(seen.live).toEqual([])
    expect(seen.waiting).toHaveLength(1)
  })
})

describe('the Visitors stage', () => {
  it('shows the live popup on the journey', async () => {
    const popups = combine(await read(), [], null)
    goTo('?stage=visitors')
    showFlows(await readJourney(clientOf(recorded)), { popups })
    expect(
      screen.getByRole('link', { name: 'Popup, live, 287 sign-ups' })
    ).toHaveAttribute('href', '/popups')
    expect(screen.getByRole('button', { name: /^Visitors/ })).toHaveTextContent(
      '1 popup live'
    )
    expect(screen.getByText('Get 10% off your first mat')).toBeVisible()
    expect(screen.getByText('Yours in Klaviyo: “Popup new 2”')).toBeVisible()
    expect(
      screen.getByText('6,240 views, 287 sign-ups in 30 days')
    ).toBeVisible()
  })

  it('says plainly that there is no popup', () => {
    render(<Visitors popups={{ ...none, off: 23 }} />)
    expect(screen.getByText('No popup is live on your website')).toBeVisible()
    expect(screen.getByText('23 forms in Klaviyo are off.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Make a popup' })).toBeVisible()
  })

  it('never says "no popup" for what it could not check', () => {
    const unread = {
      reason: 'Your Klaviyo key cannot read forms.',
      settings: true
    }
    const popups = { ...none, unread }
    expect(popupsCaption(popups)).toBe('Popups not checked')
    expect(popupsCaption(null)).toBe('Popups not checked')
    render(<Visitors popups={popups} />)
    expect(screen.queryByText(/No popup/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Settings' })).toBeVisible()
  })

  it('names another popup app, and says when the website was not opened', () => {
    const { rerender } = render(
      <Visitors popups={{ ...none, tools: ['Privy'] }} />
    )
    expect(screen.queryByText('No popup is live on your website')).toBeNull()
    expect(screen.getByText('Privy is on your website')).toBeVisible()
    rerender(<Visitors popups={{ ...none, site: false }} />)
    expect(
      screen.getByText('No popup is live in Klaviyo or GROS')
    ).toBeVisible()
    expect(
      screen.getByText('GROS could not open your website to look there.')
    ).toBeVisible()
  })
})
