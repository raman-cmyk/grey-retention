// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { createOriginalPreviewCache } from './original-preview-cache'

const preview = { html: '<p>Hello</p>', format: 'text' as const }

describe('sanitized original preview cache', () => {
  it('reuses successful originals and expires them without extending the TTL on a hit', async () => {
    let time = 0
    const cache = createOriginalPreviewCache({ ttlMs: 10, now: () => time })
    const load = vi.fn(async () => preview)
    await cache.read('a', load)
    time = 9
    expect(await cache.read('a', load)).toEqual(preview)
    expect(load).toHaveBeenCalledTimes(1)
    time = 10
    await cache.read('a', load)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('coalesces concurrent reads without caching failures or missing originals', async () => {
    const cache = createOriginalPreviewCache()
    let finish!: (value: typeof preview) => void
    const load = vi.fn(
      () =>
        new Promise<typeof preview>((resolve) => {
          finish = resolve
        })
    )
    const first = cache.read('a', load)
    const second = cache.read('a', load)
    finish(preview)
    expect(await first).toEqual(preview)
    expect(await second).toEqual(preview)
    expect(load).toHaveBeenCalledOnce()
    await expect(
      cache.read('missing', async () => {
        throw Error('unavailable')
      })
    ).rejects.toThrow('unavailable')
    expect(await cache.read('missing', async () => null)).toBeNull()
    expect(await cache.read('missing', async () => preview)).toEqual(preview)
  })

  it('evicts the least recently used entry and isolates storage-path keys', async () => {
    const cache = createOriginalPreviewCache({ maxEntries: 2 })
    const load = vi.fn(async () => preview)
    await cache.read('project:a:old-path', load)
    await cache.read('project:b:path', load)
    await cache.read('project:a:old-path', load)
    await cache.read('project:a:new-path', load)
    expect(load).toHaveBeenCalledTimes(3)
    await cache.read('project:a:old-path', load)
    expect(load).toHaveBeenCalledTimes(3)
    await cache.read('project:b:path', load)
    expect(load).toHaveBeenCalledTimes(4)
  })

  it('bounds retained bytes and returns oversized originals without retaining them', async () => {
    const cache = createOriginalPreviewCache({ maxBytes: 30 })
    const load = vi.fn(async () => preview)
    await cache.read('a', load)
    await cache.read('b', load)
    await cache.read('a', load)
    expect(load).toHaveBeenCalledTimes(3)
    const large = vi.fn(async () => ({ ...preview, html: 'x'.repeat(100) }))
    expect((await cache.read('large', large))?.html).toHaveLength(100)
    await cache.read('large', large)
    expect(large).toHaveBeenCalledTimes(2)
  })
})
