import { describe, expect, it } from 'vitest'
import { emailLook } from './look'

const words = '<p>Hi Sam, I made this balm for my own kitchen first. Olivia</p>'
const footer =
  '<p style="font-size:12px">{% unsubscribe %}</p><img src="https://x.test/open.gif" width="1" height="1">'

describe('CAMP-LOOK-001: text or a design', () => {
  it.each([
    ['only words', words],
    [
      'a logo, social icons and a button',
      `<img src="https://x.test/a.png" width="180">${words}<a style="background:#042f1f;padding:12px">Shop</a><img src="i.png" width="32"><img src="f.png" width="32">`
    ],
    ['a wide logo, said so', `<img alt="Fern logo" src="a.png">${words}`],
    [
      'GROS’s own letter with a photo',
      `<div class="gr-letter">${words}<img src="p.png" width="320"></div>`
    ],
    [
      'words that are big on a phone only',
      `<style>@media (max-width:600px){ .t { font-size:30px } } .t{font-size:16px}</style><div class="t">${words}</div>`
    ],
    [
      'a hidden big preview line',
      `<div style="display:none;font-size:40px">Preview words</div>${words}`
    ]
  ])('%s is text', (_, html) => {
    expect(emailLook(html + footer)).toBe('text')
  })

  it.each([
    ['a banner', `<img src="https://x.test/hero.png" width="600">${words}`],
    ['a picture of no known size', `<img src="hero.png" width="100%">${words}`],
    [
      'products side by side',
      `<img src="1.png" width="180"><img src="2.png" width="180">${words}`
    ],
    [
      'a picture behind the words',
      `<div style="background-image:url('https://x.test/b.png')">${words}</div>`
    ],
    [
      'a big headline',
      `<h1 style="font-size:44px"><span>Skin’s winter sweater</span></h1>${words}`
    ],
    ['a headline with no size of its own', `<h1>Winter sale</h1>${words}`],
    [
      'a headline sized in the style of the page',
      `<style>.big, td .x { font-size: 40px }</style><p class="big">Sale</p>${words}`
    ],
    ['only pictures', '<img src="1.png" width="600">']
  ])('%s is a design', (_, html) => {
    expect(emailLook(html + footer)).toBe('design')
  })

  it('never guesses', () => {
    expect(emailLook('')).toBeNull()
    expect(emailLook(footer)).toBeNull()
    expect(emailLook('<p>{{ content }}</p>')).toBeNull()
    // Cut off: a picture could follow. One already seen is enough.
    expect(emailLook(words, true)).toBeNull()
    expect(emailLook('<img src="1.png" width="600">', true)).toBe('design')
  })
})
