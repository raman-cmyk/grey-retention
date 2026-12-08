// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { captureDocument } from './capture'
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
describe('isolated automatic full-design capture', () => {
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
  it('does not hide a failed visual resource behind an incomplete design', async () => {
    await expect(
      captureDocument('<img src="https://cdn.example/missing.png">', {
        fetch: async () => ({ ok: false, failure: 'broken' })
      })
    ).rejects.toThrow('could not load')
  })
})
