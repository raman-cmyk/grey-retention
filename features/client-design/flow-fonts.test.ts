import { describe, expect, it } from 'vitest'
import { emailAddresses } from './qa'
import { withFlowFonts, withoutFlowFonts } from './flow-fonts'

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
    expect(html).toContain("font-family:'Playfair Display';font-style:italic")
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
      emailAddresses(withFlowFonts(email('Shop Sans'), own))
    ).toMatchObject({ images: [] })
    for (const css of [
      'body{color:red}',
      "@font-face{font-family:'A';src:url(https://a.example/a.woff2)}body{color:red}"
    ])
      expect(
        emailAddresses(
          `<style data-gros-fonts="">${css}</style>${email('Arial')}`
        )
      ).toBeNull()
  })

  it('leaves out a font file whose address could break the style', () => {
    const bad = [{ ...own[0]!, url: 'https://a.example/a.woff2)}body{' }]
    expect(withFlowFonts(email('Shop Sans'), bad)).toBe(email('Shop Sans'))
  })
})
