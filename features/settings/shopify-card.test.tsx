import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/shopify/actions', () => ({
  connectShopifyKey: vi.fn(),
  checkShopifyNow: vi.fn(),
  disconnectShopifyStore: vi.fn()
}))
import type { SettingsView } from './page-model'
import { ShopifyCard } from './shopify-card'

const connected = {
  connected: true as const,
  kind: 'key' as const,
  live: true,
  status: 'connected' as const,
  shopName: 'Cedar Lane',
  shopDomain: 'cedar-lane.myshopify.com',
  keyHint: 'bbbb',
  canWrite: false,
  connectedAt: '2026-12-27T10:00:00Z',
  checkedAt: '2026-12-27T11:00:00Z'
}
type Shopify = NonNullable<SettingsView['shopify']>
const card = (
  shopify: Partial<Shopify>,
  over: Partial<SettingsView> = {},
  notice?: string
) =>
  render(
    <ShopifyCard
      view={
        {
          owner: true,
          demo: false,
          timezone: null,
          shopify: { mode: 'live', signIn: false, status: null, ...shopify },
          ...over
        } as SettingsView
      }
      notice={notice}
    />
  )
afterEach(cleanup)

describe('the Shopify card', () => {
  it('lets the owner connect with the store’s own key, and says where to find it', () => {
    card({ status: { connected: false } })
    expect(screen.getByLabelText('Store address')).toBeInTheDocument()
    expect(screen.getByLabelText('Client ID')).toBeInTheDocument()
    expect(screen.getByLabelText('Client secret')).toHaveAttribute(
      'type',
      'password'
    )
    expect(
      screen.getByRole('button', { name: 'Connect Shopify' })
    ).toBeInTheDocument()
    expect(
      screen.getByText(/changes nothing in\s+your store, except/)
    ).toBeInTheDocument()
    expect(screen.getByText(/Add write_discounts too/)).toBeTruthy()
    // Signing in waits for Shopify's early access.
    expect(screen.queryByRole('link', { name: /Sign in/ })).toBeNull()
  })
  it('offers signing in first once it is on', () => {
    card({ signIn: true, status: { connected: false } })
    expect(
      screen.getByRole('link', { name: 'Sign in with Shopify' })
    ).toHaveAttribute('href', '/api/v1/shopify/connect')
    expect(screen.getByText('Use your store’s own key')).toBeInTheDocument()
  })
  it('shows the store it reads, when it was checked, and lets it go', () => {
    card({ status: connected }, {}, 'shopify-connected')
    expect(screen.getByText('Cedar Lane')).toBeInTheDocument()
    expect(screen.getByText(/Client ID ends in bbbb/)).toHaveTextContent(
      /Checked/
    )
    expect(screen.getByRole('status')).toHaveTextContent('is connected')
    expect(screen.getByRole('button', { name: 'Check now' })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Disconnect: Shopify' })
    ).toBeTruthy()
    expect(screen.queryByText(/can also change your store/)).toBeNull()
  })
  it('warns about a key that could change the store', () => {
    card({ status: { ...connected, canWrite: true } })
    expect(screen.getByText(/can also change your store/)).toBeTruthy()
    cleanup()
    card({
      status: { ...connected, kind: 'sign_in', keyHint: null, canWrite: true }
    })
    expect(screen.getByText(/could also change your store/)).toBeTruthy()
  })
  it('warns after a sign-in to what may be another brand’s store', () => {
    card({ status: connected }, {}, 'shopify-other-store')
    expect(screen.getByRole('alert')).toHaveTextContent('disconnect it now')
  })
  it('says when Shopify stopped accepting it, and what is only a sample', () => {
    card({ status: { ...connected, status: 'expired' } })
    expect(screen.getByText(/stopped accepting/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Connect Shopify' })).toBeTruthy()
    cleanup()
    card({ mode: 'sample', status: { ...connected, live: false } })
    expect(screen.getByText(/Nothing is read from Shopify/)).toBeTruthy()
  })
  it('gives staff no controls, and never calls an unread status "not connected"', () => {
    card({ status: connected }, { owner: false })
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByText(/Only the workspace owner/)).toBeInTheDocument()
    cleanup()
    card({ status: null })
    expect(screen.getByRole('status')).toHaveTextContent('could not be read')
    expect(screen.queryByText('Not connected.')).toBeNull()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})
