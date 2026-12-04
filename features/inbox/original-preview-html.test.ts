// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  originalPreviewHtml,
  originalPreviewPolicy
} from './original-preview-html'

describe('direct original-email preview', () => {
  it('preserves email tables, colours, responsive CSS, GIFs and background images', () => {
    const html = originalPreviewHtml(
      '<style>@media(max-width:480px){.hero{width:100%}} .hero{background:url(https://cdn.example/bg.png);color:#ab1234}</style><table width="600" bgcolor="#123456"><tr><td><img width="600" src="https://cdn.example/hero.gif" alt="New collection"></td></tr></table>'
    )
    expect(html).toContain('@media(max-width:480px)')
    expect(html).toContain('background:url(https://cdn.example/bg.png)')
    expect(html).toContain('bgcolor="#123456"')
    expect(html).toContain('src="https://cdn.example/hero.gif"')
    expect(html).toContain('alt="New collection"')
    expect(html).toContain('referrerpolicy="no-referrer"')
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(
      html.indexOf('<style>')
    )
    expect(html).toContain(originalPreviewPolicy)
  })
  it('removes code, navigation, unsubscribe links, embedded pages and forged policies', () => {
    const html = originalPreviewHtml(
      '<meta http-equiv="refresh" content="0;url=https://bad.example"><base href="https://bad.example"><script>alert(1)</script><style>p{font-size:16px}</style><form action="https://bad.example"><p onclick="bad()">Hello</p><input value="secret"></form><iframe srcdoc="bad"></iframe><svg onload="bad()"></svg><a href="https://bad.example/unsubscribe" ping="https://bad.example/ping" target="_top">Unsubscribe</a><img src="javascript:alert(1)" onerror="bad()"><img src="//bad.example/a" srcset="https://bad.example/b 2x"><noscript><img src="https://cdn.example/a.png" onload="bad()"></noscript>'
    )
    expect(html).not.toMatch(
      /<script|<iframe|<svg|<form|<input|onclick|onerror|onload|srcdoc|srcset|\shref=|\sping=|target=|javascript:|bad\.example/
    )
    expect(html).toContain('Unsubscribe</a>')
    expect(html).toContain('https://cdn.example/a.png')
    expect(html.match(/Content-Security-Policy/g)).toHaveLength(1)
  })
  it('keeps plain email text and bounds deeply nested input', () => {
    expect(originalPreviewHtml('<p>Hello &amp; goodbye</p>')).toContain(
      '<p>Hello &amp; goodbye</p>'
    )
    expect(() =>
      originalPreviewHtml('<div>'.repeat(1000) + 'deep' + '</div>'.repeat(1000))
    ).not.toThrow()
  })
})
