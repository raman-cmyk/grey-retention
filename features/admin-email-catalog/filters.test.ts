import { describe, expect, it } from 'vitest'
import {
  activeCount,
  filterDefs,
  filterParams,
  labelMatch,
  parseFilters,
  qualityValues
} from './filters'
import { catalogLabelsSchema } from './contracts'

describe('email library filters', () => {
  it('reads known values and ignores unknown ones', () => {
    const filters = parseFilters({
      view: 'email-library',
      q: '  skincare drop ',
      niche: 'skincare',
      season: 'halloween',
      mechanic: 'countdown',
      offer: 'free_pizza',
      quality: '9',
      page: '3'
    })
    expect(filters).toEqual({
      q: 'skincare drop',
      origin: null,
      picks: { niche: 'skincare', season: 'halloween', mechanic: 'countdown' },
      quality: null,
      page: 3
    })
  })

  it('matches single fields by value and list fields by inclusion', () => {
    const filters = parseFilters({
      niche: 'skincare',
      type: 'sale',
      season: 'black_friday',
      send: 'flow',
      style: 'minimal',
      mechanic: 'countdown'
    })
    // Niche and type go to the search command, not the containment match.
    expect(labelMatch(filters)).toEqual({
      season: 'black_friday',
      sendType: 'flow',
      visualStyle: ['minimal'],
      mechanics: ['countdown']
    })
    expect(labelMatch(parseFilters({ niche: 'pet' }))).toBeNull()
  })

  it('keeps every filter in page links', () => {
    const filters = parseFilters({ q: 'drop', tone: 'playful', quality: '4' })
    expect(filterParams(filters, 2).toString()).toBe(
      'view=email-library&q=drop&tone=playful&quality=4&page=2'
    )
    expect(activeCount(filters)).toBe(2)
    expect(activeCount(filters, true)).toBe(2)
    expect(activeCount(filters, false)).toBe(0)
  })

  it('reads a known source, keeps it in links and ignores others', () => {
    const filters = parseFilters({ source: 'milled' })
    expect(filters.origin).toBe('milled')
    expect(activeCount(filters)).toBe(1)
    expect(activeCount(filters, true)).toBe(0)
    expect(labelMatch(filters)).toBeNull()
    expect(filterParams(filters).get('source')).toBe('milled')
    expect(parseFilters({ source: 'pinterest' }).origin).toBeNull()
  })

  it('turns a minimum quality into the stored scores that pass', () => {
    expect(qualityValues(4)).toEqual(['4', '5'])
    expect(qualityValues(null)).toBeNull()
  })

  it('only filters on fields the email profile stores', () => {
    const fields = Object.keys(catalogLabelsSchema.shape)
    for (const def of filterDefs) expect(fields).toContain(def.field)
    expect(new Set(filterDefs.map((def) => def.key)).size).toBe(
      filterDefs.length
    )
  })
})
