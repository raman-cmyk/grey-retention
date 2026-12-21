import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { OfferInventory } from './offer-inventory'
import { brandOfferInventory } from './offers'

afterEach(cleanup)
it('filters all collected offers, preserves terms and exposes evidence', () => {
  const inventory = brandOfferInventory(
    [
      {
        source: 'site',
        topic: 'promotion',
        statement: 'Free shipping over $75 in the US.',
        evidence: {
          url: 'https://store.example/shipping',
          quote: 'Free shipping over $75 in the US.'
        }
      },
      {
        source: 'ads',
        topic: 'promotion',
        statement: 'Free tote with every order.'
      },
      {
        source: 'site',
        topic: 'promotion',
        statement: 'Subscribe and save 15% off.'
      }
    ],
    null
  )
  render(<OfferInventory inventory={inventory} />)
  const table = screen.getByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(4)
  fireEvent.change(screen.getByRole('combobox', { name: 'Offer type' }), {
    target: { value: 'Free shipping' }
  })
  expect(within(table).getAllByRole('row')).toHaveLength(2)
  expect(table).toHaveTextContent('Free shipping over $75 in the US.')
  expect(screen.getByRole('link', { name: 'Website' })).toHaveAttribute(
    'href',
    'https://store.example/shipping'
  )
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search offers' }), {
    target: { value: 'nonexistent' }
  })
  expect(screen.getByText('No offers match your search.')).toBeVisible()
  expect(screen.queryByText('Leading offer:')).toBeNull()
})
