import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./store-control-actions', () => ({
  openStoreTool: vi.fn(),
  saveStoreLimits: vi.fn(),
  addStoreNote: vi.fn()
}))
vi.mock('./actions', () => ({ startSupport: vi.fn(), endSupport: vi.fn() }))
import {
  StoreConnectionHealth,
  StoreJobs,
  StoreLimits,
  StoreNavigation,
  StoreOverview,
  parseStoreSection
} from './store-controls-screen'
import type { StoreControls } from './store-controls-data'
import { StoreUtilities } from './store-utilities'

const storeId = '00000000-0000-4000-8000-000000000101'
const data: StoreControls = {
  storeId,
  brand: {
    name: 'Cedar Lane',
    domain: 'cedar.example',
    revision: 2,
    approvedRevision: 1
  },
  cycle: {
    id: '00000000-0000-4000-8000-0000000000c1',
    allocationMicro: 20000000,
    dailyMicro: 2000000,
    usedMicro: 4000000,
    reservedMicro: 1000000,
    endsAt: '2026-12-30T00:00:00Z',
    emailLimit: 12,
    emailsUsed: 3
  },
  jobs: [
    {
      id: '00000000-0000-4000-8000-0000000000d1',
      kind: 'brand.read_site',
      status: 'failed',
      attempt: 2,
      errorCode: 'site_unavailable',
      updatedAt: '2026-12-09T12:00:00Z'
    }
  ],
  notes: []
}
afterEach(cleanup)
describe('client control centre', () => {
  it('keeps navigation scoped to the selected store and defaults unknown sections to overview', () => {
    render(<StoreNavigation storeId={storeId} section="billing" />)
    expect(
      screen.getByRole('link', { name: 'Usage & billing' })
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute(
      'href',
      `/admin/clients/${storeId}?section=people`
    )
    expect(parseStoreSection('untrusted')).toBe('overview')
  })
  it('exposes cycle usage and editable limits only to a super admin', () => {
    const page = render(<StoreLimits controls={data} isSuper={true} />)
    expect(screen.getByText('$4.00')).toBeVisible()
    expect(screen.getByText('$1.00')).toBeVisible()
    expect(screen.getByText('Change cycle limits')).toBeVisible()
    expect(screen.getByLabelText('Free credits this cycle, USD')).toHaveValue(
      '20.00'
    )
    page.rerender(<StoreLimits controls={data} isSuper={false} />)
    expect(screen.queryByText('Change cycle limits')).not.toBeInTheDocument()
  })
  it('refreshes edited limit fields with the new server snapshot instead of submitting an old value against a new revision', () => {
    const page = render(<StoreLimits controls={data} isSuper={true} />)
    fireEvent.change(screen.getByLabelText('Free credits this cycle, USD'), {
      target: { value: '15' }
    })
    page.rerender(
      <StoreLimits
        controls={{
          ...data,
          cycle: { ...data.cycle!, allocationMicro: 30000000 }
        }}
        isSuper={true}
      />
    )
    expect(screen.getByLabelText('Free credits this cycle, USD')).toHaveValue(
      '30.00'
    )
  })
  it('uses unavailable states instead of invented diagnostics', () => {
    render(<StoreLimits controls={null} isSuper={true} />)
    expect(screen.getByRole('status')).toHaveTextContent('unavailable')
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument()
  })
  it('offers a support visit instead of dead buttons without a membership or visit', () => {
    const tools = (canOpen: boolean, active: boolean) => (
      <StoreOverview
        controls={data}
        storeId={storeId}
        canOpen={canOpen}
        active={active}
      />
    )
    const page = render(tools(false, true))
    expect(screen.queryByRole('button', { name: 'Brand info' })).toBeNull()
    expect(screen.getByText('Open as support')).toBeVisible()
    expect(screen.getByText('Needs review')).toBeVisible()
    page.rerender(tools(false, false))
    expect(screen.queryByText('Open as support')).toBeNull()
    expect(screen.getByText(/The store is paused/)).toBeVisible()
    page.rerender(tools(true, true))
    expect(screen.getByRole('button', { name: 'Brand info' })).toBeEnabled()
  })
  it('shows only scoped sanitized job facts and a failure reason', () => {
    render(<StoreJobs controls={data} />)
    const jobs = screen.getByRole('table', { name: 'Store jobs' })
    expect(within(jobs).getByText('site_unavailable')).toBeVisible()
    expect(within(jobs).getByText('failed')).toBeVisible()
    expect(
      screen.queryByText(/input|checkpoint|payload/i)
    ).not.toBeInTheDocument()
  })
  it('does not label a missing health read as a disconnected key', () => {
    render(
      <StoreConnectionHealth health={null} storeId={storeId} canOpen={false} />
    )
    expect(screen.getByRole('status')).toHaveTextContent('unavailable')
    expect(screen.queryByText('Not connected')).not.toBeInTheDocument()
  })
  it('disables diagnostics download when no authorized snapshot is available', () => {
    render(<StoreUtilities storeId={storeId} diagnostics={null} />)
    expect(screen.getByRole('button', { name: 'Diagnostics' })).toBeDisabled()
  })
})
