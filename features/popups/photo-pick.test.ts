import { describe, expect, it } from 'vitest'
import { parseContent } from './content'
import type { PhotoCheck } from './photo-check'
import {
  bestPopupPhoto,
  fallbackPhoto,
  knownBadPhoto,
  photoAlternatives,
  photosToCheckNow,
  photosToMeasure,
  rankPopupPhotos,
  refreshPhoto,
  uncheckedImage,
  unusablePhoto,
  withPhoto,
  type PhotoCandidate
} from './photo-pick'
import { applyPhotoRank, popupPhotoRankAgent } from './photo-rank'

const clean = (extra: Partial<PhotoCheck> = {}): PhotoCheck => ({
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle',
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 0.5,
  focalY: 0.5,
  ...extra
})
const words = clean({ hasText: true, textCoverage: 0.3, type: 'infographic' })
const side = { ratio: 0.7, phoneStrip: true }
const at = (n: string) => `https://cdn.example.com/${n}.jpg`

const main = (n: string, bestseller: number): PhotoCandidate => ({
  url: at(n),
  kind: 'product',
  source: 'catalog',
  bestseller,
  // Measured as a real photo (POP-IMG-102).
  shape: 'photo'
})

describe('which photos a popup may use (POP-IMG-101)', () => {
  it('never a photo known to have words, by its check or by its name', () => {
    expect(knownBadPhoto({ ...main('a', 1), check: words })).toBe(true)
    expect(
      knownBadPhoto({
        url: 'https://cdn.example.com/size-guide-infographic.jpg',
        kind: 'product'
      })
    ).toBe(true)
    expect(knownBadPhoto(main('a', 1))).toBe(false)
  })

  it('uses unchecked photos only as safe fallbacks: a product’s main image or a website lifestyle photo', () => {
    expect(fallbackPhoto(main('a', 1))).toBe(true)
    expect(
      fallbackPhoto({
        url: at('hero'),
        kind: 'lifestyle',
        source: 'site',
        shape: 'photo'
      })
    ).toBe(true)
    // A website "product" picture is often an infographic: not unchecked.
    expect(
      fallbackPhoto({
        url: at('p'),
        kind: 'product',
        source: 'site',
        shape: 'photo'
      })
    ).toBe(false)
    expect(fallbackPhoto({ ...main('a', 1), check: clean() })).toBe(false)
  })

  it('a checked clean photo beats any fallback; a known bad one never shows', () => {
    const ranked = rankPopupPhotos(
      [
        main('first', 1),
        { ...main('bad', 2), check: words },
        { ...main('checked', 9), check: clean({ type: 'product' }) }
      ],
      side
    )
    expect(ranked.map((p) => p.url)).toEqual([at('checked'), at('first')])
  })

  it('ranks for the slot: shape, a clear subject, best sellers, and one no other popup shows', () => {
    const tall = {
      ...main('tall', 3),
      check: clean(),
      look: { kind: 'lifestyle', width: 800, height: 1100, cropSafe: true }
    }
    const wide = {
      ...main('wide', 1),
      check: clean(),
      look: { kind: 'detail', width: 2000, height: 600, cropSafe: false }
    }
    expect(rankPopupPhotos([wide, tall], side)[0]!.url).toBe(at('tall'))
    // Equal photos: the better seller first.
    expect(
      rankPopupPhotos([main('b', 4), main('a', 1)], side).map((p) => p.url)
    ).toEqual([at('a'), at('b')])
    // Image can be different: one already in another popup goes last.
    expect(
      rankPopupPhotos([main('a', 1), main('b', 4)], side, {
        used: new Set([at('a')])
      })[0]!.url
    ).toBe(at('b'))
    // The vision ranking's order counts among clean photos.
    expect(
      rankPopupPhotos(
        [
          { ...main('a', 1), check: clean() },
          { ...main('b', 2), check: clean() }
        ],
        side,
        { preferred: [at('b'), at('a')] }
      )[0]!.url
    ).toBe(at('b'))
  })

  it('gives the best photo with its crop, or a fallback marked unchecked', () => {
    expect(
      bestPopupPhoto(
        [{ ...main('a', 1), check: clean({ focalX: 0.3, focalY: 0.2 }) }],
        side
      )
    ).toEqual({ url: at('a'), checked: true, focus: { x: 30, y: 20 } })
    expect(bestPopupPhoto([main('a', 1)], side)).toEqual({
      url: at('a'),
      checked: false,
      focus: null
    })
    expect(bestPopupPhoto([{ ...main('a', 1), check: words }], side)).toBe(null)
  })

  it('checks the top unchecked candidates first, and offers clean alternatives', () => {
    const photos = [
      { ...main('done', 1), check: clean() },
      main('a', 2),
      main('b', 3),
      { url: at('p'), kind: 'product' as const, source: 'site' as const }
    ]
    expect(photosToCheckNow(photos, side)).toEqual([at('a'), at('b')])
    expect(
      photoAlternatives(
        [...photos, { ...main('c', 5), check: clean() }],
        side,
        at('done')
      )
    ).toEqual([{ url: at('c'), checked: true }])
    // Nothing checked yet: the fallbacks, marked.
    expect(photoAlternatives([main('a', 1), main('b', 2)], side, '')).toEqual([
      { url: at('a'), checked: false },
      { url: at('b'), checked: false }
    ])
  })
})

describe('keeping GROS’s picture right as checks finish (POP-IMG-101)', () => {
  const base = parseContent({}).content
  const fallback = withPhoto(base, {
    url: at('a'),
    checked: false,
    focus: null
  })

  it('marks a fallback unchecked; a checked photo is cropped around its subject', () => {
    expect(uncheckedImage(fallback)).toBe(true)
    expect(fallback.imageUnchecked).toEqual({ url: at('a') })
    expect(parseContent(fallback).content.imageUnchecked).toEqual({
      url: at('a')
    })
    const checked = withPhoto(base, {
      url: at('b'),
      checked: true,
      focus: { x: 40, y: 30 }
    })
    expect(uncheckedImage(checked)).toBe(false)
    expect(checked.imageFocus).toEqual({ url: at('b'), x: 40, y: 30 })
  })

  it('fills a popup with no picture, unless the owner removed it', () => {
    expect(refreshPhoto(base, [main('a', 1)], side).values.image).toBe(at('a'))
    const removed = { ...base, sources: { image: 'owner' as const } }
    expect(refreshPhoto(removed, [main('a', 1)], side)).toBe(removed)
  })

  it('swaps a fallback a check found words on for the next one; keeps it once checked clean', () => {
    const bad = refreshPhoto(
      fallback,
      [{ ...main('a', 1), check: words }, main('b', 2)],
      side
    )
    expect(bad.values.image).toBe(at('b'))
    expect(bad.imageUnchecked).toEqual({ url: at('b') })
    const good = refreshPhoto(
      fallback,
      [{ ...main('a', 1), check: clean({ focalX: 0.2, focalY: 0.8 }) }],
      side
    )
    expect(good.values.image).toBe(at('a'))
    expect(good.imageUnchecked).toBeUndefined()
    expect(good.imageFocus).toEqual({ url: at('a'), x: 20, y: 80 })
    // Still waiting: unchanged.
    expect(refreshPhoto(fallback, [main('a', 1)], side)).toBe(fallback)
    // Nothing else usable: no picture rather than one with words.
    expect(
      refreshPhoto(fallback, [{ ...main('a', 1), check: words }], side).values
        .image
    ).toBe('')
  })

  it('never replaces the owner’s own picture', () => {
    const own = withPhoto(
      base,
      { url: at('a'), checked: false, focus: null },
      'owner'
    )
    expect(
      refreshPhoto(own, [{ ...main('a', 1), check: words }, main('b', 2)], side)
    ).toBe(own)
  })
})

describe('the vision ranking (POP-IMG-101)', () => {
  it('accepts only numbers of photos it was sent, each once', () => {
    expect(applyPhotoRank(['a', 'b', 'c'], [3, 1])).toEqual(['c', 'a', 'b'])
    expect(applyPhotoRank(['a', 'b'], [5, 2, 2, 0])).toEqual(['b', 'a'])
  })

  it('is a registered, cheap, image-only agent', () => {
    expect(popupPhotoRankAgent.name).toBe('popup-photo-ranker')
    expect(popupPhotoRankAgent.purpose).toBe('label')
    const input = {
      images: [{ mediaType: 'image/jpeg' as const, base64: 'AAAA' }],
      slot: 'a tall picture',
      brandName: 'Sample Store',
      colors: ['#2f5d46'],
      product: null
    }
    expect(popupPhotoRankAgent.images?.(input)).toHaveLength(1)
    expect(JSON.parse(popupPhotoRankAgent.task(input) as string)).toMatchObject(
      { photos: 1, brand: 'Sample Store' }
    )
    expect(
      popupPhotoRankAgent.output.safeParse({ order: [1, 2], reason: 'Clear.' })
        .success
    ).toBe(true)
    expect(
      popupPhotoRankAgent.output.safeParse({ order: [9], reason: 'x' }).success
    ).toBe(false)
  })
})

describe('no icons and no add-ons (POP-IMG-102)', () => {
  const box = { ...main('box', 1), alt: 'Package protection', addOn: true }
  const icon = { ...main('flat', 2), shape: 'icon' as const }
  const unknown = { ...main('unknown', 3), shape: null }

  it('never uses an add-on or an unchecked icon; an unmeasured main image is still a fallback, after measured photos', () => {
    expect(
      rankPopupPhotos([box, icon, unknown], side).map((p) => p.url)
    ).toEqual([at('unknown')])
    const measured = main('measured', 4)
    expect(
      rankPopupPhotos([unknown, measured], side).map((p) => p.url)
    ).toEqual([at('measured'), at('unknown')])
    expect(bestPopupPhoto([box, icon], side)).toBeNull()
    // Even checked clean, an add-on is never the picture.
    expect(rankPopupPhotos([{ ...box, check: clean() }], side)).toEqual([])
  })

  it('never lets the no-AI guess overrule the vision check', () => {
    // Checked clean: used, whatever the shape guess said.
    const passed = { ...icon, check: clean() }
    expect(rankPopupPhotos([passed], side).map((p) => p.url)).toEqual([
      at('flat')
    ])
    expect(unusablePhoto(passed)).toBe(false)
    // And an icon guess never keeps a photo from its check.
    expect(photosToCheckNow([icon], side)).toEqual([at('flat')])
    // GROS's fallback that the check then passed is kept, now cropped.
    const base = parseContent({}).content
    const onIcon = withPhoto(base, {
      url: at('flat'),
      checked: false,
      focus: null
    })
    const kept = refreshPhoto(onIcon, [passed, main('real', 3)], side)
    expect(kept.values.image).toBe(at('flat'))
    expect(kept.imageUnchecked).toBeUndefined()
  })

  it('prefers a website lifestyle photo, then a best seller’s main image', () => {
    const hero = {
      url: at('hero'),
      kind: 'lifestyle' as const,
      source: 'site' as const,
      shape: 'photo' as const
    }
    expect(
      rankPopupPhotos([main('top', 1), hero], side).map((p) => p.url)
    ).toEqual([at('hero'), at('top')])
  })

  it('swaps GROS’s current fallback once it is known to be an icon or an add-on', () => {
    const base = parseContent({}).content
    const onBox = withPhoto(base, {
      url: at('box'),
      checked: false,
      focus: null
    })
    expect(refreshPhoto(onBox, [box, main('real', 2)], side).values.image).toBe(
      at('real')
    )
    const onIcon = withPhoto(base, {
      url: at('flat'),
      checked: false,
      focus: null
    })
    expect(
      refreshPhoto(onIcon, [icon, main('real', 3)], side).values.image
    ).toBe(at('real'))
    // Nothing usable: no picture rather than an icon.
    expect(refreshPhoto(onIcon, [icon], side).values.image).toBe('')
    // The owner's own pick stays.
    const own = withPhoto(
      base,
      { url: at('flat'), checked: false, focus: null },
      'owner'
    )
    expect(refreshPhoto(own, [icon, main('real', 3)], side)).toBe(own)
  })

  it('measures unknown candidates: the server those never measured, the browser those still unknown', () => {
    const fresh = { ...main('fresh', 4), shape: undefined }
    const photos = [box, icon, unknown, fresh]
    expect(photosToMeasure(photos, side, 'server')).toEqual([at('fresh')])
    expect(photosToMeasure(photos, side, 'browser')).toEqual([
      at('unknown'),
      at('fresh')
    ])
    // Checks on the spot go to every usable kind, icons included (the
    // vision check, not the guess, decides); add-ons never.
    expect(photosToCheckNow(photos, side)).toEqual([
      at('flat'),
      at('unknown'),
      at('fresh')
    ])
    // A checked photo needs no shape.
    expect(
      photosToMeasure([{ ...fresh, check: clean() }], side, 'browser')
    ).toEqual([])
  })
})
