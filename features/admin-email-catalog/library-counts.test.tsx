import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { countCatalog, type CatalogDb } from './data'
import { parseFilters } from './filters'
import { LibraryCounts } from './library-counts'

vi.mock('server-only', () => ({}))
afterEach(cleanup)

const counts = {
  total: 1408,
  brands: 1,
  niches: { unlabelled: 500, pet: 22, skincare: 125 },
  types: { product_drop: 9, sale: 4 },
  origins: { milled: 106, unknown: 2 }
}

describe('LibraryCounts', () => {
  it('shows the total and each group, biggest first, with waiting emails last', () => {
    render(<LibraryCounts counts={counts} filters={parseFilters({})} />)
    expect(screen.getByText('1,408 emails')).toBeTruthy()
    expect(screen.getByText('from 1 brand')).toBeTruthy()
    const niche = screen.getByRole('region', { name: 'Niche' })
    expect(
      [...niche.querySelectorAll('li')].map((row) => row.textContent)
    ).toEqual(['Skincare125', 'Pet22', 'Waiting for labels500'])
    expect(screen.getByRole('link', { name: /Product drop/ })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Source' })).toBeNull()
  })

  it('turns a filter on beside the others, and off when already chosen', () => {
    const filters = parseFilters({ source: 'milled', type: 'sale', page: '3' })
    render(<LibraryCounts counts={counts} filters={filters} />)
    const link = (name: RegExp) =>
      screen.getByRole('link', { name }).getAttribute('href')
    expect(link(/Skincare/)).toBe(
      '/admin/templates?view=email-library&source=milled&niche=skincare&type=sale'
    )
    expect(link(/Sale/)).toBe(
      '/admin/templates?view=email-library&source=milled'
    )
  })
})

describe('countCatalog', () => {
  const db = (rpc: unknown) => ({ rpc }) as unknown as CatalogDb
  it('sends every chosen filter', async () => {
    const rpc = vi.fn(async () => ({ data: counts, error: null }))
    const filters = parseFilters({
      source: 'really_good_emails',
      niche: 'pet',
      season: 'halloween',
      quality: '4'
    })
    expect(await countCatalog(db(rpc), filters)).toEqual(counts)
    expect(rpc).toHaveBeenCalledWith(
      'count_admin_email_catalog',
      expect.objectContaining({
        from_origin: 'really_good_emails',
        industry: 'pet',
        label_match: { season: 'halloween' },
        min_quality: 4
      })
    )
  })
  it('returns null instead of closing the library when counting fails', async () => {
    const filters = parseFilters({})
    const failed = vi.fn(async () => ({ data: null, error: { code: 'X' } }))
    expect(await countCatalog(db(failed), filters)).toBeNull()
    const thrown = vi.fn(async () => Promise.reject(new Error('offline')))
    expect(await countCatalog(db(thrown), filters)).toBeNull()
  })
})
