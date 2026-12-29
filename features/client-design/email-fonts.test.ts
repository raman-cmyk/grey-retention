import { describe, expect, it } from 'vitest'
import { closestCreative, creativeFaces, creativeFonts } from './creative-fonts'
import { creativeIn, fontBrief, settleFonts } from './email-fonts'

const long =
  'This glaze is mixed by hand in small pots, so every bowl comes out of the kiln a little different.'
const el = (tag: string, font: string, size: number, words: string) =>
  `<${tag} style="font-family:${font};font-size:${size}px">${words}</${tag}>`
const settle = (html: string, over: object = {}) => {
  const done = settleFonts(html, { font: 'DM Sans', fonts: [], ...over })
  return { ...done, html: done.fix(html) }
}

describe('which font stands where (FLOW-FONTS-001)', () => {
  it('keeps a creative headline and accent, with GROS’s backup fonts', () => {
    const { html, creative, changed } = settle(
      el('h1', "'Bebas Neue',serif", 60, 'New in') +
        el('p', 'Caveat', 18, 'made by hand') +
        el('p', "'DM Sans',Arial,sans-serif", 16, long)
    )
    expect(creative).toEqual(['Bebas Neue', 'Caveat'])
    expect(html).toContain("'Bebas Neue', 'Avenir Next Condensed'")
    expect(changed).toEqual([])
  })

  it('puts reading text and buttons in the store’s font', () => {
    const { html, changed } = settle(
      `<div style="font-family:Lora;font-size:16px"><p>${long}</p><a href="#">Shop</a></div>` +
        el('h1', 'Lora', 44, `<a href="#">${long}</a>`)
    )
    expect(html).toMatch(/<p style="font-family:'DM Sans'/)
    expect(html).toMatch(/<a style="font-family:'DM Sans'[^>]* href="#">Shop/)
    expect(html).toMatch(/<h1 style="[^"]*'?Lora/)
    expect(changed).toHaveLength(1)
  })

  it('counts a block’s words together, not each bold word alone', () => {
    const { html } = settle(
      el('p', 'Lora', 16, `<strong>Each</strong> ${long}`)
    )
    expect(html).not.toContain('Lora')
    // Words in a table cell beside it do not make an accent a text.
    const cell = `<table style="font-family:Lora"><tr><td>Small batch</td><td style="font-family:'DM Sans'">${long}</td></tr></table>`
    expect(settle(cell).creative).toEqual(['Lora'])
  })

  it('takes two creative fonts at most, the flow’s own first', () => {
    const three =
      el('h1', 'Anton', 60, 'One') +
      el('h2', 'Parisienne', 30, 'Two') +
      el('h3', 'Playfair Display', 24, 'Three')
    expect(settle(three).creative).toEqual(['Anton', 'Parisienne'])
    expect(settle(three).html).toMatch(/<h3 style="[^"]*'DM Sans'/)
    const kept = settle(three, { kept: ['Bebas Neue', 'Playfair Display'] })
    // One too many becomes the flow's own font of that kind, else the store's.
    expect(kept.creative).toEqual(['Bebas Neue', 'Playfair Display'])
    expect(kept.html).toMatch(/<h2 style="[^"]*'DM Sans'/)
    const serif = settle(
      el('h1', 'Lora', 50, 'One') + el('h2', 'Caveat', 30, 'Two'),
      { kept: ['Playfair Display', 'Bebas Neue'] }
    )
    expect(serif.creative).toEqual(['Playfair Display'])
  })

  it('swaps a paid font for the closest one, an unknown one for the store’s', () => {
    expect(closestCreative('Canela')?.kind).toBe('serif')
    const paid = settle(el('h1', 'Canela', 50, 'Hi'))
    expect(paid.creative).toEqual([closestCreative('Canela')!.family])
    expect(paid.changed[0]).toMatch(/^Canela became /)
    expect(settle(el('h1', 'Zzqx', 50, 'Hi')).html).toContain("'DM Sans'")
  })

  it('leaves Georgia only to a simple style or a store without a font', () => {
    const georgia = el('h1', 'Georgia,serif', 40, 'Hi')
    expect(settle(georgia).html).toContain("'DM Sans'")
    expect(settle(georgia, { system: true }).html).toBe(georgia)
    expect(settle(georgia, { font: '' }).html).toBe(georgia)
  })

  it('reads entities, the font shorthand and !important', () => {
    for (const style of [
      'font-family:&#039;Pack Serif&#039;,serif;letter-spacing:1px',
      'font-family:&quot;Pack Serif&quot;,serif !important;letter-spacing:1px',
      "letter-spacing:1px;font:italic 700 40px/1.1 'Pack Serif',serif"
    ]) {
      const { html } = settle(`<h1 style="${style}">Hi</h1>`)
      expect(html, style).toMatch(/font-family:'DM Sans'/)
      expect(html).toContain('letter-spacing:1px')
      expect(html.includes('!important')).toBe(style.includes('!important'))
      expect(settle(html).html).toBe(html)
    }
    const picture = `<td style="background-image:url(&quot;https://a.example/a.png?a=1&amp;b=2&quot;);font-family:Zzqx">Hi</td>`
    const cell = settle(`<table><tr>${picture}</tr></table>`).html
    expect(cell).toContain('a=1&amp;b=2&quot;')
  })

  it('makes the same change in a section as in the whole email', () => {
    const part = el('h1', 'Canela', 50, 'Hi') + el('p', 'Canela', 15, long)
    const whole = `<table><tr><td style="font-family:Zzqx">${part}</td></tr></table>`
    const { fix, html } = settle(whole)
    expect(fix(part)).not.toBe(part)
    expect(html).toContain(fix(part))
    expect(fix('<p>not in it</p>')).toBe('<p>not in it</p>')
  })

  it('takes over the letters around it, and reads an empty name', () => {
    const inherits = `<h1 style="font-family:Anton;font-size:48px">Made <a href="#" style="font-family:inherit;color:#111">slowly</a></h1>`
    const { html, changed } = settle(inherits)
    expect(html).toContain('style="font-family:inherit;color:#111"')
    expect(changed).toEqual([])
    for (const empty of ["''", '&quot;&quot;', ',', '!important', ''])
      expect(settle(`<p style="font-family:${empty}">Hi</p>`).creative).toEqual(
        []
      )
  })

  it('keeps a headline that stands inside a reading text', () => {
    const { html, creative } = settle(
      `<td style="font-family:Lora;font-size:16px">${long}<span style="font-size:48px"><b>Big</b></span></td>`.replace(
        /^(.*)$/,
        '<table><tr>$1</tr></table>'
      )
    )
    expect(creative).toEqual(['Lora'])
    expect(html).toMatch(/<td style="[^"]*'DM Sans'/)
    expect(html).toMatch(/<b style="[^"]*Lora[^"]*">Big/)
  })

  it('leaves the letters alone when the owner asked for a font', () => {
    const html = el('h1', "'Pack Serif'", 40, 'Hi')
    for (const asked of ['Use Pack Serif', 'Another font please'])
      expect(settle(html, { asked: [asked] }).html).toBe(html)
    for (const asked of ['Use our own font', 'Make it shorter'])
      expect(settle(html, { asked: [asked] }).html).toContain('DM Sans')
  })

  it('tells Claude the list and the fonts of the flow', () => {
    const brief = fontBrief(['Oswald'], ['Anton', 'Lora', 'Caveat'])
    expect(brief.already_in_this_flow).toEqual(['Anton', 'Lora'])
    const listed = (b: typeof brief) => b.creative.flatMap((m) => m.fonts)
    expect(listed(brief).join()).not.toContain('Oswald')
    expect(listed(brief)).toHaveLength(creativeFonts.length - 1)
    // Another design starts elsewhere in the same list.
    const other = fontBrief(['Oswald'], null, 'another design')
    expect(listed(other)).not.toEqual(listed(brief))
    expect(new Set(listed(other))).toEqual(new Set(listed(brief)))
    expect(fontBrief([], null)).not.toHaveProperty('already_in_this_flow')
  })

  it('has a safe file for every creative font', () => {
    expect(new Set(creativeFonts.map((f) => f.family)).size).toBe(
      creativeFonts.length
    )
    const moods = Map.groupBy(creativeFonts, (f) => f.mood)
    expect(moods.size).toBeGreaterThanOrEqual(12)
    for (const fonts of moods.values())
      expect(fonts.length).toBeGreaterThanOrEqual(3)
    for (const name of ['Trajan Pro', 'Courier', 'Futura', 'Brush Script'])
      expect(closestCreative(name), name).not.toBeNull()
    for (const { files } of creativeFonts)
      for (const [weight] of files)
        expect(weight % 100 === 0 && weight >= 100).toBe(true)
    for (const { url } of creativeFaces)
      expect(url).toMatch(/^https:\/\/fonts\.gstatic\.com\/s\/[\w/-]+\.woff2$/)
    expect(creativeIn(el('p', 'Oswald', 30, 'Hi'), ['Oswald'])).toEqual([])
  })
})
