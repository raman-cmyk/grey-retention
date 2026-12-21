import { describe, expect, it } from 'vitest'
import type { DesignPhoto } from '@/features/photo-tags/tags'
import { contactSheetHtml, maxSheetPhotos, sheetPhotos } from './sheet'

const photo = (
  id: string,
  kind: DesignPhoto['kind'],
  product: string | null = null,
  people = false
): DesignPhoto => ({
  id,
  url: `https://img.example/${id}.jpg`,
  kind,
  text: 'none',
  people,
  background: 'plain',
  crop: 'any',
  aspect: 1,
  product: product ? { id: product, title: product } : null,
  about: null
})

describe('contact sheet photos (DES-V2-001)', () => {
  it('puts people first, at most two product shots per product, cut-outs last', () => {
    const picked = sheetPhotos(
      [
        photo('P1', 'packshot', 'a'),
        photo('P2', 'packshot', 'a'),
        photo('P3', 'packshot', 'a'),
        photo('P4', 'lifestyle', null, true),
        {
          ...photo('C1', 'cutout', 'a'),
          url: 'https://cutouts.gros.invalid/a.png'
        }
      ],
      { 'https://cutouts.gros.invalid/a.png': 'https://signed.example/a.png' }
    )
    expect(picked.map((p) => p.id)).toEqual(['P4', 'P1', 'P2', 'C1'])
    // A cut-out is drawn from its real link, never the placeholder.
    expect(picked.at(-1)!.url).toBe('https://signed.example/a.png')
  })

  it('skips a cut-out without a real link and stops at the limit', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      photo(`P${i + 1}`, 'lifestyle')
    )
    expect(sheetPhotos(many)).toHaveLength(maxSheetPhotos)
    expect(sheetPhotos([photo('C1', 'cutout', 'a')])).toEqual([])
  })

  it('labels every photo and escapes its address', () => {
    const html = contactSheetHtml([
      {
        id: 'P1',
        url: 'https://img.example/a.jpg?x=1&y="2"',
        label: 'P1 · model'
      }
    ])
    expect(html).toContain('P1 · model')
    expect(html).toContain('&amp;y=&quot;2&quot;')
  })
})
