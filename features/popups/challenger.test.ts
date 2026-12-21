import { describe, expect, it } from 'vitest'
import { generateContent } from './brand-values'
import {
  allowedFields,
  applyChange,
  challengerInput,
  changeAllowed,
  changesOffer,
  photoChange,
  popupChallengerAgent,
  summaryOf,
  teaserChange,
  timingChange
} from './challenger'
import { compileTemplate, suggestSchema } from './compile'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
const game = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema: suggestSchema(first.compiled)
}).compiled
const clean = {
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle' as const,
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 0.3,
  focalY: 0.6
}
const photos = [
  { url: 'https://cdn.example.com/a.jpg', check: clean },
  { url: 'https://cdn.example.com/b.jpg', check: clean },
  {
    url: 'https://cdn.example.com/words.jpg',
    check: { ...clean, hasText: true, textCoverage: 0.3 }
  }
]
const content = generateContent(
  game,
  {
    brandName: 'Sample Store',
    domain: 'shop.example.com',
    logo: null,
    colors: ['#2f5d46'],
    fonts: [],
    photos: photos.map((p) => ({ ...p, kind: 'lifestyle' as const })),
    codes: [
      {
        id: '00000000-0000-4000-8000-00000000c020',
        code: 'WELCOME20',
        percent: 20
      }
    ],
    maxDiscountPercent: 20,
    lists: []
  },
  { codeChoice: 'best' }
).content
const cleanUrls = new Set([photos[0]!.url, photos[1]!.url])

describe('what GROS may change by itself (owner decision 3, POP-AUTO-103)', () => {
  it('allows only the area’s own fields', () => {
    expect(
      changeAllowed(
        'headline',
        { values: { heading: 'Turn 3 cards for 20% off' } },
        content,
        cleanUrls
      )
    ).toBe(true)
    expect(
      changeAllowed(
        'button',
        { values: { submitLabel: 'Send my code' } },
        content,
        cleanUrls
      )
    ).toBe(true)
    // Another area's field, or anything outside the allowed ones.
    expect(
      changeAllowed(
        'headline',
        { values: { submitLabel: 'Go' } },
        content,
        cleanUrls
      )
    ).toBe(false)
    for (const field of ['consentText', 'privacyUrl', 'offerValue', 'body'])
      expect(
        changeAllowed(
          'headline',
          { values: { [field]: 'x' } },
          content,
          cleanUrls
        ),
        field
      ).toBe(false)
    expect(
      changeAllowed(
        'headline',
        { values: { heading: 'New' }, offer: { mode: 'none' } } as never,
        content,
        cleanUrls
      )
    ).toBe(false)
    expect(changeAllowed('headline', {}, content, cleanUrls)).toBe(false)
    expect(Object.keys(allowedFields)).toEqual([
      'headline',
      'button',
      'photo',
      'timing',
      'teaser'
    ])
  })

  it('never lets the words change the offer', () => {
    expect(changesOffer('Get 20% off today', content)).toBe(false)
    expect(changesOffer('Get 30% off today', content)).toBe(true)
    expect(changesOffer('Save $10 now', content)).toBe(true)
    expect(changesOffer('Free shipping on us', content)).toBe(true)
    expect(
      changeAllowed(
        'headline',
        { values: { heading: 'Unlock 25% off' } },
        content,
        cleanUrls
      )
    ).toBe(false)
  })

  it('uses only checked photos with no words on them', () => {
    expect(
      changeAllowed(
        'photo',
        { values: { image: photos[1]!.url } },
        content,
        cleanUrls
      )
    ).toBe(content.values.image !== photos[1]!.url)
    expect(
      changeAllowed(
        'photo',
        { values: { image: photos[2]!.url } },
        content,
        cleanUrls
      )
    ).toBe(false)
    expect(
      changeAllowed(
        'photo',
        { values: { image: 'https://elsewhere.example.com/x.jpg' } },
        content,
        cleanUrls
      )
    ).toBe(false)
    const next = photoChange(content, photos)
    expect(next?.values?.image).not.toBe(content.values.image)
    expect(cleanUrls.has(next!.values!.image!)).toBe(true)
  })

  it('POP-IMG-101: never tests away a photo the owner picked', () => {
    const own = {
      ...content,
      sources: { ...content.sources, image: 'owner' as const }
    }
    expect(photoChange(own, photos)).toBeNull()
    expect(
      changeAllowed(
        'photo',
        { values: { image: photos[1]!.url } },
        own,
        cleanUrls
      )
    ).toBe(false)
    // A promoted headline keeps the owner's photo and its source.
    const promoted = applyChange(
      own,
      { values: { heading: 'Flip 3 cards' } },
      photos
    )
    expect(promoted.sources.image).toBe('owner')
    expect(promoted.values.image).toBe(own.values.image)
    // A tested photo is a checked one: no "unchecked" mark is carried over.
    const fallback = {
      ...content,
      imageUnchecked: { url: content.values.image }
    }
    expect(
      applyChange(fallback, { values: { image: photos[1]!.url } }, photos)
        .imageUnchecked
    ).toBeUndefined()
  })

  it('keeps timing in bounds and leaves a manual display to the owner', () => {
    expect(
      changeAllowed(
        'timing',
        { display: { delaySeconds: 20 } },
        content,
        cleanUrls
      )
    ).toBe(true)
    expect(
      changeAllowed(
        'timing',
        { display: { delaySeconds: 600 } },
        content,
        cleanUrls
      )
    ).toBe(false)
    expect(
      timingChange({
        ...content,
        display: { ...content.display, delaySeconds: 5 }
      })
    ).toEqual({ display: { delaySeconds: 20 } })
    expect(
      timingChange({
        ...content,
        display: { ...content.display, delaySeconds: 30 }
      })
    ).toEqual({ display: { delaySeconds: 10 } })
    expect(
      timingChange({
        ...content,
        display: { ...content.display, mode: 'manual' }
      })
    ).toBeNull()
  })

  it('moves the teaser to the other corner while it is on', () => {
    const on = { ...content, display: { ...content.display, teaser: true } }
    expect(teaserChange(on)).toEqual({
      display: { teaserPosition: 'bottom_right' }
    })
    expect(changeAllowed('teaser', teaserChange(on)!, on, cleanUrls)).toBe(true)
    expect(
      teaserChange({
        ...content,
        display: { ...content.display, teaser: false }
      })
    ).toBeNull()
  })

  it('applies a change, marks GROS’s words, and keeps the photo’s crop', () => {
    const next = applyChange(
      content,
      { values: { heading: 'New words' } },
      photos
    )
    expect(next.values.heading).toBe('New words')
    expect(next.sources.heading).toBe('brand_voice')
    expect(next.offer).toEqual(content.offer)
    expect(next.values.consentText).toBe(content.values.consentText)
    const withPhoto = applyChange(
      content,
      { values: { image: photos[1]!.url } },
      photos
    )
    expect(withPhoto.imageFocus).toEqual({ url: photos[1]!.url, x: 30, y: 60 })
  })

  it('says what is being tried in plain words', () => {
    expect(
      summaryOf(
        'headline',
        { ...content, values: { ...content.values, heading: 'Old' } },
        {
          values: { heading: 'New' }
        }
      )
    ).toBe('Headline: “New” instead of “Old”')
    expect(
      summaryOf('timing', content, { display: { delaySeconds: 20 } })
    ).toMatch(/opens after 20 seconds/)
  })

  it('gives the AI only the area’s words, the offer label and past tries', () => {
    const input = challengerInput(
      'button',
      content,
      'Sample Store',
      'Card game',
      ['Claim it']
    )
    expect(Object.keys(input.current).sort()).toEqual([
      'nextLabel',
      'submitLabel'
    ])
    expect(input.offer).toBe('20% off')
    expect(input).not.toHaveProperty('consentText')
    expect(popupChallengerAgent.name).toBe('popup-challenger')
    expect(popupChallengerAgent.instructions).toMatch(
      /Never change, add or hint at a different offer/
    )
  })
})
