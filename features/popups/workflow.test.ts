import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { compileTemplate, suggestSchema } from './compile'
import { templateReference } from './reference'
import { generateContent, type BrandInputs } from './brand-values'
import { parseContent } from './content'
import { buildPopup } from './build'
import { klaviyoFormDefinition } from './klaviyo-form'
import { brandDesignStyles } from './design'
import { slotDefaults } from './slots'

const html = `<section class="split"><div class="copy"><img class="logo" src="https://reference.example/logo.png" alt="Reference logo"><h1>Get 80% off</h1><p>Reference copy</p></div><img class="photo" src="https://reference.example/photo.png" alt=""></section>`
const css =
  '.split{display:grid;grid-template-columns:1fr 1fr;background:#fff}.copy{color:#123456;font-family:Original}.logo{width:90px}.photo{width:200px}'
const template = () => {
  const first = compileTemplate({ html, css })
  return compileTemplate({ html, css, schema: suggestSchema(first.compiled) })
    .compiled
}
const brand: BrandInputs = {
  brandName: 'Meadow',
  domain: 'meadow.example',
  colors: ['#345621'],
  logo: 'https://meadow.example/logo.png',
  fonts: [
    {
      family: 'Brand Heading',
      roles: ['heading'],
      faces: [
        {
          family: 'Brand Heading',
          url: 'https://meadow.example/font.woff2',
          weight: 700,
          italic: false
        }
      ]
    },
    { family: 'Brand Body', roles: ['body'], faces: [] }
  ],
  photos: [
    {
      url: 'https://meadow.example/product.jpg',
      kind: 'product',
      check: {
        hasText: false,
        textCoverage: 0,
        type: 'product',
        hasBadgesOrArrows: false,
        hasWatermark: false,
        focalX: 0.5,
        focalY: 0.5
      }
    }
  ],
  codes: [],
  maxDiscountPercent: 20,
  lists: [],
  design: {
    'radius.card': 0,
    'radius.button': 2,
    'button.style': 'outline',
    'button.case': 'uppercase'
  }
}

describe('the original popup and the brand version', () => {
  it('keeps source text, pictures, colors and grid in the script-free library preview', () => {
    const reference = templateReference(html, css)
    expect(reference).toContain('Get 80% off')
    expect(reference).toContain('https://reference.example/logo.png')
    expect(reference).toContain('grid-template-columns: 1fr 1fr')
    expect(reference).toContain('background: #fff')
    expect(reference).not.toContain('Meadow')
    expect(reference).not.toContain('<script>')
    expect(reference).not.toContain('{{gros:')
    expect(
      templateReference('<h1 data-gros-slot="heading">Original</h1>', '')
    ).toContain('>Original</h1>')
  })
  it('sanitizes original previews before showing them', () => {
    const reference = templateReference(
      '<h1 onclick="steal()">Hi</h1><script>steal()</script><iframe src="https://evil.example"></iframe>',
      ''
    )
    expect(reference).not.toContain('steal()')
    expect(reference).not.toContain('<iframe')
    expect(reference).toContain("script-src 'none'")
  })
  it('retains the uploaded layout and replaces the main copy and pictures with this brand', () => {
    const compiled = template()
    const made = generateContent(compiled, brand)
    const built = buildPopup(compiled, made.content, {
      brandName: brand.brandName,
      mode: 'preview'
    })
    expect(built.markup).toContain('class="split"')
    expect(built.styles).toContain('grid-template-columns: 1fr 1fr')
    expect(built.markup).toContain('Join the Meadow list')
    expect(built.markup).toContain('https://meadow.example/product.jpg')
    expect(built.markup).toContain('https://meadow.example/logo.png')
    expect(built.markup).not.toContain('reference.example')
    expect(built.markup).not.toContain('80%')
    expect(built.markup).not.toContain('Reference copy')
    expect(
      built.markup.match(/src="https:\/\/meadow.example\/logo.png"/g)
    ).toHaveLength(1)
    expect(
      built.markup.match(/src="https:\/\/meadow.example\/product.jpg"/g)
    ).toHaveLength(1)
    expect(built.styles).toContain(
      'font-family: "Brand Heading", system-ui, sans-serif !important'
    )
    expect(built.styles).toContain(
      'font-family: "Brand Body", system-ui, sans-serif !important'
    )
    expect(built.styles).toContain('border-radius: 0px !important')
    expect(built.styles).toContain('border-radius: 2px !important')
    expect(built.styles).toContain('text-transform: uppercase !important')
    expect(made.content.offer).toEqual({ mode: 'none' })
  })
  it('never falls back to the original brand photo when this brand has no assets', () => {
    const compiled = template()
    const made = generateContent(compiled, { ...brand, logo: null, photos: [] })
    const built = buildPopup(compiled, made.content, {
      brandName: 'Meadow',
      mode: 'preview'
    })
    expect(built.markup).not.toContain('reference.example')
    expect(built.markup).not.toContain('src=""')
  })
  it('does not mutate the source or another brand while generating', () => {
    const compiled = template()
    const before = JSON.stringify(compiled)
    const first = generateContent(compiled, brand)
    const second = generateContent(compiled, {
      ...brand,
      brandName: 'Other',
      colors: ['#992233'],
      logo: null,
      photos: []
    })
    expect(JSON.stringify(compiled)).toBe(before)
    expect(first.content.values.primary).toBe('#345621')
    expect(second.content.values.primary).toBe('#992233')
    expect(second.content.values.heading).not.toContain('Meadow')
    expect(templateReference(html, css)).toContain('Get 80% off')
  })
  it('keeps known design rules through save, reload, publish rendering and Klaviyo export', () => {
    const compiled = template()
    const made = generateContent(compiled, brand).content
    const saved = parseContent(JSON.parse(JSON.stringify(made))).content
    expect(saved.design).toEqual(brand.design)
    const form = klaviyoFormDefinition({
      name: 'Popup',
      brandName: 'Meadow',
      template: compiled,
      content: saved,
      reward: null
    })
    expect(JSON.stringify(form)).toContain('border-radius: 2px !important')
    expect(JSON.stringify(form)).toContain('gros-root gros-popup')
    expect(JSON.stringify(form)).toContain('https://meadow.example/font.woff2')
    expect(JSON.stringify(form)).not.toContain('reference.example')
    expect(form.definition.versions[0]?.styles).toMatchObject({
      border_styles: { radius: 0 }
    })
  })
  it('ignores unsafe design values and does not replace a template with unknown brand defaults', () => {
    const saved = parseContent({
      design: {
        'radius.card': '0; color:red',
        'button.style': 'url(evil)',
        'button.case': 'uppercase',
        unknown: 'oops'
      }
    }).content
    expect(saved.design).toEqual({ 'button.case': 'uppercase' })
    expect(brandDesignStyles(slotDefaults)).toBe('')
    expect(brandDesignStyles(slotDefaults, saved.design)).not.toContain('evil')
  })
  it('detects inline colors and image classes even without separate CSS', () => {
    const compiled = compileTemplate({
      html: '<img class="my-logo" src="https://reference.example/logo.png"><h1 style="color:#456789">Hi</h1>',
      css: ''
    }).compiled
    const schema = suggestSchema(compiled)
    expect(schema.colors).toContainEqual({
      literal: '#456789',
      slot: 'primary'
    })
    expect(schema.images).toContainEqual({ className: 'my-logo', slot: 'logo' })
  })
})

describe('reference previews for interactive fragments', () => {
  it('preserves a reveal template without adding generated branding or a signup shell', async () => {
    const { nineCardHtml, nineCardCss } = await import('./samples/nine-card')
    const reference = templateReference(
      nineCardHtml.replace('10%', '25%'),
      nineCardCss.replaceAll('#0b7a3b', '#a22183')
    )
    expect(reference).toContain('25%')
    expect(reference).toContain('#a22183')
    expect(reference).not.toContain('Sample brand')
    expect(reference).not.toContain('Email address')
    expect(reference).not.toContain('Preview: nothing is sent')
    expect(reference).not.toContain('<script')
  })
  it('does not replace an uploaded questions template with generated copy', () => {
    const reference = templateReference(
      '<section><h2>Original brand quiz</h2><p>Original promise</p></section>',
      '',
      { questions: true }
    )
    expect(reference).toContain('Original brand quiz')
    expect(reference).toContain('Original promise')
    expect(reference).not.toContain('Sample brand')
  })
})
