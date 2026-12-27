import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  render,
  screen,
  waitFor,
  fireEvent
} from '@testing-library/react'

const nav = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => nav }))
vi.mock('./actions', () => ({ syncKlaviyoCampaigns: vi.fn() }))
import { KlaviyoSyncPill, syncedLabel } from './sync-pill'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  nav.refresh.mockClear()
})

describe('the Klaviyo sync pill', () => {
  it('pulls when Campaigns opens and refreshes the calendar when something changed', async () => {
    const pulledAt = new Date().toISOString()
    const sync = vi.fn(async () => ({
      state: 'pulled' as const,
      changed: 2,
      pulledAt
    }))
    render(<KlaviyoSyncPill pulledAt={null} sync={sync} />)
    expect(screen.getByRole('button')).toHaveTextContent('Syncing Klaviyo…')
    await waitFor(() =>
      expect(screen.getByRole('button')).toHaveTextContent(
        'Klaviyo · synced just now'
      )
    )
    expect(sync).toHaveBeenCalledWith({ force: false })
    expect(nav.refresh).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(sync).toHaveBeenCalledWith({ force: true }))
  })

  it('syncs again when the owner comes back to an open tab, and shows what the hourly run pulled', async () => {
    const opened = Date.now()
    const at = (ms: number) => new Date(opened + ms).toISOString()
    const sync = vi
      .fn()
      .mockResolvedValueOnce({ state: 'fresh', changed: 0, pulledAt: at(0) })
      // The hourly run already saved the change: nothing new in this pull.
      .mockResolvedValue({
        state: 'pulled',
        changed: 0,
        pulledAt: at(3_600_000)
      })
    render(<KlaviyoSyncPill pulledAt={at(0)} sync={sync} />)
    await waitFor(() => expect(screen.getByRole('button')).toBeEnabled())
    expect(nav.refresh).not.toHaveBeenCalled()
    // Back within two minutes: nothing to ask.
    fireEvent.focus(window)
    expect(sync).toHaveBeenCalledTimes(1)
    vi.spyOn(Date, 'now').mockReturnValue(opened + 3_600_000)
    fireEvent.focus(window)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1))
    expect(sync).toHaveBeenCalledTimes(2)
    expect(sync).toHaveBeenLastCalledWith({ force: false })
  })

  it('hides itself for a workspace not connected live to Klaviyo', async () => {
    const sync = vi.fn(async () => ({
      state: 'off' as const,
      changed: 0,
      pulledAt: null
    }))
    const { container } = render(
      <KlaviyoSyncPill pulledAt={null} sync={sync} />
    )
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('says how long ago the last pull was', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(syncedLabel(null, now)).toBe('not synced yet')
    expect(syncedLabel('2026-12-20T11:58:00Z', now)).toBe('synced 2 min ago')
    expect(syncedLabel('2026-12-20T09:00:00Z', now)).toBe('synced 3 h ago')
    expect(syncedLabel('2026-12-16T09:00:00Z', now)).toBe('synced Dec 16')
  })
})
