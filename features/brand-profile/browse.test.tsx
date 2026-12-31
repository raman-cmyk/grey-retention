import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./product-actions', () => ({ chooseProduct: vi.fn() }))
vi.mock('./photo-actions', () => ({ hidePhoto: vi.fn() }))
import { foundPhotos, matches, photoGroups } from './browse'
import type { KnownImage, KnownProduct } from './known'
import { PhotoBrowser } from './photo-browser'
import { ProductBrowser } from './product-browser'

afterEach(cleanup)
const product = (id: string, title: string, more: object = {}) =>
  ({
    id,
    title,
    stock: 5,
    hiddenReason: null,
    ...more
  }) as unknown as KnownProduct
const image = (url: string, alt: string, more: object = {}) =>
  ({ url, alt, ...more }) as unknown as KnownImage

describe('search over products and photos (UI-BRAND-12)', () => {
  it('finds every word, in any order, with or without accents', () => {
    expect(matches('brulee creme', 'Crème Brûlée Candle')).toBe(true)
    expect(matches('creme soap', 'Crème Brûlée Candle')).toBe(false)
    expect(matches('', 'Anything')).toBe(true)
  })

  it('filters products and says when nothing matches', async () => {
    render(
      <ProductBrowser
        owner={false}
        products={[
          product('1', 'Linen Shirt'),
          product('2', 'Wool Scarf', { stock: 0 }),
          product('3', 'Linen Dress', { hiddenReason: 'owner_hidden' })
        ]}
      >
        <p>The page as it is</p>
      </ProductBrowser>
    )
    expect(screen.getByText('The page as it is')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /^Sold out/ }))
    expect(screen.queryByText('The page as it is')).toBeNull()
    const table = () => within(screen.getByRole('table'))
    expect(table().getByText('Wool Scarf')).toBeVisible()
    expect(table().queryByText('Linen Shirt')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^All/ }))
    await userEvent.type(screen.getByRole('searchbox'), 'linen')
    expect(table().getAllByText(/^Linen/)).toHaveLength(2)
    await userEvent.type(screen.getByRole('searchbox'), ' hat')
    expect(screen.getByText('Nothing matches “linen hat”.')).toBeVisible()
  })

  const images = {
    own: [],
    product: [image('https://a.co/1.jpg', 'Shirt on white')],
    lifestyle: [
      image('https://a.co/2.jpg', 'Beach walk'),
      image('https://a.co/3.jpg', 'Beach shirt', { hidden: true })
    ],
    customer: []
  } as unknown as Parameters<typeof photoGroups>[0]

  it('keeps photos by kind, hidden or words', () => {
    const groups = photoGroups(images, [])
    expect(groups.map((g) => g.key)).not.toContain('own')
    const urls = (...a: [Parameters<typeof foundPhotos>[1], string]) =>
      foundPhotos(groups, ...a).flatMap((g) => g.images.map((i) => i.url))
    expect(urls('all', 'shirt')).toEqual([
      'https://a.co/1.jpg',
      'https://a.co/3.jpg'
    ])
    expect(urls('lifestyle', '')).toHaveLength(2)
    expect(urls('hidden', '')).toEqual(['https://a.co/3.jpg'])
  })

  it('shows one kind of photo at a time', async () => {
    render(
      <PhotoBrowser
        images={images}
        cutouts={[image('https://a.co/c.png', 'Shirt')]}
        owner={false}
        add={<p>Add</p>}
        check={<p>Check</p>}
        cutoutsPart={<p>All cut-outs</p>}
      />
    )
    expect(screen.getByText('Check')).toBeVisible()
    // Nothing from customers: no filter for them.
    expect(screen.queryByRole('button', { name: /^Customer/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Lifestyle/ }))
    expect(screen.queryByText('Product photos')).toBeNull()
    expect(screen.getByText('Lifestyle photos')).toBeVisible()
    expect(screen.queryByText('All cut-outs')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Cut-outs/ }))
    expect(screen.getByText('All cut-outs')).toBeVisible()
  })
})
