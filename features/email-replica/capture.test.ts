// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const negotiation = vi.hoisted(() => ({ accepts: [] as string[] }))
vi.mock('@/features/competitors/inbox/image-fetch', () => {
  const createImageFetcher = (options: { accept?: string } = {}) => ({
    fetch: async () => {
      const accept = options.accept ?? 'image/avif,image/webp,image/*'
      negotiation.accepts.push(accept)
      // A CDN can negotiate AVIF for an original .png URL.
      const bytes = /image\/(?:avif|\*)/.test(accept)
        ? new TextEncoder().encode('\0\0\0\x1cftypavif')
        : new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      return { ok: true as const, bytes }
    }
  })
  return { createImageFetcher, liveImageFetcher: createImageFetcher() }
})
import { captureDocument } from './capture'
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
describe('isolated automatic full-design capture', () => {
  it('negotiates a supported format for a CDN image regardless of its URL extension', async () => {
    const result = await captureDocument(
      '<img src="https://cdn.example/product.png">'
    )
    expect(result).toContain('src="data:image/png;base64,')
    expect(negotiation.accepts).toHaveLength(1)
    expect(negotiation.accepts[0]).toContain('image/webp')
    expect(negotiation.accepts[0]).not.toMatch(/image\/(?:avif|\*)/)
  })
  it('still refuses unknown image bytes instead of rendering a missing picture', async () => {
    await expect(
      captureDocument('<img src="https://cdn.example/product.png">', {
        fetch: async () => ({
          ok: true,
          bytes: new TextEncoder().encode('<svg></svg>')
        })
      })
    ).rejects.toThrow('could not be rendered')
  })
  it('embeds every picture in a long sliced reference before the browser starts', async () => {
    const fetch = vi.fn<
      import('@/lib/providers/image-fetch').ImageFetcher['fetch']
    >(async () => ({ ok: true as const, bytes: png }))
    const html = Array.from(
      { length: 74 },
      (_, i) => `<img src="https://cdn.example/${i}.png">`
    ).join('')
    const result = await captureDocument(html, { fetch })
    expect(fetch).toHaveBeenCalledTimes(74)
    expect((result.match(/src="data:image\/png;base64/g) ?? []).length).toBe(74)
    expect(result).not.toContain('src="https:')
  })
  it('allows high-density source artwork while keeping the ordinary fetch limit', async () => {
    const fetch = vi.fn<
      import('@/lib/providers/image-fetch').ImageFetcher['fetch']
    >(async () => ({ ok: true as const, bytes: png }))
    const html = '<img src="https://cdn.example/art.png">'
    await captureDocument(html, { fetch })
    await captureDocument(html, { fetch }, { highDensity: true })
    expect(fetch.mock.calls.map(([, request]) => request.maxBytes)).toEqual([
      3_000_000, 12_000_000
    ])
  })
  it('removes active code and external CSS without executing or fetching them', async () => {
    const fetch = vi.fn<
      import('@/lib/providers/image-fetch').ImageFetcher['fetch']
    >(async () => ({ ok: true as const, bytes: png }))
    const safe = await captureDocument(
      '<script>fetch("https://evil.example")</script><iframe src="https://evil.example"></iframe><style>@import "https://evil.example/track.css";</style><img onerror="alert(1)" src="https://cdn.example/a.png">',
      { fetch }
    )
    expect(safe).not.toMatch(/<script|<iframe|onerror|@import/)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]![0]).toBe('https://cdn.example/a.png')
  })
  it('renders a diagnostic capture with the reachable image when another file fails', async () => {
    const onMissingResource = vi.fn()
    const result = await captureDocument(
      '<img src="https://cdn.example/missing.png"><img src="https://gros.example/api/client-design/assets/fixture">',
      {
        fetch: async (url) =>
          url.includes('missing')
            ? { ok: false, failure: 'broken' }
            : { ok: true, bytes: png }
      },
      { onMissingResource }
    )
    expect(onMissingResource).toHaveBeenCalledWith(
      'https://cdn.example/missing.png'
    )
    expect(result).toContain('src="data:image/gif;base64,')
    expect(result).toContain('src="data:image/png;base64,')
  })
  it('does not hide a failed visual resource behind an incomplete design', async () => {
    await expect(
      captureDocument('<img src="https://cdn.example/missing.png">', {
        fetch: async () => ({ ok: false, failure: 'broken' })
      })
    ).rejects.toThrow('could not load')
  })
})
