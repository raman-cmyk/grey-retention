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
    '/inspiration?source=competitors&brand=cedar.example&q=new+collection',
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

it('keeps a newly chosen brand visible while the navigation is pending and restores it on Back', async () => {
  const user = userEvent.setup()
  const selection = {
    source: 'niche' as const,
    show: 'design' as const,
    brand: null
  }
  const { rerender } = render(
    <BrowseFilters selection={selection} brands={brands} />
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Brand' }),
    'cedar.example'
  )
  expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveValue(
    'cedar.example'
  )
  expect(mocks.push).toHaveBeenCalledWith(
    '/inspiration?source=niche&show=design&brand=cedar.example',
    { scroll: false }
  )
  rerender(
    <BrowseFilters
      selection={{ ...selection, brand: 'cedar.example' }}
      brands={brands}
    />
  )
  rerender(<BrowseFilters selection={selection} brands={brands} />)
  expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveValue('')
})

it('clears the brand immediately while keeping the typed search and collection', async () => {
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
  await user.type(screen.getByRole('searchbox'), 'gift ideas')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Brand' }), '')
  expect(mocks.push).toHaveBeenCalledWith(
    '/inspiration?source=niche&show=text&q=gift+ideas',
    { scroll: false }
  )
  expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveValue('')
})

it('does not retain a pending brand choice when the customer switches collections', async () => {
  const user = userEvent.setup()
  const selection = {
    source: 'niche' as const,
    show: 'all' as const,
    brand: null
  }
  const { rerender } = render(
    <BrowseFilters selection={selection} brands={brands} />
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Brand' }),
    'cedar.example'
  )
  expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveValue(
    'cedar.example'
  )
  rerender(
    <BrowseFilters
      selection={{ ...selection, source: 'picks' }}
      brands={brands}
    />
  )
  expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveValue('')
})
it('applies an email type immediately, keeping brand and search', async () => {
  const user = userEvent.setup()
  render(
    <BrowseFilters
      selection={{
        source: 'niche',
        show: 'design',
        brand: 'cedar.example',
        q: 'gift'
      }}
      brands={brands}
      types={[
        { type: 'sale', name: 'Sale', emails: 3 },
        { type: 'welcome', name: 'Welcome', emails: 1 }
      ]}
    />
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Email type' }),
    'sale'
  )
  expect(mocks.push).toHaveBeenCalledWith(
    '/inspiration?source=niche&show=design&brand=cedar.example&type=sale&q=gift',
    { scroll: false }
  )
})
it('hides the email type filter while no email is labelled', () => {
  render(
    <BrowseFilters
      selection={{ source: 'competitors', show: 'all', brand: null }}
      brands={brands}
    />
  )
  expect(screen.queryByRole('combobox', { name: 'Email type' })).toBeNull()
})
