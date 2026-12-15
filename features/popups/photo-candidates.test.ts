import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { photoLibrary } from '@/features/onboarding/photo-library'
import { toCandidates } from './data'

describe('the library as popup candidates (POP-IMG-102)', () => {
  it('marks add-ons and leaves them out of the best-seller places', () => {
    const library = photoLibrary(
      [
        {
          id: 'p1',
          title: 'Route Package Protection',
          image: 'https://cdn.shopify.com/s/files/route.png',
          hiddenReason: null,
          amount: 2.98,
          bestsellerRank: 1,
          url: 'https://shop.example.com/products/route-package-protection'
        },
        {
          id: 'p2',
          title: 'Linen Shirt',
          image: 'https://cdn.shopify.com/s/files/shirt.jpg',
          hiddenReason: null,
          amount: 89,
          bestsellerRank: 2,
          url: 'https://shop.example.com/products/linen-shirt'
        }
      ],
      []
    )
    const shapes = new Map([
      ['https://cdn.shopify.com/s/files/shirt.jpg', 'photo' as const]
    ])
    const [route, shirt] = toCandidates(library, { done: new Map() }, shapes)
    expect(route).toMatchObject({ addOn: true, bestseller: null })
    expect(route).not.toHaveProperty('shape')
    expect(shirt).toMatchObject({ bestseller: 1, shape: 'photo' })
    expect(shirt).not.toHaveProperty('addOn')
  })
})
