import { describe, expect, it } from 'vitest'
import { asksForRound, sharpen } from './sharp'

const button =
  '<a href="#" style="display:inline-block;padding:14px 28px;border-radius:999px;box-shadow:0 8px 20px rgba(0,0,0,.2);background:#123">See the bowls</a>'
const photo =
  '<div style="border-radius:28px 28px 0 0;overflow:hidden"><img src="a.png" style="width:100%;border-radius:12px"></div>'
const face =
  '<img src="b.png" width="80" height="80" style="border-radius:50%">'
const email = `<html><body>${button}${photo}${face}</body></html>`

describe('sharp shapes in an email (FLOW-SHARP-001)', () => {
  it('squares every shape of a flow email and keeps a real circle', () => {
    const sharp = sharpen(email, { all: true })
    const html = sharp.fix(email)
    expect(sharp.changed).toBe(3)
    expect(html).not.toMatch(/999px|28px 28px 0 0|12px|box-shadow/)
    expect(html).toContain('padding:14px 28px')
    expect(html).toContain(face)
  })

  it('squares only buttons and labels of a campaign that copies a design', () => {
    const html = sharpen(email, { all: false }).fix(email)
    expect(html).not.toContain('999px')
    expect(html).toContain(photo)
  })

  it('edits a section the same way, and changes nothing the second time', () => {
    const sharp = sharpen(email, { all: true })
    const html = sharp.fix(email)
    expect(html).toContain(sharp.fix(button))
    const again = sharpen(html, { all: true })
    expect(again.changed).toBe(0)
    expect(again.fix(html)).toBe(html)
  })

  it('squares the longhand, a percent and the button Outlook draws', () => {
    const html =
      '<!--[if mso]><v:roundrect arcsize="50%"></v:roundrect><![endif]--><p style="border-top-left-radius:20px;-webkit-border-radius:50%;color:#111">Hi</p><p style="border-radius:3px">Hi</p>'
    const fixed = sharpen(html, { all: true }).fix(html)
    expect(fixed).toContain('arcsize="0%"')
    expect(fixed).toContain('border-top-left-radius:0')
    expect(fixed).toContain('-webkit-border-radius:0')
    expect(fixed).toContain('border-radius:3px')
  })

  it('leaves the shapes the owner asked for', () => {
    for (const yes of [
      'Make the button round',
      'I want rounded corners on the photos',
      'Make the button round instead of square',
      'Make the CTA rounded',
      'Add a shadow to the button',
      'Make everything round',
      'Bring back the pills',
      'The buttons are too square and should be round',
      'Give the hero photo rounded corners without changing the text'
    ])
      expect(asksForRound([yes]), yes).toBe(true)
    for (const no of [
      'No round buttons please',
      'stop using pills, make it sharper',
      'An around the world sale',
      'Show our round table',
      'The corners are too round',
      'Make rounded buttons square',
      'Fewer rounded corners',
      'I hate rounded cards',
      'The image shows our soft blanket',
      'Use our vitamin pill photo'
    ])
      expect(asksForRound([no]), no).toBe(false)
    expect(
      sharpen(email, { all: true, asked: ['Round the buttons'] }).fix(email)
    ).toBe(email)
  })

  it('knows a circle from a rounded square, and a line from a shadow', () => {
    const keep = [
      '<img width="80" style="width:80px;height:auto;border-radius:50%">',
      '<span style="display:inline-block;width:32px;line-height:32px;border-radius:50%">1</span>',
      '<a style="box-shadow:0 0 0 2px #111">Shop</a>'
    ]
    for (const html of keep)
      expect(sharpen(html, { all: true }).fix(html)).toBe(html)
    const square =
      '<img width="160" height="160" style="border-radius:16px;color:#111">'
    expect(sharpen(square, { all: true }).fix(square)).toContain(
      'border-radius:0'
    )
    const outlook = "<!--[if mso]><v:roundrect arcsize='50%'><![endif]-->"
    expect(sharpen(outlook, { all: true }).fix(outlook)).toContain(
      "arcsize='0%'"
    )
  })
})
