// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { galleryAddress, galleryPhotos, readGallery } from './gallery'

describe('product galleries', () => {
  it('asks a Shopify product page for its gallery', () => {
    expect(galleryAddress('https://shop.example/products/balm?variant=1')).toBe(
      'https://shop.example/products/balm.json'
    )
    expect(galleryAddress('https://shop.example/collections/all')).toBeNull()
    expect(galleryAddress('http://shop.example/products/balm')).toBeNull()
  })

  it('keeps email-safe photos in order, at most ten', () => {
    const images = [
      { src: '//cdn.shopify.com/s/files/1/a.jpg?v=1' },
      { src: 'https://cdn.shopify.com/s/files/1/b.webp' },
      { src: 'https://cdn.shopify.com/s/files/1/a.jpg?v=1' },
      ...Array.from({ length: 12 }, (_, i) => ({
        src: `https://cdn.shopify.com/s/files/1/c${i}.png`
      }))
    ]
    const photos = galleryPhotos({ product: { images } })
    expect(photos[0]).toBe('https://cdn.shopify.com/s/files/1/a.jpg?v=1')
    expect(photos).not.toContain('https://cdn.shopify.com/s/files/1/b.webp')
    expect(photos).toHaveLength(10)
    expect(galleryPhotos({ nope: true })).toEqual([])
  })

  it('gives no gallery when the page does not answer', async () => {
    const fetcher = {
      fetch: vi.fn(async () => ({
        ok: false as const,
        failure: 'broken' as const
      }))
    }
    expect(
      await readGallery('https://shop.example/products/balm', { fetcher })
    ).toEqual([])
    const ok = {
      fetch: vi.fn(async () => ({
        ok: true as const,
        bytes: new TextEncoder().encode(
          JSON.stringify({
            product: { images: [{ src: 'https://cdn.shopify.com/x.jpg' }] }
          })
        )
      }))
    }
    expect(
      await readGallery('https://shop.example/products/balm', { fetcher: ok })
    ).toEqual(['https://cdn.shopify.com/x.jpg'])
  })
})
