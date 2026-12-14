// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { checkToTag, type CheckRow } from './store'
import { cropSafe } from './tags'

const row = (over: Partial<CheckRow>): CheckRow => ({
  url: 'https://cdn.shopify.com/s/files/1/jar.jpg',
  status: 'done',
  attempts: 1,
  checked_by: 'model',
  has_text: false,
  text_coverage: 0,
  photo_type: 'product',
  has_badges_or_arrows: false,
  has_watermark: false,
  kind: null,
  people: null,
  plain_background: null,
  crop_safe: null,
  width: null,
  height: null,
  about: null,
  product_id: null,
  source: null,
  position: 0,
  ...over
})
const catalog = new Map([['https://cdn.shopify.com/s/files/1/jar.jpg', 'p1']])

describe('the one photo check as the designer reads it (PHOTO-TAG-002)', () => {
  it('keeps an older popup check usable, but never croppable until its design look', () => {
    const tag = checkToTag(row({}), catalog, false)
    expect(tag).toMatchObject({
      state: 'tagged',
      kind: 'packshot',
      text_amount: 'none',
      product_id: 'p1',
      source: 'catalog'
    })
    expect(cropSafe(tag)).toBe(false)
  })

  it('uses the design details once the photo had its look', () => {
    const tag = checkToTag(
      row({
        kind: 'lifestyle',
        people: true,
        plain_background: false,
        crop_safe: true,
        width: 1600,
        height: 900
      }),
      catalog,
      false
    )
    expect(tag).toMatchObject({ kind: 'lifestyle', people: true, width: 1600 })
    expect(cropSafe(tag)).toBe(true)
  })

  it('maps words, badges and watermarks to text on the photo', () => {
    expect(
      checkToTag(
        row({ has_text: true, text_coverage: 0.3, photo_type: 'infographic' }),
        catalog,
        false
      )
    ).toMatchObject({
      text_amount: 'large',
      kind: 'infographic'
    })
    expect(
      checkToTag(row({ has_watermark: true }), catalog, false).text_amount
    ).toBe('small')
  })

  it('never uses a sample answer in production, and says what is waiting or failed', () => {
    expect(
      checkToTag(row({ checked_by: 'sample' }), catalog, false).state
    ).toBe('queued')
    expect(checkToTag(row({ checked_by: 'sample' }), catalog, true).state).toBe(
      'tagged'
    )
    expect(checkToTag(row({ status: 'checking' }), catalog, false).state).toBe(
      'tagging'
    )
    expect(
      checkToTag(row({ status: 'failed', attempts: 4 }), catalog, false).state
    ).toBe('failed')
    expect(
      checkToTag(row({ status: 'failed', attempts: 2 }), catalog, false).state
    ).toBe('queued')
  })
})
