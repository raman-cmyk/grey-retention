// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { newGalleryPhotos } from './galleries'

describe('product gallery photos (PHOTO-TAG-002)', () => {
  it('queues only new, email-safe photos, never the catalog photo again at another size', () => {
    const photos = newGalleryPhotos(
      [
        'https://cdn.shopify.com/s/files/1/jar_800x.jpg?v=2',
        'https://cdn.shopify.com/s/files/1/jar-back.jpg',
        'https://cdn.shopify.com/s/files/1/jar-side.webp',
        'https://cdn.shopify.com/s/files/1/known.jpg',
        'https://cdn.shopify.com/s/files/1/jar-back.jpg?width=400'
      ],
      new Set(['cdn.shopify.com/s/files/1/known.jpg']),
      'https://cdn.shopify.com/s/files/1/jar.jpg'
    )
    expect(photos).toEqual([
      { url: 'https://cdn.shopify.com/s/files/1/jar-back.jpg', position: 1 }
    ])
  })
})
