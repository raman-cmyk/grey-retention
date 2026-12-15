import { describe, expect, it } from 'vitest'
import { buildPopup } from './build'
import { generateContent } from './brand-values'
import { compileTemplate } from './compile'
import { withPhoto } from './photo-pick'
import { popupRuntime } from './runtime'

const template = compileTemplate({ html: '<h2>Welcome</h2>', css: '' }).compiled
const base = generateContent(template, {
  brandName: 'Sample Store',
  domain: 'shop.example.com',
  logo: null,
  colors: ['#2f5d46'],
  fonts: [],
  photos: [],
  codes: [],
  maxDiscountPercent: null,
  lists: []
}).content
const url = 'https://cdn.example.com/a.jpg'

describe('how the popup shows its photo (POP-IMG-101)', () => {
  it('shows a photo not checked yet whole, on a soft brand-colour panel', () => {
    const doc = buildPopup(
      template,
      withPhoto(base, { url, checked: false, focus: null }),
      { brandName: 'Sample Store', mode: 'preview' }
    ).document
    expect(doc).toContain(`src="${url}"`)
    expect(doc).toContain(
      'object-fit: contain; object-position: 50% 50%; padding: 12px'
    )
    expect(doc).toContain(
      'background: color-mix(in srgb, var(--gp-primary) 12%, var(--gp-surface))'
    )
  })

  it('crops a checked photo around its subject', () => {
    const doc = buildPopup(
      template,
      withPhoto(base, { url, checked: true, focus: { x: 30, y: 70 } }),
      { brandName: 'Sample Store', mode: 'preview' }
    ).document
    expect(doc).not.toContain('object-fit: contain; object-position: 50% 50%')
    expect(doc).toContain('object-position: 30% 70%')
  })

  it('keeps the photo on phones as a strip, dropping it only last', () => {
    const doc = buildPopup(
      template,
      withPhoto(base, { url, checked: true, focus: null }),
      { brandName: 'Sample Store', mode: 'preview' }
    ).document
    expect(doc).toContain('.gros-media { flex: 0 0 auto; height: 132px')
    expect(doc).toContain(
      '.gros-root.gros-fit-media .gros-media { height: 84px'
    )
    expect(doc).toContain(
      '.gros-root.gros-fit-nomedia .gros-media { display: none; }'
    )
    expect(doc).not.toContain(
      '.gros-root.gros-fit-media .gros-media { display: none; }'
    )
    // The words and spacing are tightened before the picture shrinks.
    expect(popupRuntime).toContain(
      "['gros-fit-clamp', 'gros-fit-text', 'gros-fit-tight', 'gros-fit-media', 'gros-fit-nomedia']"
    )
  })
})
