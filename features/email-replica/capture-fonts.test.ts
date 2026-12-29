// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const fetch = vi.hoisted(() => vi.fn())
vi.mock(import('@/features/inbox/image-fetch'), async (actual) => ({
  ...(await actual()),
  createImageFetcher: () => ({ fetch }) as never
}))
import { captureDocument } from './capture'

const html =
  '<style>@font-face{font-family:A;src:url(https://a.example/a.woff2)}</style><p>Hi</p>'

describe('a font that does not load', () => {
  it('is skipped when GROS added it, and stops the capture otherwise', async () => {
    for (const answer of [
      { ok: false, failure: 'broken' },
      { ok: true, bytes: new Uint8Array([1, 2, 3, 4]) }
    ]) {
      fetch.mockResolvedValue(answer)
      const missing = vi.fn()
      const safe = await captureDocument(html, { fetch } as never, {
        skipMissingFonts: true,
        onMissingResource: missing
      })
      expect(safe).not.toContain('a.example')
      expect(missing).not.toHaveBeenCalled()
      await expect(captureDocument(html, { fetch } as never)).rejects.toThrow(
        /font/i
      )
    }
  })
})
