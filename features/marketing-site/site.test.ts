// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import nextConfig, { marketingPages } from '@/next.config'

// SITE-001: the public marketing website lives as static files in public/.
const publicDir = join(import.meta.dirname, '..', '..', 'public')
const pages = readdirSync(publicDir).filter((name) => name.endsWith('.html'))

// Addresses the app itself answers (they must keep working from the site).
const appRoutes = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/privacy',
  '/terms'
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
      '/fonts/urbanist.css'
    ])
    for (const page of pages) {
      const html = readFileSync(join(publicDir, page), 'utf8')
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!)
      for (const href of hrefs) {
        if (/^(https?:|data:|#)/.test(href)) continue
        expect(known, `${page} links to ${href}`).toContain(href.split('#')[0])
      }
    }
  })

  it('loads nothing from other hosts, so the app security policy allows it', () => {
    for (const page of pages) {
      const html = readFileSync(join(publicDir, page), 'utf8')
      expect(html, page).not.toMatch(/<link[^>]+href="https?:/)
      expect(html, page).not.toMatch(/<script[^>]+src="https?:/)
    }
  })
})
