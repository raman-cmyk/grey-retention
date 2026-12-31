import { minConfidence } from '@/features/onboarding/brand-facts'
import type { BrandOfferInventory } from './offers'
import type { PhotoCheck } from '@/features/photo-tags/tags'
import type { CatalogPhotoLabel } from '@/features/photo-tags/labels'

/**
 * UI-BRAND-4: everything GROS knows about the brand, in the owner's words,
 * for the Brand page. Pure: the reads are in `./known-read`. Nothing here
 * is made up: every line is a saved finding's own statement, every product
 * a saved Klaviyo product, every picture a saved address.
 */

export type KnownProduct = {
  id: string
  title: string
  url: string
  image: string | null
  /** In the store currency, e.g. "$89.00". */
  price: string
  sold30: number
  sold90: number
  /** 1 for the best seller; null when it did not sell in 90 days. */
  rank: number | null
  /** Units in stock; null when the store does not say. */
  stock: number | null
  newArrival: boolean
  /** Why no email features it (no photo, a duplicate…), or null. */
  hiddenReason: string | null
  /** The owner pushed it first: new emails lead with it (UI-BRAND-9). */
  pushedFirst?: boolean
}

export type KnownImage = {
  url: string
  /** What it shows, in the page's or the product's own words. */
  alt: string | null
  photoLabel?: CatalogPhotoLabel
  photoCheckFailed?: boolean
  /** UI-BRAND-11: the owner hid it; no email or popup uses it. */
  hidden?: boolean
}

export type KnownFact = { topic: string; statement: string; source: string }

export type KnownCode = {
  code: string
  percent: number
  expiresAt: string | null
}

export type Known = {
  logo: {
    onLight: string | null
    onDark: string | null
    /** The one in use is the owner's own upload (UI-BRAND-6). */
    ownLight?: boolean
    ownDark?: boolean
  }
  colors: string[]
  /** UI-BRAND-12: the color he picked as the main one; null: none yet. */
  mainColor?: string | null
  /** UI-BRAND-12: colors GROS found on his current website, best guess first. */
  siteColors?: string[]
  /** The version of the colors shown, for a safe save; 0: none saved yet. */
  colorsRevision?: number
  fonts: { family: string; use: string }[]
  /** The fonts he may choose from, and his choice (null: his website's). */
  fontChoice?: {
    families: string[]
    heading: string | null
    body: string | null
  } | null
  /** null: the products were never read. `store`: they came from Shopify. */
  catalog: { live: boolean; store?: boolean; syncedAt: string } | null
  products: KnownProduct[]
  images: {
    own?: KnownImage[]
    product: KnownImage[]
    lifestyle: KnownImage[]
    customer: KnownImage[]
  }
  /**
   * IMG-CUT-001: products cut out of their photos by the app's own worker
   * (see-through PNGs), and how many photos still wait or gave none.
   */
  cutouts: { images: KnownImage[]; waiting: number; failed: number }
  facts: KnownFact[]
  /** The owner's biggest discount in percent; null when not set. */
  maxDiscount: number | null
  codes: KnownCode[]
  offerInventory?: BrandOfferInventory
  /**
   * PHOTO-TAG-001: the kinds of photo GROS found and what is missing;
   * null when the tags could not be read.
   */
  photoCheck?: PhotoCheck | null
  /** Parts that could not be read just now, in words. */
  unread: string[]
}

export const emptyKnown: Known = {
  logo: { onLight: null, onDark: null },
  colors: [],
  fonts: [],
  catalog: null,
  products: [],
  images: { product: [], lifestyle: [], customer: [] },
  cutouts: { images: [], waiting: 0, failed: 0 },
  facts: [],
  maxDiscount: null,
  codes: [],
  unread: []
}

export type FindingRow = {
  source: string
  topic: string
  statement: string
  pass: string
  confidence: number | string
}

/**
 * The findings that count, by the Brand book's own rules (as the checklist
 * counts them): sure enough, and never a sample finding for a real brand.
 */
export function countedRows<T extends Omit<FindingRow, 'statement'>>(
  rows: readonly T[],
  { catalogLive, synthetic }: { catalogLive: boolean; synthetic: boolean }
): T[] {
  const live = catalogLive || rows.some((f) => f.pass !== 'sample')
  return rows.filter(
    (f) =>
      Number(f.confidence) >= minConfidence &&
      !(f.pass === 'sample' && (live || !synthetic))
  )
}

/** The findings the page shows: those that count, each statement once. */
export function shownFacts(
  rows: readonly FindingRow[],
  rules: { catalogLive: boolean; synthetic: boolean }
): KnownFact[] {
  const seen = new Set<string>()
  const out: KnownFact[] = []
  for (const f of countedRows(rows, rules)) {
    const statement = f.statement.trim()
    const key = `${f.topic}:${statement.toLowerCase()}`
    if (!statement || seen.has(key)) continue
    seen.add(key)
    out.push({ topic: f.topic, statement, source: f.source })
  }
  return out
}

/** The page's groups of facts, in reading order. */
export const factGroups = [
  { key: 'sell', label: 'What you sell', topics: ['offering', 'price_band'] },
  { key: 'claims', label: 'Selling points', topics: ['claim', 'guarantee'] },
  { key: 'voice', label: 'Voice', topics: ['tone'] },
  {
    key: 'customers',
    label: 'Customers',
    topics: ['audience', 'customer_words', 'objection', 'review_theme']
  },
  {
    key: 'shipping',
    label: 'Shipping and returns',
    topics: ['free_shipping', 'shipping', 'delivery_days', 'returns']
  },
  { key: 'offers', label: 'Offers seen', topics: ['promotion'] },
  {
    key: 'worked',
    label: 'What worked before',
    topics: ['performance', 'angle', 'creative']
  },
  { key: 'reviews', label: 'Reviews', topics: ['quotable_review'] },
  { key: 'founder', label: 'Founder', topics: ['founder'] }
] as const
export type FactGroupKey = (typeof factGroups)[number]['key']

const sourceNames: Record<string, string> = {
  site: 'Website',
  catalog: 'Product catalog',
  klaviyo_history: 'Past emails',
  ads: 'Ads',
  reviews: 'Reviews',
  social: 'Social profiles',
  guidelines: 'Guidelines'
}
export const sourceName = (source: string) => sourceNames[source] ?? source

export type FactGroup = {
  key: FactGroupKey
  label: string
  facts: KnownFact[]
}

/** Every group, empty ones too (the page says what is still missing). */
export function groupedFacts(facts: readonly KnownFact[]): FactGroup[] {
  return factGroups.map((g) => ({
    key: g.key,
    label: g.label,
    facts: facts.filter((f) =>
      (g.topics as readonly string[]).includes(f.topic)
    )
  }))
}

/**
 * The catalog in two parts: products that sold in the last 90 days, best
 * first, and the ones that did not (so GROS pushes winners only).
 */
export function splitProducts(products: readonly KnownProduct[]) {
  const byTitle = (a: KnownProduct, b: KnownProduct) =>
    a.title.localeCompare(b.title)
  // What the owner pushed first leads, whatever it sold (UI-BRAND-9).
  const leads = (p: KnownProduct) => !!p.pushedFirst
  const winners = products
    .filter((p) => leads(p) || p.sold90 > 0)
    .sort(
      (a, b) =>
        Number(leads(b)) - Number(leads(a)) ||
        b.sold90 - a.sold90 ||
        b.sold30 - a.sold30 ||
        byTitle(a, b)
    )
  const quiet = products.filter((p) => !leads(p) && p.sold90 <= 0).sort(byTitle)
  return { winners, quiet }
}

/** Every image once, in the order given. */
export function allImages(known: Known): KnownImage[] {
  const seen = new Set<string>()
  return [
    ...(known.images.own ?? []),
    ...known.images.product,
    ...known.images.lifestyle,
    ...known.images.customer
  ].filter((i) => !seen.has(i.url) && seen.add(i.url))
}
