import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sync = vi.hoisted(() => vi.fn())
vi.mock('@/features/klaviyo-mirror/actions', () => ({
  syncKlaviyoCampaigns: sync
}))
import { resetConnectionStatus } from '@/features/connections/status-store'
import type { ConnectionStatus } from '@/features/connections/status-words'
import { ConnectionMarks } from './connection-marks'

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString()
const working: ConnectionStatus = {
  klaviyo: { state: 'active', at: ago(2), canSync: true },
  claude: { state: 'active', at: ago(22 * 60) }
}
const answers = (data: unknown, ok = true) => {
  const fetch = vi.fn(async () => ({ ok, json: async () => ({ ok, data }) }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
const dot = (el: HTMLElement) =>
  el.querySelector('[data-state]')?.getAttribute('data-state')

beforeEach(resetConnectionStatus)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sync.mockReset()
})

describe('ConnectionMarks (NAV-STATUS-001)', () => {
  it('shows both as active, and says when each last checked', async () => {
    answers(working)
    render(<ConnectionMarks />)
    const klaviyo = await screen.findByRole('button', {
      name: 'Klaviyo is active. Synced 2 min ago. Sync now'
    })
    const claude = screen.getByRole('link', {
      name: 'Claude is active. Checked 22 h ago'
    })
    expect(dot(klaviyo)).toBe('active')
    expect(dot(claude)).toBe('active')
    expect(claude).toHaveAttribute('href', '/settings/claude')
  })

  it('syncs Klaviyo on a click, once, and shows a failed sync', async () => {
    answers(working)
    let finish: (answer: unknown) => void = () => {}
    sync.mockReturnValue(new Promise((done) => (finish = done)))
    render(<ConnectionMarks />)
    fireEvent.click(await screen.findByRole('button', { name: /Sync now/ }))
    const busy = await screen.findByRole('button', { name: 'Syncing Klaviyo' })
    fireEvent.click(busy)
    await waitFor(() => expect(sync).toHaveBeenCalledTimes(1))
    expect(sync).toHaveBeenCalledWith({ force: true })
    finish({ state: 'failed', changed: 0, pulledAt: null })
    const failed = await screen.findByRole('button', {
      name: /^The last Klaviyo sync failed/
    })
    expect(dot(failed)).toBe('sync_failed')
  })

  it('opens where it is fixed when one is not active', async () => {
    answers({
      klaviyo: { state: 'refused', at: null, canSync: true },
      claude: { state: 'not_connected', at: null }
    })
    render(<ConnectionMarks />)
    expect(
      await screen.findByRole('link', {
        name: 'Klaviyo is not active. Check your key'
      })
    ).toHaveAttribute('href', '/settings?section=connections')
    expect(
      screen.getByRole('link', { name: 'Claude is not connected' })
    ).toHaveAttribute('href', '/settings/claude')
  })

  it('leaves Claude out for a member who is not an owner', async () => {
    answers({ ...working, claude: null })
    render(<ConnectionMarks />)
    await screen.findByRole('button', { name: /Klaviyo is active/ })
    expect(screen.queryByRole('link', { name: /Claude/ })).toBeNull()
  })

  it('never shows an old "active" when the status does not come', async () => {
    answers(working)
    render(<ConnectionMarks />)
    await screen.findByRole('button', { name: /Klaviyo is active/ })
    answers(null, false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(
      dot(
        await screen.findByRole('link', { name: 'Klaviyo status unavailable' })
      )
    ).toBe('unknown')
  })

  it('keeps the last answer and asks nothing while a page loads', async () => {
    const fetch = answers(working)
    const { unmount } = render(<ConnectionMarks />)
    await screen.findByRole('button', { name: /Klaviyo is active/ })
    unmount()
    render(<ConnectionMarks wait />)
    expect(
      screen.getByRole('button', { name: /Klaviyo is active/ })
    ).toBeVisible()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
