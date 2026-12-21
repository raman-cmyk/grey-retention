// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  curatedSelection,
  filterCuratedBrands,
  type CuratedBrand
} from './curated-model'
const brand = (id: string, niche: CuratedBrand['niche']): CuratedBrand => ({
  id,
  domain: `${id}.com`,
  name: id,
  captureId: null,
  niche,
  emails: 0,
  lastEmailAt: null
})
describe('curated admin navigation', () => {
  it('defaults unknown views, bounds search/pages and retains meaningful filters', () => {
    expect(
      curatedSelection({ view: 'all-senders', page: '-1', q: ' a ' })
    ).toMatchObject({ view: 'brands', page: 1, search: 'a' })
    expect(
      curatedSelection({
        view: 'emails',
        brand: 'NORTHWIND.COM',
        state: 'removed',
        page: '2'
      })
    ).toMatchObject({
      view: 'emails',
      brand: 'northwind.com',
      emailState: 'removed',
      page: 2
    })
  })
  it('puts missing niches first and filters brands by missing niche and search', () => {
    const rows = [brand('A', 'apparel'), brand('Z', null), brand('B', null)]
    expect(
      filterCuratedBrands(rows, curatedSelection({})).map((b) => b.id)
    ).toEqual(['B', 'Z', 'A'])
    expect(
      filterCuratedBrands(rows, curatedSelection({ niche: 'missing' })).map(
        (b) => b.id
      )
    ).toEqual(['B', 'Z'])
    expect(
      filterCuratedBrands(rows, curatedSelection({ q: 'apparel' })).map(
        (b) => b.id
      )
    ).toEqual(['A'])
  })
})
