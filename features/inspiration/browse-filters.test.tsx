import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BrowseFilters } from './browse-filters'
const mocks = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))
afterEach(cleanup)
beforeEach(() => mocks.push.mockReset())
const brands = [{ domain: 'cedar.example', name: 'Cedar', emails: 12 }]
it('submits a URL-backed search, retains source/format/brand and resets pagination', async () => {
  const user = userEvent.setup()
  render(
    <BrowseFilters
      selection={{
        source: 'niche',
        show: 'text',
        brand: 'cedar.example',
        shown: 48
      }}
      brands={brands}
    />
  )
  await user.type(screen.getByRole('searchbox'), '  gift & care  ')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  expect(mocks.push).toHaveBeenCalledWith(
    '/inspiration?source=niche&show=text&brand=cedar.example&q=gift+%26+care',
    { scroll: false }
  )
})
it('applies a brand immediately and keeps the current search words', async () => {
  const user = userEvent.setup()
  render(
    <BrowseFilters
      selection={{
        source: 'competitors',
        show: 'all',
        brand: null,
        q: 'new collection'
      }}
      brands={brands}
    />
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Brand' }),
    'cedar.example'
  )
  expect(mocks.push).toHaveBeenCalledWith(
    '/inspiration?brand=cedar.example&q=new+collection',
    { scroll: false }
  )
})
it('restores the visible search when navigation supplies a new selection, including an empty query', () => {
  const { rerender } = render(
    <BrowseFilters
      selection={{ source: 'niche', show: 'all', brand: null, q: 'sale' }}
      brands={brands}
    />
  )
  expect(screen.getByRole('searchbox')).toHaveValue('sale')
  rerender(
    <BrowseFilters
      selection={{ source: 'niche', show: 'all', brand: null }}
      brands={brands}
    />
  )
  expect(screen.getByRole('searchbox')).toHaveValue('')
})
