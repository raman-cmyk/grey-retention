// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  live: vi.fn(),
  fetch: vi.fn(),
  options: vi.fn()
}))
vi.mock('./lists', () => ({ liveKlaviyoClient: mocks.live }))
vi.mock('@/features/inbox/image-fetch', () => ({
  createImageFetcher: (options: unknown) => {
    mocks.options(options)
    return { fetch: mocks.fetch }
  }
}))
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  checkPopupConflicts,
  liveForms,
  conflictTimeoutMs
} from './conflicts-server'

const get = vi.fn()
const next = vi.fn()
const client = { get, next } as unknown as KlaviyoClient
const db = {} as Parameters<typeof checkPopupConflicts>[0]
const form = (id: string, status = 'live') => ({
  type: 'form',
  id,
  attributes: { name: id, status }
})
beforeEach(() => {
  vi.clearAllMocks()
  mocks.live.mockResolvedValue({ client })
  get.mockResolvedValue({ data: [] })
  mocks.fetch.mockResolvedValue({
    ok: true,
    bytes: new TextEncoder().encode('<html></html>')
  })
})
afterEach(() => vi.useRealTimers())

describe('other popup scan', () => {
  it('paginates live forms and excludes only this popup’s own form', async () => {
    get.mockResolvedValue({
      data: [form('Own'), form('Draft', 'draft'), form('Other')],
      links: { next: 'https://a.klaviyo.com/api/forms?page[cursor]=next' }
    })
    next.mockResolvedValue({ data: [form('Last')], links: { next: null } })
    expect(await liveForms(client, 'Own')).toEqual({
      forms: [
        { id: 'Other', name: 'Other' },
        { id: 'Last', name: 'Last' }
      ],
      issue: null
    })
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining('/api/forms?'),
      'forms:read'
    )
    expect(next).toHaveBeenCalledWith(
      'https://a.klaviyo.com/api/forms?page[cursor]=next',
      'forms:read'
    )
  })
  it('labels a truncated form inventory as incomplete', async () => {
    const page = {
      data: [],
      links: { next: 'https://a.klaviyo.com/api/forms?page[cursor]=more' }
    }
    get.mockResolvedValue(page)
    next.mockResolvedValue(page)
    expect((await liveForms(client, null)).issue).toMatch(/Only part/)
    expect(next).toHaveBeenCalledTimes(2)
  })
  it('requires review for scripts even with no live Klaviyo forms', async () => {
    mocks.fetch.mockResolvedValue({
      ok: true,
      bytes: new TextEncoder().encode(
        '<script src="https://widget.privy.com/widget.js"></script>'
      )
    })
    const result = await checkPopupConflicts(
      db,
      'tenant',
      'www.store.com',
      null
    )
    expect(result.providers).toEqual(['Privy'])
    expect(result.needsReview).toBe(true)
    expect(mocks.fetch).toHaveBeenCalledWith('https://store.com/', {
      maxBytes: 1500000,
      timeoutMs: 4000
    })
    const options = mocks.options.mock.calls[0][0]
    expect(options.protocols).toEqual(['https:'])
    expect(options.allowHost('evil.com')).toBe(false)
  })
  it('never calls an unreadable inventory clear; keeps website evidence', async () => {
    get.mockRejectedValue(
      new KlaviyoError('missing_scope', { endpoint: '/api/forms' })
    )
    const result = await checkPopupConflicts(db, 'tenant', 'store.com', null)
    expect(result.issues[0]).toMatch(/Forms read access/)
    expect(result.needsReview).toBe(true)
  })
  it('treats malformed API responses and oversized/blocked pages as unknown', async () => {
    get.mockResolvedValue({ data: [{ type: 'unknown' }] })
    mocks.fetch.mockResolvedValue({ ok: false, failure: 'too_large' })
    const result = await checkPopupConflicts(db, 'tenant', 'store.com', null)
    expect(result.issues).toHaveLength(2)
    expect(result.needsReview).toBe(true)
  })
  it('binds review to the tenant, current website and exact findings, not time', async () => {
    const a = await checkPopupConflicts(
      db,
      'tenant',
      'https://www.store.com/',
      null
    )
    const same = await checkPopupConflicts(db, 'tenant', 'store.com', null)
    const other = await checkPopupConflicts(db, 'other', 'store.com', null)
    expect(a.reviewKey).toBe(same.reviewKey)
    expect(a.reviewKey).not.toBe(other.reviewKey)
    get.mockResolvedValue({ data: [form('New')] })
    expect(
      (await checkPopupConflicts(db, 'tenant', 'store.com', null)).reviewKey
    ).not.toBe(a.reviewKey)
  })
  it('finishes within a hard deadline even if both dependencies hang', async () => {
    vi.useFakeTimers()
    mocks.live.mockReturnValue(new Promise(() => {}))
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    const pending = checkPopupConflicts(db, 'tenant', 'store.com', null)
    await vi.advanceTimersByTimeAsync(conflictTimeoutMs)
    const result = await pending
    expect(result.issues).toHaveLength(2)
    expect(result.needsReview).toBe(true)
  })
})
