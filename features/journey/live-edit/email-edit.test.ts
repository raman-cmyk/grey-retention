import { describe, expect, it } from 'vitest'
import { editEmail, piecesOf } from './email-edit'

const html = `<!DOCTYPE html><html><head><title>Hi</title><style>.a{color:#111111}</style></head><body bgcolor="#FFFBEA">
<table><tr><td><img src="https://cdn.x.com/a/bow.png?v=1" alt="Christmas bow"></td></tr></table>
<table><tr><td><h1 style="color:#111111">
  Your order is ready &amp; waiting
</h1></td></tr></table>
{% for item in event.Items %}<p>{{ item.name|default:"A &gt; B" }} is yours</p>{% endfor %}
<!--[if mso]><v:rect><center>Shop now</center></v:rect><![endif]-->
<table><tr><td style="background-color:#111"><a href="https://x.com/?a=1&amp;b=2" style="color:#ffffff">Shop now</a></td></tr></table>
<p>Do not want this? {% unsubscribe %}</p></body></html>`
const at = (text: string) =>
  piecesOf(html).words.find((w) => w.text.includes(text))!

describe('editing the source of an email', () => {
  it('lists what can be changed', () => {
    const p = piecesOf(html)
    expect(p.words.map((w) => w.text)).toEqual([
      'Your order is ready & waiting',
      '{{ item.name|default:"A > B" }} is yours',
      'Shop now',
      'Do not want this? {% unsubscribe %}'
    ])
    expect(p.pictures).toMatchObject([
      { alt: 'Christmas bow', file: 'bow.png' }
    ])
    expect(p.links).toMatchObject([
      { words: 'Shop now', to: 'https://x.com/?a=1&b=2', color: '#111111' }
    ])
    expect(p.colors[0]).toBe('#111111')
  })
  it('changes only the words asked for, and nothing without an edit', () => {
    expect(editEmail(html, [])).toBe(html)
    const h = at('ready')
    expect(
      editEmail(html, [
        { do: 'words', at: h.at, from: h.text, to: 'Still <here> & waiting' }
      ])
    ).toBe(
      html.replace(
        'Your order is ready &amp; waiting',
        'Still &lt;here&gt; &amp; waiting'
      )
    )
  })
  it('changes Outlook’s copy of a button too', () => {
    const b = at('Shop now')
    const out = editEmail(html, [
      { do: 'words', at: b.at, from: b.text, to: 'Finish my order' }
    ])
    expect(out.match(/Finish my order/g)).toHaveLength(2)
    expect(out).not.toContain('Shop now')
  })
  it('changes the Outlook copy of the right button, also its address and colour', () => {
    const one = (href: string) =>
      `<table><tr><td style="background:#222222"><!--[if mso]><v:roundrect href="${href}" fillcolor="#222222"><center>Shop now</center></v:roundrect><![endif]--><a href="${href}">Shop now</a></td></tr></table>`
    const two = `<body>${one('https://x.com/a')}<p>And more</p>${one('https://x.com/a')}</body>`
    const [, second] = piecesOf(two).links
    const words = piecesOf(two).words.filter((w) => w.text === 'Shop now')
    const out = editEmail(two, [
      { do: 'words', at: words[1]!.at, from: 'Shop now', to: 'Finish' },
      { do: 'link', at: 1, from: second!.to, to: 'https://x.com/b' },
      { do: 'color', link: 1, from: '#222222', to: '#00aa00' }
    ])
    expect(out).toBe(
      `<body>${one('https://x.com/a')}<p>And more</p>${one('https://x.com/b')
        .replaceAll('Shop now', 'Finish')
        .replaceAll('#222222', '#00aa00')}</body>`
    )
    expect(
      editEmail(two, [{ do: 'hide', of: 'link', at: 1, from: second!.to }])
    ).toBe(`<body>${one('https://x.com/a')}<p>And more</p></body>`)
  })
  it('keeps Klaviyo tags as they were written, and refuses to lose one', () => {
    const w = at('is yours')
    expect(
      editEmail(html, [
        {
          do: 'words',
          at: w.at,
          from: w.text,
          to: 'We kept {{ item.name|default:"A > B" }}'
        }
      ])
    ).toContain('<p>We kept {{ item.name|default:"A &gt; B" }}</p>')
    for (const to of [
      'We kept it',
      'We kept {{ item.name',
      'We kept {{ other }}'
    ])
      expect(() =>
        editEmail(html, [{ do: 'words', at: w.at, from: w.text, to }])
      ).toThrow('tags')
  })
  it('takes a picture out with its empty box, never the way to unsubscribe', () => {
    const [p] = piecesOf(html).pictures
    const out = editEmail(html, [
      { do: 'hide', of: 'picture', at: 0, from: p!.from }
    ])
    expect(out).not.toContain('bow.png')
    expect(out.match(/<table>/g)).toHaveLength(2)
    const u = at('unsubscribe')
    expect(() =>
      editEmail(html, [{ do: 'hide', of: 'words', at: u.at, from: u.text }])
    ).toThrow('needed')
  })
  it('changes one button’s colour or one colour everywhere', () => {
    const one = editEmail(html, [
      { do: 'color', link: 0, from: '#111111', to: '#00aa00' }
    ])
    expect(one).toContain('background-color:#00aa00')
    expect(one).toContain('<h1 style="color:#111111">')
    const all = editEmail(html, [
      { do: 'color', link: null, from: '#111111', to: '#00aa00' }
    ])
    expect(all).not.toMatch(/#111\b|#111111/)
  })
  it('changes a link, only to a safe address', () => {
    const [l] = piecesOf(html).links
    expect(
      editEmail(html, [
        { do: 'link', at: 0, from: l!.to, to: 'https://x.com/b?c=1&d=2' }
      ])
    ).toContain('<a href="https://x.com/b?c=1&amp;d=2" style')
    expect(() =>
      editEmail(html, [
        { do: 'link', at: 0, from: l!.to, to: 'javascript:alert(1)' }
      ])
    ).toThrow('link')
  })
  it('refuses an email that is not the one it was asked for', () => {
    expect(() =>
      editEmail(html, [{ do: 'words', at: 0, from: 'Other words', to: 'x' }])
    ).toThrow('moved')
  })
})
