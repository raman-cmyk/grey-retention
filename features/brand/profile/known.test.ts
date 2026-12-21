import { describe, expect, it } from 'vitest'
import {
  allImages,
  emptyKnown,
  groupedFacts,
  shownFacts,
  splitProducts,
  type KnownProduct
} from './known'

const row = (over: Record<string, unknown> = {}) => ({
  source: 'site',
  topic: 'claim',
  statement: 'Repaired for free.',
  pass: 'model',
  confidence: 0.9,
  ...over
})
const real = { catalogLive: true, synthetic: false }

describe('what the Brand page shows of the findings', () => {
  it('lists a statement once, and never an unsure one', () => {
    expect(
      shownFacts(
        [
          row(),
          row({ statement: ' repaired for free. ', source: 'ads' }),
          row({ statement: 'Maybe vegan.', confidence: 0.3 }),
          row({ statement: '  ' })
        ],
        real
      )
    ).toEqual([
      { topic: 'claim', statement: 'Repaired for free.', source: 'site' }
    ])
  })

  it('never shows a sample finding for a real brand', () => {
    const sample = row({ pass: 'sample', statement: 'Sample claim.' })
    expect(shownFacts([sample], real)).toEqual([])
    expect(
      shownFacts([sample], { catalogLive: false, synthetic: false })
    ).toEqual([])
    // A sample workspace shows its sample findings, until a real one exists.
    expect(
      shownFacts([sample], { catalogLive: false, synthetic: true })
    ).toHaveLength(1)
    expect(
      shownFacts([sample, row()], { catalogLive: false, synthetic: true })
    ).toEqual([
      { topic: 'claim', statement: 'Repaired for free.', source: 'site' }
    ])
  })

  it('groups the facts in reading order, empty groups too', () => {
    const groups = groupedFacts([
      { topic: 'returns', statement: 'Free returns.', source: 'site' },
      { topic: 'tone', statement: 'Plain.', source: 'klaviyo_history' },
      { topic: 'locale', statement: 'Sells in USD.', source: 'site' }
    ])
    expect(groups.map((g) => [g.label, g.facts.length])).toEqual([
      ['What you sell', 0],
      ['Selling points', 0],
      ['Voice', 1],
      ['Customers', 0],
      ['Shipping and returns', 1],
      ['Offers seen', 0],
      ['What worked before', 0],
      ['Reviews', 0],
      ['Founder', 0]
    ])
  })
})

const product = (title: string, sold90: number, sold30 = 0): KnownProduct => ({
  id: title,
  title,
  url: 'https://store.example/p',
  image: null,
  price: '$10.00',
  sold30,
  sold90,
  rank: null,
  stock: null,
  newArrival: false,
  hiddenReason: null
})

describe('the catalog on the Brand page', () => {
  it('puts winners first by units sold, and products with no sales apart', () => {
    const { winners, quiet } = splitProducts([
      product('Zebra mug', 0),
      product('Cap', 40, 5),
      product('Jacket', 400),
      product('Belt', 40, 9),
      product('Apron', 0)
    ])
    expect(winners.map((p) => p.title)).toEqual(['Jacket', 'Belt', 'Cap'])
    expect(quiet.map((p) => p.title)).toEqual(['Apron', 'Zebra mug'])
  })

  it('counts every image', () => {
    const image = (url: string) => ({ url, alt: null })
    expect(
      allImages({
        ...emptyKnown,
        images: {
          product: [image('a')],
          lifestyle: [image('b')],
          customer: [image('c')]
        }
      }).map((i) => i.url)
    ).toEqual(['a', 'b', 'c'])
  })
})
