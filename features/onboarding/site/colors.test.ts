import { describe, expect, it, vi } from 'vitest'
import {
  maxSiteColors,
  mergeSiteColors,
  pageColors,
  siteColors,
  solidColor
} from './colors'
import { samplePage } from './sample'

const page = (css: string, head = '') =>
  `<!doctype html><html><head>${head}<style>${css}</style></head><body></body></html>`
const colors = (css: string, head = '') =>
  mergeSiteColors([siteColors(page(css, head))])

describe('siteColors (UI-BRAND-12)', () => {
  it('puts the main button first, then the colors the page names', () => {
    expect(
      colors(
        ':root{--color-brand:#c45b3c;--color-background:#f4efe6}' +
          'h1{color:#222}.button{background:#1D3B2F;color:#fff}'
      )
    ).toEqual(['#1d3b2f', '#c45b3c', '#f4efe6'])
  })

  it('reads how Shopify themes keep a color', () => {
    expect(
      colors(
        ':root{--color-button:29,59,47;--color-base-accent-1:196 91 60;--alpha-button:1}' +
          '.button{background-color:rgba(var(--color-button),var(--alpha-button))}'
      )
    ).toEqual(['#1d3b2f', '#c45b3c'])
  })

  it('leaves out messages, other people’s widgets and states', () => {
    expect(
      colors(
        '.button{background:#1d3b2f}.button:hover{background:#ff0000}' +
          '.button--secondary{background:#00ff00}.error .button{background:#ee1111}' +
          '.klaviyo-form .button{background:#123456}:root{--color-error:#dd0000}' +
          '@media (max-width:600px){.button{background:#abcdef}}'
      )
    ).toEqual(['#1d3b2f'])
  })

  it('counts a real color above black in the same place', () => {
    expect(
      colors(
        '.button{background:#000}.header{background:#0a6cff}h1{color:#0a6cff}'
      )
    ).toEqual(['#0a6cff', '#000000'])
  })

  it('keeps look-alikes once, drops white and stops at five', () => {
    const css = [
      '#1d3b2f',
      '#1e3c30',
      '#ffffff',
      '#c45b3c',
      '#2244aa',
      '#ddaa22',
      '#aa22aa',
      '#22aaaa'
    ]
      .map((c, i) => `.btn-x${i}{background:${c}}`)
      .join('')
    const found = colors(css)
    expect(found).toHaveLength(maxSiteColors)
    expect(found).not.toContain('#ffffff')
    expect(found.filter((c) => c.startsWith('#1'))).toHaveLength(1)
  })

  it('reads theme-color and finds nothing on a page without styles', () => {
    expect(colors('', '<meta name="theme-color" content="#c45b3c">')).toEqual([
      '#c45b3c'
    ])
    expect(mergeSiteColors([siteColors('<p>Hello</p>'), null])).toEqual([])
  })

  it('reads the sample site the same way every time', () => {
    const html = samplePage('fernhill.example', '/')!
    expect(mergeSiteColors([siteColors(html)])[0]).toBe('#1f2a24')
  })
})

describe('solidColor', () => {
  const none = new Map<string, string>()
  it.each([
    ['#abc', '#aabbcc'],
    ['#1d3b2fff', '#1d3b2f'],
    ['#1d3b2f80', null],
    ['rgb(29 59 47)', '#1d3b2f'],
    ['rgb(29 59 47 / 50%)', null],
    ['rgba(29, 59, 47, 0.4)', null],
    ['hsl(0, 100%, 50%)', '#ff0000'],
    ['transparent', null],
    ['var(--missing, #112233)', '#112233'],
    ['999,1,1', null]
  ])('%s', (value, hex) => expect(solidColor(value, none)).toBe(hex))

  it('stops on a loop of names', () => {
    const loop = new Map([
      ['--a', 'var(--b)'],
      ['--b', 'var(--a)']
    ])
    expect(solidColor('var(--a)', loop)).toBeNull()
  })
})

describe('pageColors', () => {
  const linked = {
    url: 'https://cedarlane.com/',
    html: '<html><head><link rel="stylesheet" href="/theme.css"></head></html>'
  }
  it('reads the theme’s own stylesheet', async () => {
    const sheet = vi.fn(async (url: string) => ({
      url,
      css: '.button{background:#1d3b2f}'
    }))
    const found = await pageColors(linked, sheet)
    expect(sheet).toHaveBeenCalledWith('https://cedarlane.com/theme.css')
    expect([...found!.keys()]).toEqual(['#1d3b2f'])
  })
  it('says nothing when no stylesheet could be read', async () => {
    expect(await pageColors(linked, async () => null)).toBeNull()
  })
})
