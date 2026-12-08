import {
  cleanup,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/features/competitors/inspiration/follow-form', () => ({
  FollowForm: () => <div>Follow website form</div>
}))
import { installDialogPolyfill } from '@/tests/helpers/dialog-polyfill'
import { HomeScreen } from './screen'
import { useHomePrompt } from './prompt-context'
import { campaignPerformance, type HomeDashboardView } from './dashboard-model'
beforeEach(installDialogPolyfill)
afterEach(cleanup)
const brand = {
  id: 'brand-1',
  name: 'Test brand',
  domain: 'test.example',
  emails: [
    {
      id: 'ref-1',
      subject: 'First look',
      at: '2026-12-01T10:00:00Z',
      angle: 'launch' as const
    },
    {
      id: 'ref-2',
      subject: 'Back in stock',
      at: '2026-11-30T10:00:00Z',
      angle: 'restock' as const
    }
  ]
}
const view = (over: Partial<HomeDashboardView> = {}): HomeDashboardView => ({
  owner: true,
  timezone: 'Asia/Kathmandu',
  brands: [brand],
  performance: campaignPerformance([], new Date()),
  currency: 'USD',
  capped: false,
  ...over
})
function ComposerProbe() {
  const state = useHomePrompt()
  return (
    <textarea
      aria-label="Prepared brief"
      readOnly
      value={state?.request?.text ?? ''}
    />
  )
}
describe('simple Home', () => {
  it('offers an inline retry when results fail without rendering false empty metrics', async () => {
    render(<HomeScreen view={view({ performance: null })} />)
    expect(screen.queryByText('Attributed revenue')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalled()
  })
  it('distinguishes an unavailable source from a source still collecting emails', async () => {
    render(
      <HomeScreen
        view={view({ brands: [{ ...brand, emails: [], unavailable: true }] })}
      />
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Put GROS to work' })
    )
    await userEvent.click(screen.getByRole('button', { name: /Test brand/ }))
    expect(
      screen.getByText(/This brand’s emails couldn’t be loaded/)
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Prepare setup' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalled()
  })

  it('shows the automation setup and honest results, without the rejected calendar and cards', () => {
    render(<HomeScreen view={view()} />)
    expect(
      screen.getByRole('region', { name: 'Campaign automation' })
    ).toHaveTextContent('Let GROS run')
    expect(
      screen.getByRole('region', { name: 'Campaign results' })
    ).toHaveTextContent('Your next send starts the story')
    expect(screen.queryByText('Your next 15 days')).not.toBeInTheDocument()
    expect(screen.queryByText('Campaign calendar')).not.toBeInTheDocument()
    expect(screen.queryByText('Biggest discount')).not.toBeInTheDocument()
    expect(screen.queryByText('Attributed revenue')).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Create a campaign' })
    ).toHaveAttribute('href', '/plan')
    expect(
      screen.queryByText('A little direction. A lot less work.')
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        'Start with a draft plan. Review before anything sends.'
      )
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All results' })).toHaveAttribute(
      'href',
      '/results'
    )
  })
  it('chooses a brand, leaves campaign choices to GROS and prepares the requested send mode', async () => {
    const user = userEvent.setup()
    render(<HomeScreen view={view()} chat={<ComposerProbe />} />)
    await user.click(screen.getByRole('button', { name: 'Put GROS to work' }))
    await user.click(screen.getByRole('button', { name: /Test brand/ }))
    expect(screen.getByRole('radio', { name: /Review first/ })).toBeChecked()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByText('First look')).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Auto-send/ }))
    await user.click(screen.getByRole('button', { name: 'Prepare setup' }))
    await waitFor(() =>
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Prepared brief'
          }) as HTMLTextAreaElement
        ).value
      ).toContain('Auto-send')
    )
    const brief = (
      screen.getByRole('textbox', {
        name: 'Prepared brief'
      }) as HTMLTextAreaElement
    ).value
    expect(brief).toContain('Auto-send')
    expect(brief).toContain('First look')
    expect(brief).toContain('Back in stock')
    expect(brief).toContain(
      'Handle the campaign choices and email formats automatically'
    )
    expect(brief).toContain('not activation')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sending has not been activated'
    )
  })
  it('defaults to review and preserves the chosen mode when reopening or changing brand', async () => {
    const user = userEvent.setup()
    render(<HomeScreen view={view()} chat={<ComposerProbe />} />)
    await user.click(screen.getByRole('button', { name: 'Put GROS to work' }))
    await user.click(screen.getByRole('button', { name: /Test brand/ }))
    await user.click(screen.getByRole('button', { name: 'Prepare setup' }))
    await waitFor(() =>
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Prepared brief'
          }) as HTMLTextAreaElement
        ).value
      ).toContain('Review first')
    )
    await user.click(screen.getByRole('button', { name: 'Put GROS to work' }))
    expect(screen.getByRole('radio', { name: /Review first/ })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Change brand' }))
    expect(
      screen.getByRole('textbox', { name: 'Find a followed brand' })
    ).toBeInTheDocument()
  })
  it('handles search misses, collection pending and removed source references', async () => {
    const user = userEvent.setup()
    const ui = render(<HomeScreen view={view()} />)
    await user.click(screen.getByRole('button', { name: 'Put GROS to work' }))
    await user.type(
      screen.getByRole('textbox', { name: 'Find a followed brand' }),
      'missing'
    )
    expect(screen.getByText('No matching followed brands.')).toBeInTheDocument()
    await user.clear(
      screen.getByRole('textbox', { name: 'Find a followed brand' })
    )
    await user.click(screen.getByRole('button', { name: /Test brand/ }))
    ui.rerender(
      <HomeScreen view={view({ brands: [{ ...brand, emails: [] }] })} />
    )
    expect(screen.getByRole('button', { name: 'Prepare setup' })).toBeDisabled()
    expect(
      screen.getByText(/waiting for this brand’s emails/)
    ).toBeInTheDocument()
  })
  it('distinguishes empty sources from failed reads and hides setup for staff', async () => {
    const user = userEvent.setup()
    const ui = render(
      <HomeScreen view={view({ brands: [], performance: null })} />
    )
    await user.click(screen.getByRole('button', { name: 'Put GROS to work' }))
    expect(screen.getByText('Follow website form')).toBeVisible()
    expect(
      screen.getByRole('region', { name: 'Campaign results' })
    ).toHaveTextContent('couldn’t be loaded')
    ui.rerender(<HomeScreen view={view({ brands: null })} />)
    expect(
      screen.getByText(/followed brands couldn’t be loaded/)
    ).toBeInTheDocument()
    cleanup()
    render(<HomeScreen view={view({ owner: false })} />)
    expect(
      screen.queryByRole('button', { name: 'Put GROS to work' })
    ).not.toBeInTheDocument()
  })
  it('shows partial genuine results without claiming whole-account revenue', () => {
    const p = {
      campaigns: 3,
      measured: 2,
      revenue: 1200,
      revenueCampaigns: 1,
      recipients: 2400,
      clicks: 65,
      orders: null,
      orderCampaigns: 0,
      complete: false,
      recent: [
        {
          id: 'e1',
          subject: 'Winter edit',
          sentAt: '2026-12-01T10:00:00Z',
          revenue: 1200,
          clicks: 65
        }
      ]
    }
    render(<HomeScreen view={view({ performance: p, capped: true })} />)
    const results = within(
      screen.getByRole('region', { name: 'Campaign results' })
    )
    expect(
      results.getByText('Attributed revenue').parentElement
    ).toHaveTextContent('$1,200')
    expect(results.getByText('Orders').parentElement).toHaveTextContent('—')
    expect(results.getByText('1 of 3 campaigns reported')).toBeInTheDocument()
    expect(
      results.getByText(/Some campaign results are still incomplete/)
    ).toBeInTheDocument()
    expect(results.getByText(/latest 200 sent campaigns/)).toBeInTheDocument()
    expect(results.getByRole('link', { name: /Winter edit/ })).toHaveAttribute(
      'href',
      '/plan/email/e1'
    )
  })
})
