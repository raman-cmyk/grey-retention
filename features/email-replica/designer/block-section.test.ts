import { describe, expect, it } from 'vitest'
import { sampleBlocks, sampleBrand } from '@/features/email/blocks/samples'
import { fragmentIssues } from '../compile'
import {
  adaptBlockHtml,
  blockSection,
  designerBlockTypes,
  nearestAllowedColour
} from './block-section'

/** Sample content with its inline pictures swapped for https ones. */
function httpsContent(content: unknown) {
  let n = 0
  return JSON.parse(
    JSON.stringify(content).replace(
      /data:image\/png;base64,[A-Za-z0-9+/=]+/g,
      () => `https://img.example/${n++}.png`
    )
  ) as unknown
}

const storeFor = (html: string) => {
  const images = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]!)
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) =>
    m[1]!.replaceAll('&amp;', '&')
  )
  return {
    brand: { ...sampleBrand },
    products: links.map((url, i) => ({
      id: `p${i}`,
      url,
      image: images[0] ?? 'https://img.example/x.png'
    })),
    facts: {},
    fonts: [],
    confirmed: null,
    photos: images.map((url) => ({ url }))
  } as never
}

describe('blockSection (DES-V2-001)', () => {
  it.each(designerBlockTypes)(
    'draws %s so it passes every section check',
    (type) => {
      const result = blockSection(
        type,
        httpsContent(sampleBlocks[type].content),
        sampleBrand
      )
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.html.startsWith('<table')).toBe(true)
      expect(fragmentIssues(result.html, storeFor(result.html))).toEqual([])
    }
  )

  it('never uses the footer block', () => {
    expect(designerBlockTypes).not.toContain('footer')
    expect(blockSection('footer', {}, sampleBrand).ok).toBe(false)
  })

  it('rejects content that does not fit the block', () => {
    const result = blockSection('cta', { nope: 1 }, sampleBrand)
    expect(result.ok).toBe(false)
  })

  it('keeps stacking columns on a phone and drops other block classes', () => {
    const html = adaptBlockHtml(
      '<tr data-block="x"><td class="gr-col" dir="ltr" style="background:#fbf8f2;font-size:12px">a</td><td class="gr-pad" target="_blank">b</td></tr>',
      sampleBrand
    )
    expect(html).toContain('class="replica-column"')
    expect(html).not.toContain('gr-pad')
    expect(html).not.toContain('data-block')
    expect(html).not.toContain('dir=')
    expect(html).not.toContain('target=')
    expect(html).toContain('background-color:#fbf8f2')
    expect(html).toContain('font-size:14px')
  })

  it('maps colours outside the palette to the nearest allowed one', () => {
    // A light tint of the background becomes the background.
    expect(nearestAllowedColour('#f7f4ee', sampleBrand)).toBe('#fbf8f2')
    // A far-off colour becomes a neutral grey of the same lightness.
    expect(nearestAllowedColour('#ff0000', sampleBrand)).toMatch(
      /^#([0-9a-f]{2})\1\1$/
    )
    expect(nearestAllowedColour('#2f4a3a', sampleBrand)).toBe('#2f4a3a')
  })
})
