import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  catalogLabelsSchema,
  emptyCatalogLabels,
  storedCatalogLabelsSchema,
  type CatalogLabels
} from './contracts'
import {
  anyWordQuery,
  queryWords,
  rankCatalog,
  recommendScore
} from './recommend'

const profile = (over: Partial<CatalogLabels>): CatalogLabels =>
  catalogLabelsSchema.parse({ ...emptyCatalogLabels, ...over })

const skincareDrop = profile({
  industry: 'skincare',
  nicheTags: ['skincare', 'natural skincare', 'tallow skincare'],
  niche: 'tallow skincare',
  productTypes: ['face balm'],
  emailType: 'product_drop',
  sequenceRole: 'teaser',
  headline: 'Something new is coming tomorrow',
  useWhen: ['a skincare brand teasing a new product drop'],
  designQuality: 4,
  confidence: 0.9
})
const skincareWelcome = profile({
  industry: 'skincare',
  nicheTags: ['skincare', 'tallow skincare'],
  niche: 'tallow skincare',
  emailType: 'welcome',
  sendType: 'flow',
  sequenceRole: 'first_touch',
  designQuality: 5,
  confidence: 0.9
})
const cameraDrop = profile({
  industry: 'electronics',
  nicheTags: ['electronics', 'digital cameras'],
  niche: 'digital cameras',
  emailType: 'product_drop',
  sequenceRole: 'launch',
  designQuality: 5,
  confidence: 0.9
})
const skincareDropWeak = profile({ ...skincareDrop, designQuality: 2 })

describe('email recommendations', () => {
  it('puts a skincare product drop above a skincare welcome and a camera drop', () => {
    const ranked = rankCatalog(
      [
        { id: 'welcome', labels: skincareWelcome },
        { id: 'camera', labels: cameraDrop },
        { id: 'drop', labels: skincareDrop },
        { id: 'unlabelled', labels: null }
      ],
      'skincare brand product drop'
    ).map(({ row }) => row.id)
    expect(ranked).toEqual(['drop', 'welcome', 'camera', 'unlabelled'])
  })

  it('says why an email matches', () => {
    const { reasons } = recommendScore(
      skincareDrop,
      'skincare product drop teaser'
    )
    expect(reasons).toEqual(
      expect.arrayContaining(['niche: tallow skincare', 'type: product drop'])
    )
  })

  it('breaks equal matches by design quality', () => {
    expect(recommendScore(skincareDrop, 'skincare drop').score).toBeGreaterThan(
      recommendScore(skincareDropWeak, 'skincare drop').score
    )
  })

  it('finds candidates with any word or its shop-talk meaning', () => {
    expect(queryWords('Show me a skincare product DROP for BFCM')).toEqual([
      'skincare',
      'product',
      'drop',
      'bfcm'
    ])
    expect(queryWords('-- & skincare')).toEqual(['skincare'])
    const query = anyWordQuery(queryWords('skincare drop bfcm'))
    expect(query.split(' | ')).toEqual(
      expect.arrayContaining(['skincare', 'drop', 'product', 'black', 'friday'])
    )
  })
})

describe('the stored profile', () => {
  it('drops unknown words and falls back instead of failing', () => {
    const labels = catalogLabelsSchema.parse({
      ...emptyCatalogLabels,
      emailType: 'mega_launch',
      mechanics: ['Countdown', 'hologram', 'quiz', 'quiz'],
      sections: ['hero_image', 'carousel', 'footer'],
      palette: ['#FFAA00', 'red', '#123456'],
      nicheTags: ['Skincare', ' Tallow Skincare ']
    })
    expect(labels).toMatchObject({
      emailType: 'other',
      mechanics: ['countdown', 'quiz'],
      sections: ['hero_image', 'footer'],
      palette: ['#ffaa00', '#123456'],
      nicheTags: ['skincare', 'tallow skincare']
    })
  })

  it('cuts an over-long note instead of failing the profile', () => {
    const labels = catalogLabelsSchema.parse({
      ...emptyCatalogLabels,
      qualityNote: 'x'.repeat(260),
      summary: ` ${'y'.repeat(450)} `
    })
    expect(labels.qualityNote).toHaveLength(200)
    expect(labels.summary).toHaveLength(400)
  })

  it('takes the season from a named occasion', () => {
    const season = (value: string, occasion: string) =>
      storedCatalogLabelsSchema.parse({
        ...emptyCatalogLabels,
        season: value,
        occasion
      }).season
    expect(season('mothers_day', "Father's Day gift guide")).toBe('fathers_day')
    expect(season('autumn', 'Halloween sale')).toBe('halloween')
    expect(season('summer', 'first weekend of summer')).toBe('summer')
  })

  it('still reads labels saved by the first version', () => {
    const old = storedCatalogLabelsSchema.parse({
      brand: 'Example',
      industry: 'skincare',
      niche: 'barrier repair',
      emailType: 'collection',
      angle: 'product_benefit',
      offerType: 'none',
      season: 'summer',
      summary: 'A collection of balms.',
      keywords: ['balm'],
      confidence: 0.9
    })
    expect(old).toMatchObject({
      niche: 'barrier repair',
      nicheTags: [],
      sequenceRole: 'unknown',
      designQuality: 3
    })
  })

  it('keeps product drop only when the email announces a release', () => {
    const type = (over: Record<string, unknown>) =>
      storedCatalogLabelsSchema.parse({ ...emptyCatalogLabels, ...over })
        .emailType
    expect(
      type({
        emailType: 'product_drop',
        announcesRelease: true,
        secondType: 'sale'
      })
    ).toBe('product_drop')
    expect(
      type({
        emailType: 'product_drop',
        announcesRelease: false,
        secondType: 'education'
      })
    ).toBe('education')
    expect(
      type({
        emailType: 'launch',
        announcesRelease: false,
        secondType: 'product_drop'
      })
    ).toBe('other')
    expect(
      type({
        emailType: 'sale',
        announcesRelease: false,
        secondType: 'bestsellers'
      })
    ).toBe('sale')
    // Labels saved before the check existed are kept as they are.
    expect(type({ emailType: 'product_drop', secondType: 'other' })).toBe(
      'product_drop'
    )
  })

  it('marks copy briefs and reads older labels as finished designs', () => {
    expect(
      storedCatalogLabelsSchema.parse({
        ...emptyCatalogLabels,
        isCopyBrief: true
      }).isCopyBrief
    ).toBe(true)
    const older: Record<string, unknown> = { ...emptyCatalogLabels }
    delete older.isCopyBrief
    expect(storedCatalogLabelsSchema.parse(older).isCopyBrief).toBe(false)
  })
})
