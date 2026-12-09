import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildInsights } from '@/features/audiences/insights'
import { sampleCustomerData } from '@/features/audiences/insights-sample'
import type { AudiencesView } from '@/features/audiences/read-model'
import { KlaviyoSavings } from './klaviyo-savings'

vi.mock('./read-billing-count', () => ({
  readBillingCount: vi.fn().mockResolvedValue(8000)
}))

const insights = buildInsights(
  sampleCustomerData(Date.parse('2026-12-09T12:00:00Z'))
)!
const live = {
  state: 'ready',
  sample: false,
  insights,
  refreshing: false
} satisfies AudiencesView

afterEach(cleanup)

describe('Home Klaviyo savings', () => {
  it('shows one real candidate group and opens list cleanup directly', () => {
    render(<KlaviyoSavings owner view={live} />)
    expect(screen.getByText('3,480 profiles to review')).toBeVisible()
    expect(screen.getByText(/in Unengaged 180 days/)).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Review list cleanup' })
    ).toHaveAttribute('href', '/audiences?tab=segments&view=cleanup')
  })

  it('keeps the pre-hydration calculator disabled and omits submitted field names', () => {
    const doc = new DOMParser().parseFromString(
      renderToString(<KlaviyoSavings owner view={live} />),
      'text/html'
    )
    const controls = [
      ...doc.querySelectorAll('form input, form select, form button')
    ]
    expect(controls.length).toBeGreaterThan(8)
    for (const control of controls) {
      expect(control.hasAttribute('disabled')).toBe(true)
      expect(control.hasAttribute('name')).toBe(false)
    }
  })

  it('estimates monthly savings on Home and clears them if inputs change', async () => {
    const user = userEvent.setup()
    render(<KlaviyoSavings owner view={live} />)
    await user.click(screen.getByText('Estimate monthly savings'))
    await user.click(
      screen.getByRole('button', { name: 'Fill active profiles from Klaviyo' })
    )
    expect(screen.getByLabelText('Current active profiles')).toHaveValue('8000')
    for (const [label, value] of [
      ['Active profiles to suppress', '3000'],
      ['Expected monthly email sends', '48000'],
      ['Current email plan / month', '175.75'],
      ['Lower email plan / month', '100.50'],
      ['Lower plan profile limit', '5000'],
      ['Lower plan email send limit', '50000']
    ] as const)
      await user.type(screen.getByLabelText(label), value)
    await user.click(screen.getByRole('button', { name: 'Calculate savings' }))
    expect(screen.getAllByText('$75.25/mo potential savings')).toHaveLength(2)
    expect(
      screen.getByText('5,000 active profiles after cleanup.')
    ).toBeVisible()

    await user.clear(screen.getByLabelText('Lower plan email send limit'))
    expect(screen.queryByText('$75.25/mo potential savings')).toBeNull()
    await user.type(
      screen.getByLabelText('Lower plan email send limit'),
      '45000'
    )
    await user.click(screen.getByRole('button', { name: 'Calculate savings' }))
    expect(
      screen.getByText('3,000 monthly sends over the lower plan limit.')
    ).toBeVisible()
  })

  it('omits the opportunity count for sample or stale data', () => {
    const { rerender } = render(
      <KlaviyoSavings owner view={{ ...live, sample: true }} />
    )
    expect(
      screen.getByRole('link', { name: 'Preview list cleanup' })
    ).toBeVisible()
    expect(screen.queryByText(/profiles to review/)).toBeNull()

    rerender(<KlaviyoSavings owner view={{ ...live, stale: 'Read failed' }} />)
    expect(
      screen.getByRole('link', { name: 'Review list cleanup' })
    ).toBeVisible()
    expect(screen.queryByText(/profiles to review/)).toBeNull()
  })

  it('omits counts for campaign exclusions and connects owners without Klaviyo', () => {
    const { rerender } = render(
      <KlaviyoSavings
        owner
        view={{
          ...live,
          insights: {
            ...insights,
            suppressIdeas: insights.suppressIdeas.filter(
              (idea) => idea.key === 'just_bought'
            )
          }
        }}
      />
    )
    expect(screen.queryByText(/profiles to review/)).toBeNull()
    rerender(<KlaviyoSavings owner view={{ state: 'not_connected' }} />)
    expect(
      screen.getByRole('link', { name: 'Connect Klaviyo' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    rerender(<KlaviyoSavings owner={false} view={{ state: 'not_connected' }} />)
    expect(
      screen.queryByRole('region', { name: 'Lower your Klaviyo bill' })
    ).toBeNull()
  })
})
