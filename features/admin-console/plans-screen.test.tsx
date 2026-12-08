import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  savePlan: vi.fn(),
  setStorePlan: vi.fn(),
  setStoreBilling: vi.fn()
}))
import type { Plans } from './data'
import { PlansScreen, StorePlanCard, price } from './plans-screen'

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
  aiAllocationMicro: 20_000_000
}
const plans = (over: Partial<Plans> = {}): Plans => ({
  super: true,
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
    render(<PlansScreen plans={plans()} editing={null} now={now} />)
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
      <PlansScreen plans={plans()} editing={growth.id} now={now} />
    )
    const form = screen.getByRole('region', { name: 'Change Growth' })
    expect(within(form).getByLabelText('Name')).toHaveValue('Growth')
    expect(within(form).getByLabelText('Price in US dollars')).toHaveValue(
      '149.00'
    )
    unmount()
    render(<PlansScreen plans={plans({ super: false })} editing={growth.id} />)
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
