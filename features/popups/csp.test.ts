import { describe, expect, it } from 'vitest'
import nextConfig from '@/next.config'

// POP-FIX-102/106: brand popup previews (srcdoc frames) and the teaser
// preview load the store's own font files. Next <Link> navigation keeps the
// first page's policy, so a popup-only rule would miss an owner who arrives
// from the sidebar: https fonts are allowed app-wide (fonts cannot run code).
const fontSrc = (value: string) =>
  value
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('font-src'))

describe('content security policy for fonts', () => {
  it('allows https font files on every page, with one app-wide policy', async () => {
    const rules = (await nextConfig.headers!()) ?? []
    const app = rules.find((rule) => rule.source === '/(.*)')!
    const csp = app.headers.find((h) => h.key === 'Content-Security-Policy')!
    expect(fontSrc(csp.value)).toBe("font-src 'self' data: https:")
    // No other rule changes the font policy for some pages only.
    const others = rules.filter(
      (rule) =>
        rule !== app &&
        rule.headers.some(
          (h) =>
            h.key === 'Content-Security-Policy' && h.value.includes('font-src')
        )
    )
    expect(others).toEqual([])
  })
})
