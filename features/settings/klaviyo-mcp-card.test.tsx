import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/klaviyo/connections/mcp-actions', () => ({
  disconnectKlaviyoMcp: vi.fn()
}))
import { KlaviyoMcpCard } from './klaviyo-mcp-card'
import type { SettingsView } from './page-model'
const base = {
  owner: true,
  demo: false,
  timezone: null,
  klaviyo: {
    status: 'connected',
    mode: 'live',
    keyStatus: 'active',
    accountLabel: 'Cedar Goods'
  },
  mcp: {
    configured: false,
    matched: false,
    authorizedAt: null,
    expiresAt: null
  }
} as SettingsView
afterEach(cleanup)
describe('MCP Connections card', () => {
  it('starts real OAuth with a native link returning to Connections', () => {
    render(<KlaviyoMcpCard view={base} />)
    expect(
      screen.getByRole('link', { name: 'Connect Klaviyo MCP' })
    ).toHaveAttribute('href', '/api/v1/klaviyo-mcp/connect?from=connections')
    expect(screen.queryByRole('button', { name: 'Disconnect MCP' })).toBeNull()
  })
  it('requires live API access and hides management from staff', () => {
    const { rerender } = render(
      <KlaviyoMcpCard
        view={{ ...base, klaviyo: { ...base.klaviyo!, mode: 'sample' } }}
      />
    )
    expect(
      screen.getByRole('button', { name: 'Connect Klaviyo MCP' })
    ).toBeDisabled()
    expect(
      screen.queryByRole('link', { name: 'Connect Klaviyo MCP' })
    ).toBeNull()
    rerender(<KlaviyoMcpCard view={{ ...base, owner: false }} />)
    expect(
      screen.getByText('Only the workspace owner can manage Klaviyo MCP.')
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Connect Klaviyo MCP' })
    ).toBeNull()
  })
  it('shows saved authorization separately from current API readiness and allows removing stale access', () => {
    render(
      <KlaviyoMcpCard
        view={{
          ...base,
          mcp: {
            configured: true,
            matched: false,
            authorizedAt: null,
            expiresAt: null
          }
        }}
        notice="mcp-account-mismatch"
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('same Klaviyo account')
    expect(
      screen.getByRole('link', { name: 'Reconnect Klaviyo MCP' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Disconnect MCP' })
    ).toBeInTheDocument()
  })
  it('shows authorized account and explains read-only use without showing credentials', () => {
    render(
      <KlaviyoMcpCard
        view={{
          ...base,
          mcp: {
            configured: true,
            matched: true,
            authorizedAt: '2026-12-05T10:00:00Z',
            expiresAt: null
          }
        }}
      />
    )
    expect(screen.getByText('Authorized for Cedar Goods')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Reconnect Klaviyo MCP' })
    ).toBeInTheDocument()
    expect(
      screen.getByText(/broad read and write permissions/)
    ).toBeInTheDocument()
  })
  it('keeps unknown status distinct from not authorized', () => {
    render(<KlaviyoMcpCard view={{ ...base, mcp: null }} />)
    expect(screen.getByRole('status')).toHaveTextContent('could not be read')
    expect(
      screen.getByRole('button', { name: 'Connect Klaviyo MCP' })
    ).toBeDisabled()
  })
})
