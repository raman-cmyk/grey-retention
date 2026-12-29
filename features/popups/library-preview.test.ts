import { afterEach, describe, expect, it } from 'vitest'
import type { BrandInputs } from './brand-values'
import { compileTemplate, suggestSchema } from './compile'
import { libraryPreview, previewBrand, samplePhoto } from './library-preview'
import { popupRuntime } from './runtime'
import { askFirstCss, askFirstHtml } from './samples/ask-first'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

// POP-FIX-103: library cards are complete popups built by the same builder
// as "Your popups", with the brand's look or a neutral sample store.

const compiled = (html: string, css: string) => {
  const first = compileTemplate({ html, css })
  return compileTemplate({ html, css, schema: suggestSchema(first.compiled) })
    .compiled
}

const library = [
  {
    title: 'Nine-card reveal',
    template: compiled(nineCardHtml, nineCardCss),
    askFirst: false
  },
  {
    title: 'Ask first',
    template: compiled(askFirstHtml, askFirstCss),
    askFirst: true
  }
]

const brand: BrandInputs = {
  brandName: 'Sample Brand Co',
  domain: 'brand.example.com',
  logo: 'https://cdn.example.com/logo.png',
  colors: ['#7a2e3b', '#151515', '#ffffff'],
  fonts: [
    {
      family: 'Sample Serif',
      roles: ['heading', 'body'],
      faces: [
        {
          family: 'Sample Serif',
          url: 'https://cdn.example.com/serif.woff2',
          weight: 400,
          italic: false
        }
      ]
    }
  ],
  photos: [
    {
      url: 'https://cdn.example.com/walk.jpg',
      kind: 'lifestyle',
      check: {
        hasText: false,
        textCoverage: 0,
        type: 'lifestyle',
        hasBadgesOrArrows: false,
        hasWatermark: false,
        focalX: 0.5,
        focalY: 0.4
      }
    }
  ],
  codes: [
    { id: '00000000-0000-4000-8000-00000000c020', code: 'HELLO20', percent: 20 }
  ],
  maxDiscountPercent: 20,
  lists: []
}

/** Draws a card's document in this page and starts the reviewed runtime. */
function draw(document_: string) {
  const parsed = new DOMParser().parseFromString(document_, 'text/html')
  parsed.querySelectorAll('script').forEach((s) => s.remove())
  document.head.innerHTML = parsed.head.innerHTML
  document.body.innerHTML = parsed.body.innerHTML
  new Function(popupRuntime)()
  const root = document.querySelector<HTMLElement>('.gros-root')!
  const visible = document.querySelector<HTMLElement>(
    `[data-gros-section="${root.dataset.step}"]`
  )!
  return { root, visible }
}

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('library cards', () => {
  it.each(library)(
    '$title renders a complete popup with the brand look: heading, picture and its interactive step',
    ({ template, askFirst }) => {
      const doc = libraryPreview(template, brand, { askFirst })
      // The raw upload preview had no script, so interactive steps never drew.
      expect(doc).toContain('<script>')
      expect(doc).not.toContain("script-src 'none'")
      expect(doc).toContain('https://cdn.example.com/logo.png')
      expect(doc).toContain('https://cdn.example.com/walk.jpg')
      expect(doc).toContain('#7a2e3b')
      expect(doc).toContain('"Sample Serif", system-ui')
      expect(doc).not.toContain('Preview: nothing is sent')
      const { root, visible } = draw(doc)
      expect(
        visible.querySelector('.gros-heading')?.textContent?.trim()
      ).toBeTruthy()
      if (askFirst) {
        expect(root.dataset.step).toBe('ask')
        const first = visible.querySelector<HTMLElement>(
          '[data-gros-question="0"]'
        )!
        expect(first.hidden).toBe(false)
        expect(first.querySelectorAll('.gros-option').length).toBeGreaterThan(1)
        // The reward follows the questions, on the sign-up step.
        expect(doc).toContain('Your reward: 20% off')
      } else {
        expect(root.dataset.step).toBe('game')
        expect(visible.querySelectorAll('[data-gros-card]')).toHaveLength(9)
        expect(visible.textContent).toContain('20%')
      }
    }
  )

  it.each(library)(
    '$title falls back to a neutral sample store when the brand has nothing yet',
    ({ template, askFirst }) => {
      const doc = libraryPreview(template, null, { askFirst })
      expect(doc).toContain('Sample Store')
      expect(doc).toContain(samplePhoto.replace(/"/g, '&quot;').slice(0, 40))
      const { root, visible } = draw(doc)
      expect(root.dataset.step).toBe(askFirst ? 'ask' : 'game')
      expect(visible.querySelector('.gros-heading')?.textContent).toBeTruthy()
      expect(doc).toContain('Your reward: 10% off')
    }
  )

  it('keeps the brand values it has and fills only the missing ones', () => {
    const partial = previewBrand({
      ...brand,
      colors: [],
      codes: [],
      photos: []
    })
    expect(partial.brandName).toBe('Sample Brand Co')
    expect(partial.logo).toBe('https://cdn.example.com/logo.png')
    expect(partial.colors.length).toBeGreaterThan(0)
    expect(partial.codes[0]!.percent).toBe(10)
    const doc = libraryPreview(library[0]!.template, {
      ...brand,
      photos: []
    })
    expect(doc).toContain('Sample Brand Co')
    expect(doc).toContain('data:image/svg+xml')
  })

  it('gives each card its own photo while there are enough (POP-PHOTO-303)', () => {
    const used = new Set<string>()
    const two = {
      ...brand,
      photos: ['one', 'two'].map((n) => ({
        url: `https://cdn.example.com/${n}.jpg`,
        kind: 'lifestyle' as const,
        source: 'site' as const
      }))
    }
    const next = () => {
      libraryPreview(library[0]!.template, two, { used })
      return [...used].at(-1)
    }
    // Then the round starts again, never the same one twice in a row.
    expect([next(), next(), next(), next()]).toEqual([
      'https://cdn.example.com/one.jpg',
      'https://cdn.example.com/two.jpg',
      'https://cdn.example.com/one.jpg',
      'https://cdn.example.com/two.jpg'
    ])
  })
})
