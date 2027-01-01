// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import nextConfig, { marketingPages } from '@/next.config'

// SITE-001: the public marketing website lives as static files in public/.
const publicDir = join(import.meta.dirname, '..', '..', 'public')
const emailFiles = readdirSync(join(publicDir, 'email-previews'))
  .filter((name) => name.endsWith('.html'))
  .map((name) => `email-previews/${name}`)
const pages = [
  ...readdirSync(publicDir).filter((name) => name.endsWith('.html')),
  ...emailFiles
]

// Addresses the app itself answers (they must keep working from the site).
const appRoutes = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/privacy'
])

describe('marketing website', () => {
  it('serves the home page and each short address from a file that exists', async () => {
    const rewrites = await nextConfig.rewrites!()
    const beforeFiles = Array.isArray(rewrites) ? [] : rewrites.beforeFiles
    expect(beforeFiles).toContainEqual({
      source: '/',
      destination: '/index.html'
    })
    for (const [source, destination] of marketingPages) {
      expect(beforeFiles).toContainEqual({ source, destination })
      expect(existsSync(join(publicDir, destination))).toBe(true)
    }
  })

  it('sends an email link that came back to the home page on to sign in', async () => {
    const redirects = await nextConfig.redirects!()
    for (const key of ['code', 'error_code'])
      expect(redirects).toContainEqual(
        expect.objectContaining({
          source: '/',
          has: [{ type: 'query', key }],
          destination: '/auth/callback'
        })
      )
  })

  it('never shadows an app route', () => {
    for (const [source] of marketingPages)
      expect(appRoutes.has(source)).toBe(false)
  })

  it('links only to its own pages, its files or real app routes', () => {
    const known = new Set([
      ...marketingPages.map(([source]) => source),
      ...appRoutes,
      '/site.css',
      '/loader.js',
      '/fonts/urbanist.css',
      ...emailFiles.map((file) => `/${file}`)
    ])
    for (const page of pages) {
      const html = readFileSync(join(publicDir, page), 'utf8')
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!)
      for (const href of hrefs) {
        // `{{ … }}` links are filled in when an email is sent.
        if (/^(https?:|data:|#|\{\{)/.test(href)) continue
        expect(known, `${page} links to ${href}`).toContain(href.split('#')[0])
      }
    }
  })

  it('lets the account pages link to every website page they name (SITE-002)', () => {
    const chrome = readFileSync(
      join(
        import.meta.dirname,
        '..',
        '..',
        'components',
        'site',
        'site-chrome.tsx'
      ),
      'utf8'
    )
    const known = new Set([
      ...marketingPages.map(([source]) => source),
      ...appRoutes
    ])
    const hrefs = [...chrome.matchAll(/href: '([^']+)'/g)].map((m) => m[1]!)
    expect(hrefs.length).toBeGreaterThan(5)
    for (const href of hrefs) expect(known).toContain(href.split('#')[0] || '/')
  })

  it('never links the Terms draft, which is not in force (POLICY-DRAFT)', () => {
    for (const page of pages)
      expect(readFileSync(join(publicDir, page), 'utf8'), page).not.toMatch(
        /href="\/terms/
      )
  })

  it('is never caught by an app redirect, which Next checks before public files (SITE-002)', async () => {
    const redirects = await nextConfig.redirects!()
    // A redirect source as a pattern: `:name*` any rest, `:name` one segment.
    const matcher = (source: string) =>
      new RegExp(
        '^' +
          source
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/:\w+\*/g, '.*')
            .replace(/:\w+/g, '[^/]+') +
          '$'
      )
    const served = [
      ...marketingPages.map(([source]) => source),
      ...pages.map((page) => `/${page}`)
    ]
    for (const { source, has } of redirects)
      for (const path of has ? [] : served)
        expect(matcher(source).test(path), `${source} catches ${path}`).toBe(
          false
        )
  })

  it('loads nothing from other hosts, so the app security policy allows it', () => {
    for (const page of pages) {
      const html = readFileSync(join(publicDir, page), 'utf8')
      expect(html, page).not.toMatch(/<link[^>]+href="https?:/)
      expect(html, page).not.toMatch(/<script[^>]+src="https?:/)
    }
  })
})
