import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type { DashboardData } from './dashboard'
import { DashboardScreen } from './dashboard-screen'
import type { AuditRow, KlaviyoHealth, Plans, StoreRow } from './data'

afterEach(cleanup)

const now = new Date('2026-12-30T12:00:00Z')
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const store = (n: number, over: Partial<StoreRow> = {}): StoreRow => ({
  id: id(n),
  name: `Store ${n}`,
  slug: `store-${n}`,
  status: 'active',
  timezone: 'UTC',
  onboarding: 'complete',
  createdAt: '2026-12-01T00:00:00Z',
  owner: 'owner@shop.test',
  ownerInvite: null,
  members: 1,
  invites: 0,
  klaviyo: 'active',
  lastActivity: `2026-12-1${n}T00:00:00Z`,
  ...over
})
const health = (
  n: number,
  over: Partial<KlaviyoHealth[number]> = {}
): KlaviyoHealth[number] => ({
  storeId: id(n),
  store: `Store ${n}`,
  status: 'active',
  key: {
    status: 'active',
    checkedAt: '2026-12-29T00:00:00Z',
    account: 'ABC',
    missingScopes: [],
    apiRevision: '2026-01-15'
  },
  aiConnection: null,
  history: null,
  lastFailure: null,
  drafts: { drafted: 0, refused: 0, lastRefusal: null },
  ...over
})
const billing = (
  n: number,
  over: Partial<Plans['stores'][number]> = {}
): Plans['stores'][number] => ({
  storeId: id(n),
  store: `Store ${n}`,
  storeStatus: 'active',
  cycleId: null,
  planId: null,
  plan: 'Growth',
  priceMinor: 9900,
  billing: 'paying',
  trialEndsAt: null,
  note: null,
  cycleStarts: null,
  cycleEnds: null,
  emailsUsed: 3,
  emailsLimit: 20,
  aiUsedMicro: 0,
  aiAllocationMicro: 5_000_000,
  boughtMicro: 0,
  creditEntries: 0,
  ...over
})
const data = (over: Partial<DashboardData> = {}): DashboardData => ({
  stores: [store(1)],
  klaviyo: [health(1)],
  plans: {
    super: true,
    credits: { markupPercent: 200, revision: 1, soldMinor: 0 },
    plans: [],
    stores: [billing(1)]
  },
  usage: {
    accounting: {
      version: 1,
      usageMicro: 12_345_678,
      estimatedMicro: 0,
      unclassifiedMicro: 0,
      budgetMicro: 12_345_678,
      calls: 9,
      knownCalls: 9,
      unclassifiedCalls: 0,
      failed: 0
    },
    days: 30,
    since: '2026-12-01T00:00:00Z',
    cap: {
      capMicro: 1_000_000,
      updatedAt: '2026-12-01T00:00:00Z',
      spentTodayMicro: 0,
      reservedTodayMicro: 0
    },
    byDay: [],
    byStore: [],
    byFeature: [],
    byModel: [],
    byAgent: []
  },
  openTickets: 0,
  websiteMessages: 0,
  switches: [{ label: 'Real AI', state: 'off', detail: 'Off' }],
  retirement: [],
  ...over
})
const show = (over: Partial<DashboardData> = {}, log: AuditRow[] | null = []) =>
  render(<DashboardScreen data={data(over)} log={log} now={now} />)
const attention = () =>
  within(screen.getByRole('list', { name: 'Needs attention' }))
    .getAllByRole('link')
    .map((l) => [l.textContent, l.getAttribute('href')])
const figure = (name: RegExp) => screen.getByRole('link', { name })

describe('the admin Dashboard (ADM-DASH-001)', () => {
  it('shows the four numbers, each opening its page', () => {
    show({
      stores: [
        store(1),
        store(2, { klaviyo: null, onboarding: 'in_progress' }),
        store(3, { status: 'paused' })
      ]
    })
    expect(figure(/^Active stores/)).toHaveTextContent(
      'Active stores21 setting up · 1 paused'
    )
    expect(figure(/^Klaviyo connected/)).toHaveTextContent('1 of 2')
    expect(figure(/^Paying stores/)).toHaveAttribute('href', '/admin/plans')
    expect(figure(/^AI cost/)).toHaveTextContent('$12.35')
  })

  it('says so when nothing needs attention', () => {
    show()
    expect(
      screen.getByRole('heading', { name: 'Nothing needs attention' })
    ).toBeInTheDocument()
  })

  it('puts the platform first, then one row per store with every problem', () => {
    show({
      openTickets: 1,
      websiteMessages: 2,
      switches: [
        { label: 'Competitor inbox', state: 'attention', detail: 'Not working' }
      ],
      stores: [store(1), store(2), store(3, { status: 'paused' })],
      klaviyo: [
        health(1, {
          drafts: { drafted: 0, refused: 2, lastRefusal: 'No' }
        }),
        health(3, { key: null })
      ],
      plans: {
        ...data().plans!,
        stores: [
          billing(1, { billing: 'past_due', aiUsedMicro: 5_000_000 }),
          billing(2, {
            billing: 'trial',
            trialEndsAt: '2026-12-29T00:00:00Z'
          }),
          billing(3, { billing: 'past_due', storeStatus: 'paused' })
        ]
      }
    })
    expect(attention()).toEqual([
      ['Support1 open question', '/admin/operations'],
      ['Messages from the website2 to answer', '/admin/new-clients'],
      ['Competitor inboxNot working', '/admin/operations'],
      [
        'Store 12 drafts refused by Klaviyo · Payment is past due · Out of credits',
        `/admin/clients/${id(1)}`
      ],
      ['Store 2Trial ended', `/admin/clients/${id(2)}`]
    ])
  })

  it('does not call a running trial or bought credits a problem', () => {
    show({
      plans: {
        ...data().plans!,
        stores: [
          billing(1, {
            billing: 'trial',
            trialEndsAt: '2026-12-31T00:00:00Z',
            aiUsedMicro: 5_000_000,
            boughtMicro: 1
          })
        ]
      }
    })
    expect(
      screen.getByRole('heading', { name: 'Nothing needs attention' })
    ).toBeInTheDocument()
  })

  it('says which reads failed, and never shows them as zero or fine', () => {
    show(
      {
        stores: null,
        klaviyo: null,
        plans: null,
        usage: null,
        openTickets: null
      },
      null
    )
    expect(attention()).toEqual([
      [
        'Some numbers did not openCould not read stores, Klaviyo health, plans and billing, AI cost, support. Try again.',
        '/admin/dashboard'
      ]
    ])
    expect(screen.getAllByText('Unknown')).toHaveLength(4)
    expect(screen.getByText('The admin log did not open.')).toBeInTheDocument()
  })

  it('lists the stores used last first, with plan and emails', () => {
    show({ stores: [store(1), store(2)] })
    const rows = within(
      screen.getByRole('table', { name: 'Stores' })
    ).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Store 2')
    expect(rows[1]).toHaveTextContent('No plan')
    expect(rows[2]).toHaveTextContent('Growth')
    expect(rows[2]).toHaveTextContent('3 of 20')
  })

  it('warns about a model shutting down, not about an unchecked date', () => {
    show({
      retirement: [
        { name: 'model-a', state: 'soon', detail: 'Shuts down soon' },
        { name: 'model-b', state: 'unknown', detail: 'Never checked' },
        { name: 'model-c', state: 'ok', detail: 'Fine' }
      ]
    })
    expect(attention()).toEqual([
      ['model-aShuts down soon', '/admin/operations']
    ])
  })

  it('keeps long lists short: six rows, the rest under one line', () => {
    show({
      switches: Array.from({ length: 8 }, (_, i) => ({
        label: `Switch ${i}`,
        state: 'attention' as const,
        detail: 'Fix'
      }))
    })
    expect(attention()).toHaveLength(6)
    expect(screen.getByText('2 more')).toBeInTheDocument()
  })
})
