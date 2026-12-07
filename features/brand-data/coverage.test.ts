import { describe, expect, it } from 'vitest'
import {
  coverage,
  fromBook,
  fromSources,
  type CoverageInput,
  type CoverageItem
} from './coverage'

/**
 * BDI-001: the Brand data checklist says what the assistant has, from
 * saved rows only, says where each found item came from, and never counts
 * an item it cannot collect yet.
 */
const empty: CoverageInput = {
  logo: { onLight: false, onDark: false },
  colors: 0,
  siteFonts: 0,
  kitFonts: 0,
  designTokens: { site: 0, owner: 0 },
  photos: { site: { product: 0, lifestyle: 0 }, catalog: 0 },
  products: { count: 0, bestsellers: 0, live: false },
  maxDiscount: null,
  codes: 0,
  topics: {},
  sources: [],
  owner: { positioning: 'none', voice: 'none' },
  book: null
}

const found = (count: number, ...sources: string[]) => ({ count, sources })

const full: CoverageInput = {
  logo: { onLight: true, onDark: true },
  colors: 3,
  siteFonts: 2,
  kitFonts: 0,
  designTokens: { site: 8, owner: 1 },
  photos: { site: { product: 12, lifestyle: 5 }, catalog: 40 },
  products: { count: 40, bestsellers: 10, live: true },
  maxDiscount: 25,
  codes: 2,
  topics: {
    price_band: found(1, 'catalog'),
    free_shipping: found(1, 'ads'),
    delivery_days: found(1, 'site'),
    returns: found(1, 'site'),
    promotion: found(2, 'ads', 'site'),
    claim: found(4, 'site'),
    audience: found(2, 'site', 'reviews'),
    customer_words: found(6, 'reviews', 'social'),
    founder: found(1, 'site')
  },
  sources: ['ads', 'catalog', 'klaviyo_history', 'reviews', 'site'],
  owner: { positioning: 'approved', voice: 'approved' },
  book: { voice: 3, customersWho: 2 },
  examples: { likes: 2, never: 1 },
  guidelines: { files: 1 },
  design: {
    prefs: { style: 'pictures', photos: 'framed', textEmails: 'auto' },
    saved: true
  }
}

const items = (input: CoverageInput, name?: string) =>
  Object.fromEntries(
    coverage(input, name)
      .groups.flatMap((g) => g.items)
      .map((i) => [i.key, i])
  ) as Record<string, CoverageItem>

describe('coverage', () => {
  it('finds nothing for a brand nobody has read yet', () => {
    const c = coverage(empty)
    expect(c.found).toBe(0)
    expect(c.total).toBeGreaterThan(20)
    const all = c.groups.flatMap((g) => g.items)
    expect(all.every((i) => i.state === 'missing' || i.state === 'later')).toBe(
      true
    )
  })

  it('counts only what can be collected today', () => {
    const c = coverage(full)
    const all = c.groups.flatMap((g) => g.items)
    const later = all.filter((i) => i.state === 'later')
    expect(c.total).toBe(all.length - later.length)
    // Offers seen and reasons to buy read are only part of what is needed.
    // An uploaded guidelines file not read yet is only part (BDI-004b).
    expect(all.filter((i) => i.state === 'partial').map((i) => i.key)).toEqual([
      'guidelines',
      'promotions',
      'claims'
    ])
    expect(c.found).toBe(c.total - 3)
    expect(later.map((i) => i.key)).toEqual(
      expect.arrayContaining(['cutouts', 'bundles', 'socials', 'ad_account'])
    )
    // Later items name no plan phase and offer no button.
    for (const i of later) {
      expect(i.detail).toMatch(/^GROS will collect this later: /)
      expect(i.fix).toBeNull()
    }
  })

  it('says where each found item came from, from its own sources', () => {
    const i = items(full)
    expect(i.logo).toMatchObject({
      state: 'found',
      detail: 'From your website, with a version for dark backgrounds',
      fix: null
    })
    expect(i.shipping!.detail).toBe('From your website and ads')
    expect(i.customer_words!.detail).toBe(
      'From your reviews and social profiles'
    )
    expect(i.who_buys!.detail).toBe('From your website and reviews')
    expect(i.photos!.detail).toBe(
      '12 product photos and 5 lifestyle photos from your website, 40 product pictures from your Klaviyo catalog'
    )
    expect(i.products!.detail).toBe('40 products from your Klaviyo catalog')
    expect(i.max_discount!.detail).toBe('25% (your limit)')
    expect(i.codes!.detail).toBe('2 active codes')
  })

  it('points the owner to where he fills a missing item', () => {
    const i = items(empty)
    expect(i.max_discount).toMatchObject({
      state: 'missing',
      fix: { href: '/settings', label: 'Open Settings' }
    })
    expect(i.products!.fix).toEqual({
      href: '/settings#klaviyo',
      label: 'Connect Klaviyo'
    })
    expect(i.positioning!.fix).toEqual({
      href: '/brand#identity',
      label: 'Edit'
    })
    expect(i.voice!.fix).toEqual({ href: '/brand#tone', label: 'Edit' })
    expect(i.site!.fix).toEqual({ href: '/brand#identity', label: 'Edit' })
  })

  it('never counts the sample catalog as found', () => {
    const i = items({
      ...empty,
      products: { count: 4, bestsellers: 2, live: false }
    })
    expect(i.products).toMatchObject({
      state: 'partial',
      detail: 'Only 4 sample products: connect Klaviyo for your real catalog'
    })
    expect(i.bestsellers).toMatchObject({
      state: 'partial',
      detail: 'From sample data only'
    })
  })

  it('counts the owner’s words only once he approved them', () => {
    const i = items({
      ...empty,
      owner: { positioning: 'draft', voice: 'none' },
      book: { voice: 2, customersWho: 0 }
    })
    expect(i.positioning).toMatchObject({
      state: 'partial',
      detail: 'Written: approve your brand so GROS uses it',
      fix: { href: '/brand#version', label: 'Approve' }
    })
    expect(i.voice).toMatchObject({
      state: 'partial',
      detail: 'Read from your sources; add your own words'
    })
  })

  it('keeps partial apart from found', () => {
    const i = items({
      ...empty,
      colors: 1,
      photos: { site: { product: 3, lifestyle: 0 }, catalog: 0 }
    })
    expect(i.colors!.state).toBe('partial')
    expect(i.photos!.state).toBe('partial')
  })

  it('uses the assistant’s own name', () => {
    const i = items(empty, 'Ava')
    expect(i.codes!.detail).toBe('No real codes yet: Ava never makes one up')
    expect(i.cutouts!.detail).toMatch(/^Ava will collect this later/)
  })
})

describe('fromSources', () => {
  it('names each source once, in a fixed order', () => {
    expect(fromSources([])).toBe('')
    expect(fromSources(['site'])).toBe('From your website')
    expect(fromSources(['reviews', 'site', 'ads', 'site'])).toBe(
      'From your website, ads and reviews'
    )
  })
})

describe('fromBook', () => {
  it('reads an older or partial book defensively', () => {
    expect(fromBook(null)).toBeNull()
    expect(fromBook('text')).toBeNull()
    expect(fromBook({})).toEqual({
      lines: { voice: 0, customersWho: 0 },
      owner: { positioning: false, voice: false },
      tokens: { site: 0, owner: 0 }
    })
  })

  it('counts the lines and the design tokens by source', () => {
    expect(
      fromBook({
        owner: { positioning: 'Calm candles', voice: ' ' },
        observed: {
          voice: ['Warm', '', 3],
          customers: { who: ['Gift buyers'] }
        },
        design: {
          unit: { value: 4, source: 'site' },
          radius: { value: 8, source: 'owner' },
          body: { value: 16, source: 'default' }
        }
      })
    ).toEqual({
      lines: { voice: 1, customersWho: 1 },
      owner: { positioning: true, voice: false },
      tokens: { site: 1, owner: 1 }
    })
  })
})

describe('example emails (BDI-002)', () => {
  it('is found with both kinds, partial with one, missing with none', () => {
    expect(
      items({ ...empty, examples: { likes: 2, never: 1 } }).examples
    ).toMatchObject({
      state: 'found',
      detail: '2 you like, 1 never again',
      fix: null
    })
    expect(
      items({ ...empty, examples: { likes: 2, never: 0 } }).examples
    ).toMatchObject({
      state: 'partial',
      detail: '2 you like; mark one you never want again too',
      fix: { href: '/brand#examples', label: 'Add' }
    })
    expect(
      items({ ...empty, examples: { likes: 0, never: 0 } }).examples
    ).toMatchObject({
      state: 'missing',
      fix: { href: '/brand#examples', label: 'Add' }
    })
    expect(items({ ...empty, examples: null }).examples).toMatchObject({
      state: 'missing',
      detail: 'Could not be read just now'
    })
  })
})

describe('design preferences (BDI-003)', () => {
  it('is found once saved, with the choices in words', () => {
    expect(
      items({
        ...empty,
        design: {
          prefs: { style: 'words', photos: 'full', textEmails: 'never' },
          saved: true
        }
      }).design_preferences
    ).toMatchObject({
      state: 'found',
      detail: 'Words first, main photo edge to edge, no text emails',
      fix: null
    })
    expect(
      items({
        ...empty,
        design: {
          prefs: { style: 'auto', photos: 'auto', textEmails: 'auto' },
          saved: true
        }
      }).design_preferences
    ).toMatchObject({ state: 'found', detail: 'Saved: GROS chooses' })
  })

  it('is missing until saved, with Choose, and says when it could not be read', () => {
    expect(
      items({
        ...empty,
        design: {
          prefs: { style: 'auto', photos: 'auto', textEmails: 'auto' },
          saved: false
        }
      }).design_preferences
    ).toMatchObject({
      state: 'missing',
      fix: { href: '/brand#design', label: 'Choose' }
    })
    expect(items({ ...empty, design: null }).design_preferences).toMatchObject({
      state: 'missing',
      detail: 'Could not be read just now'
    })
  })
})

describe('brand guidelines file (BDI-004, BDI-004b)', () => {
  it('is only some until it is read, and missing with a place to upload', () => {
    expect(items({ ...empty, guidelines: { files: 1 } }).guidelines).toEqual({
      key: 'guidelines',
      label: 'Brand guidelines file',
      state: 'partial',
      detail: '1 file uploaded: not read by GROS yet',
      fix: null
    })
    expect(
      items({ ...empty, guidelines: { files: 2, waiting: true } }).guidelines
        ?.detail
    ).toBe('2 files uploaded: GROS is reading them')
    expect(
      items({ ...empty, guidelines: { files: 2, read: true } }).guidelines
    ).toMatchObject({ state: 'found', detail: '2 files read by GROS' })
    expect(
      items({ ...empty, guidelines: { files: 0 } }).guidelines
    ).toMatchObject({
      state: 'missing',
      detail:
        'Not uploaded yet: add the PDF your designer made, if you have one',
      fix: { href: '/brand#guidelines', label: 'Upload' }
    })
    expect(items({ ...empty, guidelines: null }).guidelines).toMatchObject({
      state: 'missing',
      detail: 'Could not be read just now',
      fix: null
    })
  })
})
