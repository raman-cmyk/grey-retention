// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { cloneExportFontCss } from './clone-export-fonts'
it('fetches only public family/style metadata and skips existing web-safe faces', async () => {
  const fetcher = vi.fn(async (url: URL | RequestInfo) => {
    void url
    return new Response(
      '@font-face{font-family:Assistant;src:url(https://fonts.gstatic.com/a.woff2)}',
      { headers: { 'content-type': 'text/css' } }
    )
  })
  const css = await cloneExportFontCss(
    [
      { family: 'Arial', weight: 400, italic: false },
      { family: 'Assistant', weight: 600, italic: false },
      { family: 'Assistant', weight: 400, italic: true }
    ],
    fetcher
  )
  expect(css).toContain('@font-face')
  expect(fetcher).toHaveBeenCalledOnce()
  const url = new URL(String(fetcher.mock.calls[0][0]))
  expect(url.origin).toBe('https://fonts.googleapis.com')
  expect(url.searchParams.get('family')).toBe('Assistant:ital,wght@0,600;1,400')
})
it.each([
  '@import url(https://example.com);',
  '@font-face{src:url(https://example.com/font)}',
  '@font-face{src:url(javascript:bad)}',
  '<style>evil</style>'
])('rejects unsafe font CSS %s', async (css) => {
  await expect(
    cloneExportFontCss(
      [{ family: 'Assistant', weight: 400, italic: false }],
      async () => new Response(css, { headers: { 'content-type': 'text/css' } })
    )
  ).rejects.toThrow()
})
