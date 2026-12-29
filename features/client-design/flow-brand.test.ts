import { describe, expect, it } from 'vitest'
import { checkFlowBrand, flowBrandLook, storeFontFixer } from './flow-brand'

const brand = {
  name: 'Tidewell',
  site: 'https://store.example',
  font: 'DM Sans',
  ink: '#14202e',
  background: '#eef3f8',
  accent: '#1f4fa3',
  dark: '#10243f'
}
const email = (style: string, more = '') =>
  `<body style="background-color:#eef3f8"><a style="background-color:#1f4fa3;color:#ffffff;font-family:'DM Sans',Arial,sans-serif">Shop</a><p style="${style}">Hi</p>${more}</body>`
const check = (
  html: string,
  more: Partial<Parameters<typeof checkFlowBrand>[1]> = {}
) =>
  checkFlowBrand(html, {
    brand,
    fonts: ['DM Sans'],
    openFonts: [],
    pack: true,
    ...more
  })

describe('a flow email in the store’s own brand (FLOW-BRAND-001)', () => {
  it('takes the store’s colours, their shades, black, white and greys', () => {
    for (const color of [
      '#10243F',
      '#d2dced', // a light shade of the main colour
      '#40506a', // a lighter shade of the dark one
      '#fff',
      '#777777',
      'rgba(16,36,63,0.4)',
      'transparent',
      'white'
    ])
      expect(check(email(`color:${color}`)), color).toEqual([])
  })

  it.each([
    'color:#7a3e1d',
    'background-color:#fdf6e8',
    'border:1px solid #c98a2b',
    'border-top:2px solid brown',
    'background:linear-gradient(#eef3f8, #fdf0c8)',
    'box-shadow:0 2px 4px rgb(122, 62, 29)',
    'color:rgb(122 62 29 / 50%)',
    'color:hsl(20 60% 30%)',
    'color:#7a3e1dff',
    'color:cornsilk',
    // Pale and dark warm tints are close to white and black, not to blue.
    'background-color:#f6f1e7',
    'background-color:#fdf6ec',
    'background-color:#faf6f0',
    'color:#2b2620',
    'background-image:linear-gradient(#fdf0c8,#fdf0c8)'
  ])('refuses a colour of the pack: %s', (style) => {
    const [issue, ...others] = check(email(style))
    expect(issue).toMatchObject({ check: 'brand' })
    expect(issue!.allowed).toContain('#1f4fa3')
    expect(others).toEqual([])
  })

  it('reads bgcolor too, and no colour in a picture’s address', () => {
    expect(check(email('', '<table bgcolor="#fdf6e8"></table>'))).toHaveLength(
      1
    )
    expect(
      check(email('background-image:url(https://a.example/red-tan.png)'))
    ).toEqual([])
  })

  it('takes every colour GROS knows of the store, not only its four', () => {
    const red = email('color:#c8102e')
    expect(check(red)).toHaveLength(1)
    expect(check(red, { colours: ['#C8102E'] })).toEqual([])
    expect(flowBrandLook(brand, ['#c8102e', '#1f4fa3']).other_colors).toEqual([
      '#c8102e'
    ])
  })

  it('wants the main colour somewhere', () => {
    expect(
      check('<p style="color:#14202e">Hi</p>').map((i) => i.allowed)
    ).toEqual(['#1f4fa3'])
  })

  it('wants the store’s font first, headlines too', () => {
    for (const font of [
      "'Playfair Display',Georgia,serif",
      'Georgia,serif',
      "'DM Sans','Pack Serif',serif"
    ])
      expect(check(email(`font-family:${font}`)), font).toMatchObject([
        { allowed: 'DM Sans' }
      ])
    // A simple GROS style may ask for Georgia; another web font never.
    const style = { pack: false }
    expect(check(email('font-family:Georgia,serif'), style)).toEqual([])
    expect(check(email("font-family:'Pack Serif',serif"), style)).toHaveLength(
      1
    )
  })

  it('repairs the fonts itself instead of refusing them (FLOW-NOTES-001)', () => {
    const fixer = (html: string, over: object = {}) =>
      storeFontFixer(html, {
        font: 'DM Sans',
        fonts: [],
        pack: true,
        asked: [],
        ...over
      })
    for (const font of [
      "'Playfair Display',Georgia,serif",
      'Georgia,serif !important',
      "'DM Sans','Pack Serif',serif",
      '&quot;Pack Serif&quot;;letter-spacing:1px'
    ]) {
      const html = email(`font-family:${font}`)
      const fixed = fixer(html)(html)
      expect(check(fixed), font).toEqual([])
      expect(fixed).toContain("'DM Sans'")
      expect(fixed).not.toContain('Pack Serif')
      expect(fixed.includes('!important')).toBe(font.includes('!important'))
      expect(fixed.includes('letter-spacing:1px')).toBe(font.includes('letter'))
    }
    // Quotes written as entities, and an entity GROS does not read.
    for (const font of [
      '&#039;DM Sans&#039;,sans-serif',
      'Pack &amp; Co,serif'
    ]) {
      const html = email(`font-family:${font};font-size:30px`)
      expect(fixer(html)(html), font).toBe(html)
    }
    // A section is still the same text as its part of the email.
    const part = `<h1 style='font-size:40px;font-family:"Pack Serif",serif'>Hi</h1>`
    const whole = `<table><tr><td>${part}</td></tr></table>`
    const fix = fixer(whole)
    expect(fix(whole)).toContain(fix(part))
    expect(fix(part)).toContain('font-size:40px')
    // Nothing to repair, a font the owner asked for, or no known font.
    const good = email("font-family:'DM Sans',Arial,sans-serif")
    expect(fixer(good)(good)).toBe(good)
    expect(fixer(part, { asked: ['Use Pack Serif'] })(part)).toBe(part)
    for (const words of ['Use our own font', 'Make the headline italic'])
      expect(fixer(part, { asked: [words] })(part), words).toContain('DM Sans')
    expect(fixer(part, { font: '' })(part)).toBe(part)
    const simple = email('font-family:Georgia,serif')
    expect(fixer(simple, { pack: false })(simple)).toBe(simple)
  })

  it('offers GROS’s own serifs only to a store without a known font', () => {
    const none = {
      brand: { ...brand, font: '' },
      fonts: [],
      openFonts: ['Playfair Display']
    }
    const html = (font: string) =>
      email(`font-family:'${font}',serif`).replace("'DM Sans',", '')
    expect(check(html('Playfair Display'), none)).toEqual([])
    expect(check(html('Pack Serif'), none)).toHaveLength(1)
  })

  it('lets the owner ask for another colour or font', () => {
    const red = email('color:#cc0000')
    expect(check(red, { asked: ['Make the headline red'] })).toEqual([])
    expect(check(red, { asked: ['Make the button bordeaux'] })).toEqual([])
    for (const words of [
      'Make the headline shorter',
      'Make the tone friendlier',
      'Remove the white space under the photo'
    ])
      expect(check(red, { asked: [words] }), words).toHaveLength(1)
    const serif = email('font-family:Georgia,serif')
    expect(check(serif, { asked: ['Use a serif font'] })).toEqual([])
    expect(check(serif, { asked: ['Georgia for the headline'] })).toEqual([])
    expect(check(serif, { asked: ['Make it red'] })).toHaveLength(1)
  })

  it('tells Claude the store’s colours by their job', () => {
    expect(flowBrandLook(brand)).toMatchObject({
      main_color: '#1f4fa3',
      page_color: '#eef3f8'
    })
  })
})
