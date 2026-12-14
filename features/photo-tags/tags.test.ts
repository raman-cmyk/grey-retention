import { describe, expect, it } from 'vitest'
import { cropSafe, designPhotos, photoCheck, type PhotoTagRow } from './tags'

const row = (over: Partial<PhotoTagRow>): PhotoTagRow => ({
  id: 'id',
  url: 'https://cdn.shop.example/a.jpg',
  url_key: 'cdn.shop.example/a.jpg',
  product_id: null,
  source: 'catalog',
  position: 0,
  state: 'tagged',
  kind: 'packshot',
  text_amount: 'none',
  people: false,
  plain_background: true,
  crop_safe: true,
  width: 1000,
  height: 1000,
  about: 'A jar',
  ...over
})

describe('photo tags', () => {
  it('lets a photo be cropped only when it was looked at, has no words and is crop safe', () => {
    expect(cropSafe(row({}))).toBe(true)
    expect(cropSafe(row({ text_amount: 'small' }))).toBe(false)
    expect(cropSafe(row({ crop_safe: false }))).toBe(false)
    expect(cropSafe(row({ state: 'queued' }))).toBe(false)
  })

  it('gives the designer clean shots first, never logos or banners, and unchecked catalog photos as whole-only', () => {
    const photos = designPhotos(
      [
        row({
          id: '1',
          url: 'https://cdn.shop.example/info.jpg',
          kind: 'infographic',
          text_amount: 'large',
          crop_safe: false,
          product_id: 'p1'
        }),
        row({
          id: '2',
          url: 'https://cdn.shop.example/clean.jpg',
          product_id: 'p1'
        }),
        row({
          id: '3',
          url: 'https://cdn.shop.example/logo.png',
          kind: 'logo'
        }),
        row({
          id: '4',
          url: 'https://cdn.shop.example/banner.jpg',
          kind: 'banner'
        }),
        row({
          id: '5',
          url: 'https://cdn.shop.example/people.jpg',
          kind: 'lifestyle',
          people: true,
          width: 1600,
          height: 900
        })
      ],
      [
        {
          id: 'p1',
          title: 'Tallow balm',
          image: 'https://cdn.shop.example/info.jpg'
        },
        {
          id: 'p2',
          title: 'Lip balm',
          image: 'https://cdn.shop.example/lip.jpg'
        }
      ],
      [
        {
          productId: 'p1',
          url: 'https://cutouts.gros.invalid/p1.png',
          width: 400,
          height: 500
        }
      ]
    )
    expect(photos.map((p) => p.url)).toEqual([
      'https://cdn.shop.example/clean.jpg',
      'https://cdn.shop.example/people.jpg',
      'https://cdn.shop.example/info.jpg',
      'https://cdn.shop.example/lip.jpg',
      'https://cutouts.gros.invalid/p1.png'
    ])
    expect(photos.map((p) => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'C1'])
    expect(photos[0]).toMatchObject({
      crop: 'any',
      product: { title: 'Tallow balm' }
    })
    expect(photos[1]).toMatchObject({ aspect: 1.78, people: true })
    expect(photos[2]).toMatchObject({ crop: 'whole', text: 'large' })
    expect(photos[3]).toMatchObject({ kind: 'not_checked', crop: 'whole' })
    expect(photos[4]).toMatchObject({
      kind: 'cutout',
      crop: 'any',
      background: 'transparent'
    })
  })

  it('says which kinds of photo are missing', () => {
    const check = photoCheck([
      row({}),
      row({ kind: 'infographic', text_amount: 'large', crop_safe: false }),
      row({ state: 'queued', kind: null, text_amount: null }),
      row({ state: 'failed', kind: null, text_amount: null })
    ])
    expect(check).toMatchObject({
      tagged: 2,
      waiting: 1,
      failed: 1,
      withText: 1
    })
    expect(check.missing.map((m) => m.need)).toContain(
      'Lifestyle photos with people'
    )
    expect(check.missing.find((m) => m.need.startsWith('Clean'))).toMatchObject(
      { have: 1, want: 3 }
    )
    expect(photoCheck([row({ state: 'queued' })]).missing).toEqual([])
  })
})
