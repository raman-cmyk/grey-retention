import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor
} from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
import { CrawlControls } from './crawl-controls'
const crawl = {
  id: '00000000-0000-4000-8000-000000000001',
  status: 'running',
  error: null,
  updatedAt: '2026-12-10T00:00:00Z',
  total: 90,
  done: 12,
  failed: 1,
  skipped: 0,
  layouts: 34,
  newLayouts: 34
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
describe('crawl controls', () => {
  it('starts a real request and exposes truthful progress and pause', async () => {
    const call = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ crawl: null })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ crawl })))
    vi.stubGlobal('fetch', call)
    render(<CrawlControls canChange />)
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    fireEvent.click(screen.getByRole('button', { name: 'Crawl emails' }))
    expect(
      await screen.findByRole('button', { name: 'Pause' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('Crawling 13 / 90 emails · 34 layouts · 1 failed')
    ).toBeInTheDocument()
    expect(JSON.parse(call.mock.calls[1]![1].body)).toEqual({
      command: 'start'
    })
  })
  it('keeps an interrupted run resumable and shows request errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ crawl: { ...crawl, status: 'paused' } })
          )
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'Worker unavailable' }), {
            status: 503
          })
        )
    )
    render(<CrawlControls canChange />)
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Worker unavailable'
    )
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument()
  })
  it('provides read-only progress to a plain admin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ crawl })))
    )
    render(<CrawlControls canChange={false} />)
    expect(await screen.findByText(/Crawling 13/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
