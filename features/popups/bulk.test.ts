import { describe, expect, it } from 'vitest'
import { assetZip } from '../../tests/helpers/asset-zip'
import {
  bulkLimits,
  categoryFor,
  compilePopupEntries,
  mappingFor,
  readableName,
  templateMetaFor,
  unpackPopupZip
} from './bulk'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const text = (s: string) => Buffer.from(s, 'utf8')
const simpleHtml = '<div class="box"><h1 class="title">Join us</h1></div>'
const simpleCss = '.box{background:#0b7a3b;color:#ffffff}'

describe('unpackPopupZip', () => {
  it('reads two popups from folders, with popup.json and css', () => {
    const { popups, failures } = unpackPopupZip(
      assetZip([
        { name: 'exit-offer/index.html', bytes: text(simpleHtml) },
        { name: 'exit-offer/style.css', bytes: text(simpleCss), deflate: true },
        {
          name: 'exit-offer/popup.json',
          bytes: text(
            JSON.stringify({
              title: 'Leaving so soon?',
              tags: ['exit', 'offer'],
              colors: [{ literal: '#0b7a3b', slot: 'surface' }]
            })
          )
        },
        { name: 'nine-card-game/index.html', bytes: text(nineCardHtml) },
        {
          name: 'nine-card-game/nine-card-game.css',
          bytes: text(nineCardCss),
          deflate: true
        }
      ])
    )
    expect(failures).toEqual([])
    expect(popups.map((p) => p.name)).toEqual(['exit-offer', 'nine-card-game'])
    expect(popups[0]!.meta.title).toBe('Leaving so soon?')
    expect(popups[0]!.css).toBe(simpleCss)
    expect(popups[1]!.html).toBe(nineCardHtml)
    expect(popups[1]!.meta).toEqual({})
  })

  it('groups a flat zip by file stem and drops a wrapper folder', () => {
    const { popups, failures } = unpackPopupZip(
      assetZip([
        { name: 'all/game.html', bytes: text(simpleHtml) },
        { name: 'all/game.css', bytes: text(simpleCss) },
        { name: 'all/news.html', bytes: text(simpleHtml) },
        { name: 'all/.DS_Store', bytes: Buffer.from([0, 1, 2]) }
      ])
    )
    expect(failures).toEqual([])
    expect(popups.map((p) => [p.name, p.css !== ''])).toEqual([
      ['game', true],
      ['news', false]
    ])
  })

  it('keeps a zip of one popup folder as one popup', () => {
    const { popups } = unpackPopupZip(
      assetZip([
        { name: 'only/index.html', bytes: text(simpleHtml) },
        { name: 'only/style.css', bytes: text(simpleCss) }
      ])
    )
    expect(popups).toHaveLength(1)
    expect(popups[0]!.name).toBe('only')
  })

  it('reports a bad path, a non-text file, bad JSON and a folder without HTML', () => {
    const { popups, failures } = unpackPopupZip(
      assetZip([
        { name: '../escape.html', bytes: text(simpleHtml) },
        { name: 'ok/index.html', bytes: text(simpleHtml) },
        { name: 'ok/logo.png', bytes: Buffer.from([137, 80, 78, 71]) },
        { name: 'broken/index.html', bytes: text(simpleHtml) },
        { name: 'broken/popup.json', bytes: text('{not json') },
        { name: 'empty/style.css', bytes: text(simpleCss) }
      ])
    )
    expect(popups.map((p) => p.name)).toEqual(['ok'])
    const words = failures.map((f) => f.error).join(' | ')
    expect(words).toMatch(/unsafe path/)
    expect(words).toMatch(/logo\.png is not an HTML, CSS or JSON file/)
    expect(words).toMatch(/broken's popup\.json is not valid JSON/)
    expect(words).toMatch(/empty has no HTML file/)
    expect(failures).toHaveLength(4)
  })

  it('refuses more popups than the limit, and a non-zip', () => {
    const entries = Array.from({ length: bulkLimits.popups + 1 }, (_, i) => ({
      name: `p${i}.html`,
      bytes: text(simpleHtml)
    }))
    expect(() => unpackPopupZip(assetZip(entries))).toThrow(/limit is 200/)
    expect(() => unpackPopupZip(new Uint8Array(10))).toThrow(/not a zip/)
    expect(() => unpackPopupZip(text('x'.repeat(40)))).toThrow(/cannot be read/)
  })
})

describe('compilePopupEntries', () => {
  it('saves clean popups and refuses one with a script, in the compiler’s words', () => {
    const { ready, refused } = compilePopupEntries([
      { name: 'clean', html: simpleHtml, css: simpleCss, meta: {} },
      {
        name: 'nine-card-game',
        html: nineCardHtml,
        css: nineCardCss,
        meta: { title: 'Nine cards' }
      },
      {
        name: 'sneaky',
        html: '<div><script>alert(1)</script>hi</div>',
        css: '',
        meta: {}
      }
    ])
    expect(ready.map((r) => r.meta.title)).toEqual(['Clean', 'Nine cards'])
    expect(ready[0]!.meta.category).toBe('Signup')
    expect(ready[1]!.meta.category).toBe('Game')
    expect(ready[1]!.compiled.interaction).toMatchObject({
      kind: 'reveal',
      cards: 9,
      picks: 3,
      nextClass: 'mc-next'
    })
    expect(refused).toEqual([
      {
        name: 'sneaky',
        errors: [expect.stringMatching(/Scripts are not supported/)]
      }
    ])
  })

  it('applies popup.json mapping over the suggestion and drops unknown slots', () => {
    const suggested = {
      colors: [{ literal: '#0b7a3b', slot: 'primary' as const }],
      texts: [],
      nextClass: null
    }
    expect(
      mappingFor(suggested, {
        colors: [
          { literal: '#0B7A3B', slot: 'surface' },
          { literal: '#111111', slot: 'nope' }
        ],
        texts: [{ className: '.title', slot: 'heading' }],
        nextClass: 'go-next'
      })
    ).toEqual({
      colors: [{ literal: '#0b7a3b', slot: 'surface' }],
      texts: [{ className: 'title', slot: 'heading' }],
      nextClass: 'go-next'
    })
  })
})

describe('names and categories', () => {
  it('makes folder names readable and guesses a category', () => {
    expect(readableName('exit-intent_v2')).toBe('Exit intent v2')
    expect(readableName('springSale')).toBe('Spring Sale')
    expect(categoryFor('spin-wheel')).toBe('Game')
    expect(categoryFor('exit-10')).toBe('Exit intent')
    expect(categoryFor('newsletter-a')).toBe('Newsletter')
    expect(categoryFor('welcome')).toBe('Signup')
    expect(
      templateMetaFor({ name: 'a', html: '', css: '', meta: {} }).title
    ).toBe('Popup A')
    expect(
      templateMetaFor({
        name: 'x-y',
        html: '',
        css: '',
        meta: { category: 'Custom', tags: ['one'] }
      })
    ).toEqual({
      title: 'X y',
      description: '',
      category: 'Custom',
      tags: ['one'],
      coverUrl: ''
    })
  })
})
