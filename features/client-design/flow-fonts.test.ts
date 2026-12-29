import { describe, expect, it } from 'vitest'
import { emailAddresses } from './qa'
import { flowFontChoices, withFlowFonts, withoutFlowFonts } from './flow-fonts'

const email = (family: string) =>
  `<html><head><title>Hi</title></head><body><h1 style="font-family:${family},Georgia,serif">Hello</h1></body></html>`
const own = [
  {
    family: 'Shop Sans',
    url: 'https://store.example/shop.woff2',
    weight: 400,
    italic: false
  }
]

describe('the fonts GROS loads in a flow email (FLOW-OFFER-001)', () => {
  it('loads the families the design names, and no other', () => {
    const html = withFlowFonts(email("'Playfair Display'"), own)
    expect(html).toContain("font-family:'Playfair Display';font-style:normal")
    expect(html).not.toContain('Shop Sans')
    expect(html.indexOf('<style')).toBeLessThan(html.indexOf('</head>'))
    expect(withFlowFonts(email('Shop Sans'), own)).toContain(own[0]!.url)
    expect(withFlowFonts(email('Arial'), own)).toBe(email('Arial'))
  })

  it('adds them once and takes them out again', () => {
    const html = withFlowFonts(email('Shop Sans'), own)
    expect(withFlowFonts(html, own)).toBe(html)
    expect(withoutFlowFonts(html)).toBe(email('Shop Sans'))
  })

  it('is the only style element a design may hold', () => {
    expect(
      emailAddresses(withFlowFonts(email('Shop Sans'), own), true)
    ).toMatchObject({ images: [] })
    expect(emailAddresses(withFlowFonts(email('Shop Sans'), own))).toBeNull()
    for (const css of [
      'body{color:red}',
      "@font-face{font-family:'A';src:url(https://a.example/a.woff2)}body{color:red}"
    ])
      expect(
        emailAddresses(
          `<style data-gros-fonts="">${css}</style>${email('Arial')}`,
          true
        )
      ).toBeNull()
  })

  it('goes in the real head, never inside an attribute', () => {
    const trick = `<div title="</head><script src='https://bad.example/x.js'></script>" style="font-family:Shop Sans">Hi</div>`
    const html = withFlowFonts(trick, own)
    expect(html.endsWith(trick)).toBe(true)
    expect(emailAddresses(html, true)).toEqual({ images: [], links: [] })
    expect(withFlowFonts(`<!doctype html>${trick}`, own)).toMatch(
      /^<!doctype html><style/
    )
  })

  it('keeps the headline font when the brand font has many files', () => {
    const many = [300, 400, 500, 600, 700, 800].map((weight) => ({
      ...own[0]!,
      weight,
      url: `https://store.example/${weight}.woff2`
    }))
    const html = withFlowFonts(
      `<p style="font-family:Shop Sans">Hi</p><h1 style="font:italic 700 40px &quot;Playfair Display&quot;,serif">Hello</h1>`,
      many
    )
    for (const part of [
      '/400.woff2',
      '/700.woff2',
      "'Playfair Display';font-style:italic;font-weight:700"
    ])
      expect(html).toContain(part)
    expect(html.match(/@font-face/g)!.length).toBeLessThanOrEqual(6)
  })

  it('leaves out a font file whose address could break the style', () => {
    const bad = [{ ...own[0]!, url: 'https://a.example/a.woff2)}body{' }]
    expect(withFlowFonts(email('Shop Sans'), bad)).toBe(email('Shop Sans'))
  })
})

describe('the fonts a flow email may name (FLOW-BRAND-001)', () => {
  it('is the store’s own font, and a serif only when it has none', () => {
    expect(flowFontChoices(own, 'Shop Serif')).toEqual({
      brand: ['Shop Serif', 'Shop Sans'],
      headline_serifs: []
    })
    expect(flowFontChoices([]).headline_serifs).toContain('Playfair Display')
  })
})
