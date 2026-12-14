import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BillCheck } from '@/features/audiences/bill-check'
import { buildInsights } from '@/features/audiences/insights'
import { sampleCustomerData } from '@/features/audiences/insights-sample'
import type { AudiencesView } from '@/features/audiences/read-model'
import { KlaviyoSavings } from './klaviyo-savings'
import { savingsCard } from './savings-card'

const suppress = vi.hoisted(() => vi.fn())
vi.mock('./suppress-unengaged', () => ({ suppressUnengaged: suppress }))

const insights = buildInsights(
  sampleCustomerData(Date.parse('2026-12-09T12:00:00Z'))
)!
const bill = (over: Partial<BillCheck> = {}): BillCheck => ({
  checkedAt: '2026-12-14T12:00:00.000Z',
  active: 8240,
  planProfiles: 10_000,
  monthlySends: 41_000,
  priceable: true,
  segment: { id: 'Seg123', people: 3120 },
  problem: null,
  ...over
})
const view = (
  b: BillCheck | undefined,
  sample = false,
  refreshing = false
): AudiencesView => ({
  state: 'ready',
  sample,
  insights: b ? { ...insights, bill: b } : insights,
  refreshing
})

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  suppress.mockReset()
})

describe('Home Klaviyo savings card (AUD-HOME-002)', () => {
  it('shows the monthly saving, the segment size and the tier drop', () => {
    render(<KlaviyoSavings owner view={view(bill())} />)
    const card = screen.getByRole('region', { name: 'Lower your Klaviyo bill' })
    expect(card).toHaveTextContent('Save $40/month')
    expect(card).toHaveTextContent('3,120 profiles')
    expect(card).toHaveTextContent(
      'you need the 5,500-profile plan ($110) instead of 10,000 ($150)'
    )
    expect(card).toHaveTextContent('Klaviyo Email plan list prices.')
    expect(
      screen.getByRole('button', { name: 'Review & suppress' })
    ).toBeVisible()
  })

  it('hides the card when suppressing would not change the plan', () => {
    const { container } = render(
      <KlaviyoSavings
        owner
        view={view(bill({ segment: { id: 'Seg123', people: 40 } }))}
      />
    )
    expect(container).toBeEmptyDOMElement()
    expect(
      savingsCard(view(bill({ segment: { id: 'S', people: 0 } })), true)
    ).toBeNull()
  })

  it('says Klaviyo is still counting a new segment', () => {
    render(
      <KlaviyoSavings
        owner
        view={view(bill({ segment: { id: 'Seg123', people: null } }))}
      />
    )
    expect(screen.getByText(/Klaviyo is still counting it/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('names the profiles but no dollars on a plan GROS cannot price', () => {
    render(<KlaviyoSavings owner view={view(bill({ planProfiles: 9_000 }))} />)
    const card = screen.getByRole('region', { name: 'Lower your Klaviyo bill' })
    expect(card).toHaveTextContent('3,120 profiles')
    expect(card).toHaveTextContent('GROS cannot price your Klaviyo plan')
    expect(card).not.toHaveTextContent('$')
  })

  it('does not price an account billed in another currency', () => {
    render(<KlaviyoSavings owner view={view(bill({ priceable: false }))} />)
    expect(
      screen.getByRole('region', { name: 'Lower your Klaviyo bill' })
    ).not.toHaveTextContent('$')
  })

  it('tells the owner when someone changed the GROS segment in Klaviyo', () => {
    render(
      <KlaviyoSavings
        owner
        view={view(bill({ segment: null, problem: 'segment_changed' }))}
      />
    )
    expect(screen.getByText(/Someone changed the rules/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('asks the owner to fix the key when a scope is missing, and hides it from staff', () => {
    const missing = view(
      bill({ active: null, planProfiles: null, problem: 'no_usage_access' })
    )
    render(<KlaviyoSavings owner view={missing} />)
    expect(screen.getByText(/read access to Usage/)).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Update Klaviyo key' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    expect(savingsCard(missing, false)).toBeNull()
  })

  it('tells staff to ask the owner instead of offering suppression', () => {
    render(<KlaviyoSavings owner={false} view={view(bill())} />)
    expect(screen.getByText('Save $40/month')).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Review & suppress' })
    ).toBeNull()
    expect(
      screen.getByText('Ask the workspace owner to suppress them.')
    ).toBeVisible()
  })

  it('labels sample numbers and never suppresses in a sample workspace', async () => {
    const user = userEvent.setup()
    render(<KlaviyoSavings owner view={view(bill(), true)} />)
    expect(screen.getByText(/Sample numbers\./)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Review & suppress' }))
    expect(
      screen.getByRole('button', { name: 'Suppress 3,120 profiles' })
    ).toBeDisabled()
    expect(suppress).not.toHaveBeenCalled()
  })

  it('suppresses only after the owner confirms, then says what happens next', async () => {
    suppress.mockResolvedValue({ ok: true, people: 3120 })
    const user = userEvent.setup()
    render(<KlaviyoSavings owner view={view(bill())} />)
    await user.click(screen.getByRole('button', { name: 'Review & suppress' }))
    expect(suppress).not.toHaveBeenCalled()
    expect(screen.getByText(/Expected saving:/)).toHaveTextContent('$40/month')
    await user.click(
      screen.getByRole('button', { name: 'Suppress 3,120 profiles' })
    )
    expect(suppress).toHaveBeenCalledTimes(1)
    expect(suppress).toHaveBeenCalledWith({ people: 3120 })
    expect(
      await screen.findByText('Klaviyo is suppressing 3,120 profiles.')
    ).toBeVisible()
  })

  it('shows why Klaviyo refused and keeps the dialog open', async () => {
    suppress.mockResolvedValue({
      ok: false,
      message: 'Klaviyo is still counting this segment. Try again soon.'
    })
    const user = userEvent.setup()
    render(<KlaviyoSavings owner view={view(bill())} />)
    await user.click(screen.getByRole('button', { name: 'Review & suppress' }))
    await user.click(
      screen.getByRole('button', { name: 'Suppress 3,120 profiles' })
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('still counting')
  })

  it('offers the connection to owners only, and waits quietly on old reads', () => {
    expect(savingsCard({ state: 'not_connected' }, true)).toEqual({
      state: 'connect',
      reconnect: false
    })
    expect(savingsCard({ state: 'reconnect' }, false)).toBeNull()
    expect(savingsCard({ state: 'reading' }, false)).toEqual({
      state: 'checking'
    })
    expect(savingsCard(view(undefined), true)).toBeNull()
    expect(savingsCard(view(undefined, false, true), true)).toEqual({
      state: 'checking'
    })
  })
})
