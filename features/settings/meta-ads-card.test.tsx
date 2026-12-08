import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/meta-ads/actions', () => ({
  chooseMetaAdAccountAction: vi.fn(),
  disconnectMetaAdsAction: vi.fn()
}))
import { MetaAdsCard } from './meta-ads-card'
import type { SettingsView } from './page-model'

const connected = {
  connected: true as const,
  status: 'connected' as const,
  accountId: '111',
  accountName: 'Cedar Lane Ads',
  currency: 'USD',
  connectedAt: '2026-12-08T10:00:00Z',
  expiresAt: '2027-02-06T10:00:00Z'
}
const view = (meta: SettingsView['meta'], over: Partial<SettingsView> = {}) =>
  ({ owner: true, demo: false, timezone: null, meta, ...over }) as SettingsView
afterEach(cleanup)

describe('the Meta ads card', () => {
  it('lets the owner connect with Facebook', () => {
    render(
      <MetaAdsCard
        view={view({
          ready: true,
          status: { connected: false },
          accounts: null
        })}
      />
    )
    expect(screen.getByRole('link', { name: 'Connect Meta' })).toHaveAttribute(
      'href',
      '/api/v1/meta-ads/connect'
    )
    expect(screen.getByText('Not connected.')).toBeInTheDocument()
  })

  it('shows the account it reads, and lets the owner disconnect', () => {
    render(
      <MetaAdsCard
        view={view({ ready: true, status: connected, accounts: null })}
        notice="meta-connected"
      />
    )
    expect(screen.getByText('Reading Cedar Lane Ads')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your Meta ad account is connected.'
    )
    expect(
      screen.getByRole('button', { name: 'Disconnect Meta' })
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connect again' })).toBeTruthy()
  })

  it('asks which ad account after a sign-in with several', () => {
    render(
      <MetaAdsCard
        view={view({
          ready: true,
          status: { ...connected, accountId: null, accountName: null },
          accounts: [
            { id: '1', name: 'Brand A', currency: 'USD', active: true },
            { id: '2', name: 'Brand B', currency: 'EUR', active: true }
          ]
        })}
      />
    )
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(screen.getByRole('radio', { name: /Brand A/ })).toBeChecked()
    expect(
      screen.getByRole('button', { name: 'Read this ad account' })
    ).toBeInTheDocument()
  })

  it('says when the login expired, when Meta is not set up, and to staff', () => {
    const { rerender } = render(
      <MetaAdsCard
        view={view({
          ready: true,
          status: { ...connected, status: 'expired' },
          accounts: null
        })}
      />
    )
    expect(
      screen.getByText(/Meta stopped accepting the login/)
    ).toBeInTheDocument()
    rerender(
      <MetaAdsCard
        view={view({ ready: false, status: null, accounts: null })}
      />
    )
    expect(screen.getByText('Meta is not set up for GROS yet.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect Meta' })).toBeDisabled()
    rerender(
      <MetaAdsCard
        view={view(
          { ready: true, status: connected, accounts: null },
          { owner: false }
        )}
      />
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(
      screen.getByText('Only the workspace owner can connect Meta.')
    ).toBeTruthy()
  })
})
