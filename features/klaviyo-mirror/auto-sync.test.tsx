import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'

const nav = vi.hoisted(() => ({ refresh: vi.fn() }))
const sync = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => nav }))
vi.mock('@/features/klaviyo-mirror/actions', () => ({
  syncKlaviyoCampaigns: sync
}))
import {
  resetConnectionStatus,
  syncKlaviyo
} from '@/features/connections/status-store'
import { KlaviyoAutoSync } from './auto-sync'

beforeEach(() => {
  resetConnectionStatus()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false }))
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  nav.refresh.mockReset()
  sync.mockReset()
})

describe('Campaigns keeps itself in step with Klaviyo', () => {
  it('pulls when Campaigns opens, and refreshes when something changed', async () => {
    const pulledAt = new Date().toISOString()
    sync.mockResolvedValue({ state: 'pulled', changed: 2, pulledAt })
    const { container } = render(<KlaviyoAutoSync pulledAt={null} />)
    await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1))
    expect(sync).toHaveBeenCalledWith({ force: false })
    expect(container).toBeEmptyDOMElement()
  })

  it('refreshes when a sync from the top bar brought something new', async () => {
    const at = new Date().toISOString()
    sync.mockResolvedValueOnce({ state: 'fresh', changed: 0, pulledAt: at })
    render(<KlaviyoAutoSync pulledAt={at} />)
    await waitFor(() => expect(sync).toHaveBeenCalledTimes(1))
    // The first pull must end, or the next call joins it.
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    await new Promise((done) => setTimeout(done))
    expect(nav.refresh).not.toHaveBeenCalled()
    sync.mockResolvedValueOnce({ state: 'pulled', changed: 1, pulledAt: at })
    await syncKlaviyo(true)
    expect(sync).toHaveBeenLastCalledWith({ force: true })
    expect(nav.refresh).toHaveBeenCalledTimes(1)
  })

  it('syncs again when the owner comes back to an open tab, and shows what the hourly run pulled', async () => {
    const opened = Date.now()
    const at = (ms: number) => new Date(opened + ms).toISOString()
    sync
      .mockResolvedValueOnce({ state: 'fresh', changed: 0, pulledAt: at(0) })
      // The hourly run already saved the change: nothing new in this pull.
      .mockResolvedValue({
        state: 'pulled',
        changed: 0,
        pulledAt: at(3_600_000)
      })
    render(<KlaviyoAutoSync pulledAt={at(0)} />)
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    await new Promise((done) => setTimeout(done))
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
})
