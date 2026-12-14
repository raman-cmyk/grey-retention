// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  library: vi.fn(),
  catalog: vi.fn(),
  tags: vi.fn()
}))
vi.mock('@/features/brand/onboarding/photo-library', () => ({
  readPhotoLibrary: m.library
}))
vi.mock('@/features/brand/onboarding/catalog/read', () => ({
  listCatalog: m.catalog
}))
vi.mock('./store', async (original) => ({
  ...(await original<typeof import('./store')>()),
  readPhotoTags: m.tags
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import { photosToQueue, tagResults, taggingAddress } from './run'

describe('photo tagging run', () => {
  it('asks Shopify for a smaller photo, and leaves other hosts alone', () => {
    expect(taggingAddress('https://cdn.shopify.com/s/files/1/a.jpg?v=2')).toBe(
      'https://cdn.shopify.com/s/files/1/a.jpg?v=2&width=1000'
    )
    expect(taggingAddress('https://shop.example/cdn/shop/files/a.jpg')).toBe(
      'https://shop.example/cdn/shop/files/a.jpg?width=1000'
    )
    expect(taggingAddress('https://images.example/a.jpg')).toBe(
      'https://images.example/a.jpg'
    )
  })

  it('records each answer, a failed download, and a missing answer as a model failure', () => {
    const picture = {
      ok: true as const,
      image: { mediaType: 'image/jpeg' as const, base64: 'eA==' },
      width: 800,
      height: 600
    }
    const results = tagResults(
      [
        { id: 'a', picture },
        { id: 'b', picture: { ok: false, failure: 'too_large' } },
        { id: 'c', picture }
      ],
      [
        { id: 'a', index: 0 },
        { id: 'c', index: 1 }
      ],
      {
        photos: [
          {
            index: 0,
            kind: 'infographic',
            text: 'large',
            people: false,
            plain_background: true,
            crop_safe: false,
            about: 'A jar with labels'
          }
        ]
      },
      'gemini-3.5-flash-lite'
    )
    expect(results).toEqual([
      { id: 'b', failure: 'too_large' },
      {
        id: 'a',
        kind: 'infographic',
        text: 'large',
        people: false,
        plain: true,
        crop_safe: false,
        width: 800,
        height: 600,
        about: 'A jar with labels',
        model: 'gemini-3.5-flash-lite'
      },
      { id: 'c', failure: 'model_failed' }
    ])
  })
})

describe('finding photos to tag', () => {
  const product = (id: string) => ({
    id,
    url: `https://shop.example/products/${id}`,
    image: `https://cdn.shopify.com/${id}.jpg`,
    hiddenReason: null
  })
  it('reads each product gallery once, queues its catalog photo with it, and leaves the rest for a later pass', async () => {
    m.catalog.mockResolvedValue([product('a'), product('b')])
    m.library.mockResolvedValue([
      {
        url: 'https://cdn.shopify.com/a.jpg',
        productId: 'a',
        source: 'catalog'
      },
      {
        url: 'https://cdn.shopify.com/room.jpg',
        productId: null,
        source: 'site'
      }
    ])
    m.tags.mockResolvedValue([])
    const read = vi.fn(async () => [
      'https://cdn.shopify.com/a_800x.jpg',
      'https://cdn.shopify.com/a-back.jpg'
    ])
    const gallery = { left: 1, until: Date.now() + 10_000, read }
    const photos = await photosToQueue({} as SupabaseClient, 't1', gallery)
    expect(read).toHaveBeenCalledOnce()
    expect(photos.map((p) => [p.url, p.source])).toEqual([
      ['https://cdn.shopify.com/a.jpg', 'catalog'],
      ['https://cdn.shopify.com/a-back.jpg', 'gallery'],
      ['https://cdn.shopify.com/room.jpg', 'site']
    ])
    expect(gallery.left).toBe(0)
  })
})
