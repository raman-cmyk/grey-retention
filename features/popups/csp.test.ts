import { describe, expect, it } from 'vitest'
import nextConfig from '@/next.config'

// POP-FIX-106: only the popup screens allow a store's https font files; the
// rest of the app keeps fonts to its own origin and data: URLs.
const fontSrc = (value: string) =>
  value
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('font-src'))

/** The policy a path gets: later matching rules win, as in Next.js. */
async function policyFor(path: string) {
  const rules = (await nextConfig.headers!()) ?? []
  let value: string | undefined
  for (const rule of rules) {
    const pattern = new RegExp(
      `^${rule.source
        .replace(/\/:path\*$/, '(?:/.*)?')
        .replace(/:[a-zA-Z]+/g, '[^/]+')}$`
    )
    if (!pattern.test(path)) continue
    const csp = rule.headers.find((h) => h.key === 'Content-Security-Policy')
    if (csp) value = csp.value
  }
  return value ?? ''
}

describe('content security policy for fonts', () => {
  it('allows https fonts on the popup screens', async () => {
    for (const path of [
      '/popups',
      '/popups/00000000-0000-4000-8000-000000000010',
      '/admin/popups',
      '/admin/popups/new',
      '/admin/popups/00000000-0000-4000-8000-000000000020'
    ])
      expect(fontSrc(await policyFor(path)), path).toBe(
        "font-src 'self' data: https:"
      )
  })

  it('keeps the rest of the app to its own fonts', async () => {
    for (const path of ['/', '/home', '/brand', '/admin/clients', '/plan'])
      expect(fontSrc(await policyFor(path)), path).toBe("font-src 'self' data:")
  })

  it('changes nothing else in the popup screens policy', async () => {
    const app = await policyFor('/home')
    const popups = await policyFor('/popups')
    expect(popups.replace(fontSrc(popups)!, '')).toBe(
      app.replace(fontSrc(app)!, '')
    )
  })
})
