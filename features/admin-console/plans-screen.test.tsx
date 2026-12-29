import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  savePlan: vi.fn(),
  setStorePlan: vi.fn(),
  setStoreBilling: vi.fn(),
  setCreditRate: vi.fn(),
  adjustCredits: vi.fn()
}))
import type { Plans } from './data'
import {
  PlansScreen,
  StoreCreditsCard,
  StorePlanCard,
  price
} from './plans-screen'

afterEach(cleanup)

const now = new Date('2026-12-10T12:00:00Z')
const growth = {
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'Growth',
  revision: 1,
  priceMinor: 14900,
  currency: 'USD',
  cycleDays: 30,
  allocationMicro: 20_000_000,
  dailyMicro: 2_000_000,
  emailsPerMonth: 30,
  trialDays: 14,
  description: 'An email most days',
  active: true,
  isDefault: false,
  stores: 1
}
const store = {
  storeId: '00000000-0000-4000-8000-000000000101',
  store: 'Demo',
  storeStatus: 'active',
  cycleId: '00000000-0000-4000-8000-0000000000f1',
  planId: growth.id,
  plan: 'Growth',
  priceMinor: 14900,
  billing: 'trial' as const,
  trialEndsAt: '2026-12-08T00:00:00Z',
  note: 'Pilot',
  cycleStarts: '2026-12-01T00:00:00Z',
  cycleEnds: '2026-12-31T00:00:00Z',
  emailsUsed: 4,
  emailsLimit: 30,
  aiUsedMicro: 1_500_000,
  aiAllocationMicro: 20_000_000,
  boughtMicro: 12_000_000,
  creditEntries: 2
}
const plans = (over: Partial<Plans> = {}): Plans => ({
  super: true,
  credits: { markupPercent: 200, revision: 1, soldMinor: 7000 },
  plans: [
    growth,
    {
      ...growth,
      id: '00000000-0000-4000-8000-0000000000d2',
      name: 'Old',
      active: false,
      stores: 0
    }
  ],
  stores: [
    store,
    {
      ...store,
      storeId: '00000000-0000-4000-8000-000000000102',
      store: 'Paying shop',
      billing: 'paying',
      trialEndsAt: null
    }
  ],
  ...over
})

describe('plans and billing (ADM-PLANS)', () => {
  it('lists plans, store use, and an ended trial', () => {
    render(
      <PlansScreen plans={plans()} editing={null} payments="off" now={now} />
    )
    const table = screen.getByRole('table', { name: 'Plans' })
    expect(within(table).getAllByText('$149.00')).toHaveLength(2)
    expect(
      within(table).getByText('Retired: not offered to new stores')
    ).toBeInTheDocument()
    const stores = screen.getByRole('table', { name: 'Store plans' })
    expect(within(stores).getByText('Trial ended')).toBeInTheDocument()
    expect(within(stores).getAllByText('4 of 30')).toHaveLength(2)
    expect(screen.getByText('Create a plan')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Change Growth' })).toBeNull()
  })

  it('opens the change form for ?edit=, and hides changes from plain admins', () => {
    const { unmount } = render(
      <PlansScreen
        plans={plans()}
        editing={growth.id}
        payments="off"
        now={now}
      />
    )
    const form = screen.getByRole('region', { name: 'Change Growth' })
    expect(within(form).getByLabelText('Name')).toHaveValue('Growth')
    expect(within(form).getByLabelText('Price in US dollars')).toHaveValue(
      '149.00'
    )
    unmount()
    render(
      <PlansScreen
        plans={plans({ super: false })}
        editing={growth.id}
        payments="off"
      />
    )
    expect(screen.queryByText('Create a plan')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Change Growth' })).toBeNull()
  })

  it('shows one store its plan and offers no retired or current plan', () => {
    render(<StorePlanCard plans={plans()} storeId={store.storeId} now={now} />)
    expect(screen.getByText('Note: Pilot')).toBeInTheDocument()
    expect(screen.queryByText('Change plan')).toBeNull()
    expect(screen.getByText(/No other plan is offered/)).toBeInTheDocument()
  })

  it('offers other active plans with their trial', () => {
    const basic = {
      ...growth,
      id: '00000000-0000-4000-8000-0000000000d3',
      name: 'Basic',
      priceMinor: 4900,
      isDefault: true
    }
    const p = plans()
    render(
      <StorePlanCard
        plans={{ ...p, plans: [...p.plans, basic] }}
        storeId={store.storeId}
        now={now}
      />
    )
    expect(screen.getByText('Change plan')).toBeInTheDocument()
    const choices = screen
      .getAllByRole('option')
      .map((o) => o.textContent ?? '')
      .filter((t) => t.includes('every'))
    expect(choices).toEqual(['Basic: $49.00 every 30 days, 14-day trial'])
  })

  it('writes prices in dollars', () => {
    expect(price(0)).toBe('Free')
    expect(price(4900)).toBe('$49.00')
  })
})

describe('GROS credits (GROS-CREDITS-001)', () => {
  const show = (
    over: Partial<Plans> = {},
    payments: Parameters<typeof PlansScreen>[0]['payments'] = 'live'
  ) =>
    render(
      <PlansScreen plans={plans(over)} editing={null} payments={payments} />
    )

  it('shows the rate, what was bought, and what the free credits cost', () => {
    show()
    expect(
      screen.getByText(/\$1\.00 of real AI uses \$2\.00 of a store/)
    ).toHaveTextContent('Stores can buy more by card on Stripe.')
    expect(screen.getByText('$70.00')).toBeInTheDocument()
    // Two stores with $12.00 each.
    expect(screen.getByText('$24.00')).toBeInTheDocument()
    expect(
      screen.getAllByText('$10.00 of real AI, $2.00 a day at most')
    ).toHaveLength(2)
    expect(screen.getAllByText('$12.00 extra left')).toHaveLength(2)
    expect(
      screen.getByLabelText('Credits for $1.00 of real AI, US dollars')
    ).toHaveValue('2.00')
  })

  it('puts the real AI cost of each kind of work beside its credits', () => {
    render(
      <PlansScreen
        plans={plans()}
        payments="live"
        editing={null}
        costs={[
          {
            kind: 'email',
            jobs: 4,
            creditsMicro: 8_000_000,
            costMicro: 4_000_000
          }
        ]}
      />
    )
    const row = screen
      .getByRole('table', { name: 'What work costs, last 30 days' })
      .querySelectorAll('[role=row]')[1]!
    expect(row).toHaveTextContent('Emails420$2.00$1.00$1.00')
  })

  it('says how buying is set up, and lets only super admins change credits', () => {
    for (const [payments, words] of [
      ['off', /Buying is off until Stripe is set up/],
      ['test', /Stripe is in test mode/],
      ['fake', /Sample payments: no card is charged/]
    ] as const) {
      show({ super: false }, payments)
      expect(screen.getByText(words)).toBeInTheDocument()
      expect(screen.queryByText('Change the rate')).toBeNull()
      cleanup()
    }
    const card = (isSuper: boolean) =>
      render(
        <StoreCreditsCard
          plans={plans({ super: isSuper })}
          storeId={store.storeId}
        />
      )
    card(false)
    expect(screen.getByText(/\$12\.00 left/)).toBeInTheDocument()
    expect(screen.queryByText('Add or remove credits')).toBeNull()
    cleanup()
    card(true)
    expect(screen.getByText('Add or remove credits')).toBeInTheDocument()
  })
})
