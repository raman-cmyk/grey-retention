import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ setAiDailyCap: vi.fn() }))
import { AiScreen, KlaviyoScreen, dollars } from './ai-screen'
import type { AiUsage, KlaviyoHealth } from './data'

afterEach(cleanup)

const store = '00000000-0000-4000-8000-000000000101'
const usage: AiUsage = {
  accounting: {
    version: 1,
    usageMicro: 1_450_000,
    estimatedMicro: 0,
    unclassifiedMicro: 0,
    budgetMicro: 1_450_000,
    calls: 13,
    knownCalls: 13,
    unclassifiedCalls: 0,
    failed: 1
  },
  days: 7,
  since: '2026-12-01',
  cap: {
    capMicro: 500_000,
    updatedAt: '2026-12-01T00:00:00Z',
    spentTodayMicro: 200_000,
    reservedTodayMicro: 0
  },
  byDay: [
    { day: '2026-12-06', storesMicro: 1_000_000, platformMicro: 0 },
    { day: '2026-12-07', storesMicro: 250_000, platformMicro: 200_000 }
  ],
  byStore: [
    {
      storeId: store,
      store: 'North Shop',
      spentMicro: 1_250_000,
      todayMicro: 250_000,
      calls: 12,
      allocationMicro: 10_000_000,
      usedMicro: 3_000_000,
      dailyMicro: 1_000_000,
      plan: 'Starter',
      cycleEnds: '2026-12-31T00:00:00Z'
    }
  ],
  byFeature: [
    { feature: 'copy', spentMicro: 1_250_000, calls: 12 },
    { feature: 'platform: learning', spentMicro: 200_000, calls: 1 }
  ],
  byModel: [
    {
      provider: 'gemini',
      model: 'flash',
      runs: 12,
      costMicro: 1_250_000,
      failed: 1
    }
  ],
  byAgent: [
    {
      agent: 'copywriter',
      runs: 12,
      costMicro: 1_250_000,
      fallbacks: 1,
      failed: 0
    }
  ]
}

describe('AI cost (ADM-AI)', () => {
  it('writes micro-dollars as dollars', () => {
    expect(dollars(1_250_000)).toBe('$1.25')
    expect(dollars(3_100)).toBe('$0.0031')
    expect(dollars(0)).toBe('$0.00')
    expect(dollars(1)).toBe('$0.000001')
    expect(dollars(2_798_142)).toBe('$2.798142')
  })

  it('shows spend per store, job and model, and names GROS’s own AI', () => {
    render(<AiScreen usage={usage} isSuper />)
    expect(screen.getByRole('link', { name: 'North Shop' })).toHaveAttribute(
      'href',
      `/admin/clients/${store}`
    )
    expect(screen.getByText('Writing')).toBeInTheDocument()
    expect(
      screen.getByText('GROS itself: Learning from results')
    ).toBeInTheDocument()
    expect(screen.getAllByText(/flash/).length).toBeGreaterThan(0)
    // The cap form stays closed until opened.
    expect(screen.getByText('Change the cap')).toBeInTheDocument()
    // Totals: two days of store spend and GROS's own 0.2 today.
    const tiles = Array.from(document.querySelectorAll('.gros-tile')).map(
      (t) => t.textContent
    )
    expect(tiles).toEqual([
      'Usage cost$1.45',
      'Unconfirmed$0.00',
      'Unclassified history$0.00',
      'Counted against limits$1.45'
    ])
    // 30 days is not chosen; 7 is.
    expect(screen.getByRole('link', { name: '7 days' })).toHaveAttribute(
      'href',
      '/admin/ai?days=7'
    )
    // Every day's numbers, split into stores and GROS itself.
    const perDay = within(
      screen.getByRole('table', { name: 'AI budget per day' })
    )
    expect(perDay.getAllByRole('row')).toHaveLength(3)
    expect(perDay.getByText('$0.20')).toBeInTheDocument()
    expect(screen.getByText(/\$3\.00 of \$10\.00 \(30%\)/)).toBeInTheDocument()
  })

  it('hides the cap form from a plain admin', () => {
    render(<AiScreen usage={usage} isSuper={false} />)
    expect(screen.queryByText('Change the cap')).toBeNull()
  })

  it('says when the numbers cannot be read, keeping the window', () => {
    render(<AiScreen usage={null} isSuper days={7} />)
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/admin/ai?days=7'
    )
  })

  it('says so when nothing was spent', () => {
    render(
      <AiScreen
        usage={{
          ...usage,
          byDay: usage.byDay.map((d) => ({
            ...d,
            storesMicro: 0,
            platformMicro: 0
          }))
        }}
        isSuper
      />
    )
    expect(
      screen.getByText('No metered budget activity in these days.')
    ).toBeInTheDocument()
  })
})

describe('Klaviyo health (ADM-KLAVIYO)', () => {
  const stores: KlaviyoHealth = [
    {
      storeId: store,
      store: 'North Shop',
      status: 'active',
      key: {
        status: 'active',
        checkedAt: '2026-12-07T10:00:00Z',
        account: 'AB12',
        missingScopes: ['campaigns:write'],
        apiRevision: '2025-10-15'
      },
      aiConnection: null,
      history: null,
      lastFailure: {
        kind: 'brand.read_history',
        at: '2026-12-07T09:00:00Z',
        error: 'rate_limited',
        class: 'transient'
      },
      drafts: { drafted: 2, refused: 1, lastRefusal: 'Write lock on' }
    }
  ]

  it('shows the switches and each store’s key, history, drafts and last failure', () => {
    render(
      <KlaviyoScreen
        stores={stores}
        switches={[
          {
            label: 'Klaviyo reading',
            state: 'off',
            detail: 'Off: sample data.'
          }
        ]}
      />
    )
    expect(
      screen.getByRole('heading', { name: /1 of 1 stores connected, 1 need/ })
    ).toBeInTheDocument()
    const switches = within(
      screen.getByRole('table', { name: 'Klaviyo switches' })
    )
    expect(switches.getByText('sample data.')).toBeInTheDocument()
    const perStore = within(
      screen.getByRole('table', { name: 'Klaviyo per store' })
    )
    expect(perStore.getByText('Works, some access missing')).toBeInTheDocument()
    expect(perStore.getByText(/missing campaigns:write/)).toBeInTheDocument()
    expect(perStore.getByText('Never')).toBeInTheDocument()
    expect(perStore.getByText('2 made, 1 refused')).toBeInTheDocument()
    expect(perStore.getByText(/rate_limited/)).toBeInTheDocument()
  })
})
