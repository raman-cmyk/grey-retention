import { designSummary, type DesignView } from './design'
import type { Route } from 'next'

/**
 * BDI-001 (brand data intake, part 1): the Brand data checklist. One list
 * of everything the assistant needs to write a brand's emails well, and
 * for each item whether it has it, has some of it, does not have it yet,
 * or cannot collect it yet (later intake work). Each found item says where
 * it came from, from the sources of the saved findings themselves; each
 * missing one the owner can fill says where.
 *
 * Pure and deterministic: the reads are in `./read`, and they apply the
 * Brand book's own rules first (sample findings never count for a real
 * brand, low-confidence findings never count, the owner's words count only
 * once he approved them). Nothing here is guessed from a default.
 */

export type CoverageState = 'found' | 'partial' | 'missing' | 'later'

export type CoverageGroupKey =
  'look' | 'products' | 'offers' | 'customers' | 'voice' | 'channels' | 'memory'

export type CoverageFix = { href: Route; label: string }

export type CoverageItem = {
  key: string
  label: string
  state: CoverageState
  /** One plain line: what was found and where, or what is missing. */
  detail: string
  /** Where the owner fills it in, when he can today. */
  fix: CoverageFix | null
}

export type CoverageGroup = {
  key: CoverageGroupKey
  label: string
  items: CoverageItem[]
}

export type Coverage = {
  groups: CoverageGroup[]
  /** Items found in full, out of the items that can be collected today. */
  found: number
  /** Items that can be collected today (every state but `later`). */
  total: number
}

/** The owner's own words: approved, written but not approved, or none. */
export type OwnerWords = 'approved' | 'draft' | 'none'

/** Findings of one topic that count, and the sources they came from. */
export type TopicFindings = { count: number; sources: readonly string[] }

/** What the reads saw. Every count is of saved rows, never a guess. */
export type CoverageInput = {
  /** A logo kept from the brand's current website. */
  logo: { onLight: boolean; onDark: boolean }
  /** The brand kit's colors (`#rrggbb`). */
  colors: number
  /** Fonts the Site reader kept from the current website. */
  siteFonts: number
  /** Fonts in the brand kit (pasted by the owner). */
  kitFonts: number
  /** Design tokens in the newest Brand book, by source. */
  designTokens: { site: number; owner: number }
  photos: {
    /** Photos the Site reader kept from the current website. */
    site: { product: number; lifestyle: number }
    /** Product pictures in the real Klaviyo catalog. */
    catalog: number
  }
  /**
   * The Klaviyo catalog's products GROS may feature. `live` false: only
   * the sample catalog was read (a sample workspace).
   */
  products: { count: number; bestsellers: number; live: boolean }
  /** The owner's biggest discount, in percent; null when not set. */
  maxDiscount: number | null
  /** Real discount codes that are active and not expired. */
  codes: number
  /** Findings that count, per topic. */
  topics: Readonly<Record<string, TopicFindings>>
  /** Sources with at least one finding that counts. */
  sources: readonly string[]
  owner: { positioning: OwnerWords; voice: OwnerWords }
  /** Lines the newest Brand book holds from what the readers saw. */
  book: { voice: number; customersWho: number } | null
  /** BDI-002: the emails the owner marked; null when they could not be read. */
  examples?: { likes: number; never: number } | null
  /** BDI-003: the owner's design preferences; null when unreadable, missing before it. */
  design?: Pick<DesignView, 'prefs' | 'saved'> | null
  /**
   * BDI-004: guidelines files uploaded; null when unreadable, missing
   * before it. BDI-004b: `read` once the AI has read them.
   */
  guidelines?: { files: number; read?: boolean; waiting?: boolean } | null
}

const settings: CoverageFix = { href: '/settings', label: 'Open Settings' }
const klaviyo: CoverageFix = {
  href: '/settings#klaviyo',
  label: 'Connect Klaviyo'
}
const assets: CoverageFix = { href: '/brand/assets', label: 'Open assets' }
const identity: CoverageFix = { href: '/brand#identity', label: 'Edit' }
const tone: CoverageFix = { href: '/brand#tone', label: 'Edit' }
const approve: CoverageFix = { href: '/brand#version', label: 'Approve' }
const examples: CoverageFix = { href: '/brand#examples', label: 'Add' }
const designFix: CoverageFix = { href: '/brand#design', label: 'Choose' }
const guidelinesFix: CoverageFix = {
  href: '/brand#guidelines',
  label: 'Upload'
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`

/** Each source in the owner's words. */
const sourceNames: Record<string, string> = {
  site: 'website',
  catalog: 'Klaviyo catalog',
  klaviyo_history: 'past emails',
  ads: 'ads',
  reviews: 'reviews',
  social: 'social profiles',
  guidelines: 'brand guidelines'
}
const sourceOrder = Object.keys(sourceNames)

/** "From your website, reviews and ads". */
export function fromSources(sources: readonly string[]) {
  const names = [...new Set(sources)]
    .sort((a, b) => sourceOrder.indexOf(a) - sourceOrder.indexOf(b))
    .map((s) => sourceNames[s] ?? s)
  if (!names.length) return ''
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `From your ${list}`
}

function topics(input: CoverageInput, ...names: string[]): TopicFindings {
  const found = names.flatMap((n) => input.topics[n] ?? [])
  return {
    count: found.reduce((sum, t) => sum + t.count, 0),
    sources: found.flatMap((t) => t.sources)
  }
}

const has = (input: CoverageInput, source: string) =>
  input.sources.includes(source)

function item(
  key: string,
  label: string,
  state: CoverageState,
  detail: string,
  fix: CoverageFix | null = null
): CoverageItem {
  return { key, label, state, detail, fix: state === 'found' ? null : fix }
}

/** An item read from findings: found with its sources, or not read yet. */
function read(
  key: string,
  label: string,
  found: TopicFindings,
  missing = 'Not found yet'
) {
  return found.count
    ? item(key, label, 'found', fromSources(found.sources))
    : item(key, label, 'missing', missing)
}

function later(key: string, label: string, name: string, what: string) {
  return item(key, label, 'later', `${name} will collect this later: ${what}`)
}

type Words = { name: string }

function look(input: CoverageInput, { name }: Words): CoverageItem[] {
  const { logo, photos } = input
  const tokens = input.designTokens.site + input.designTokens.owner
  const site = photos.site.product + photos.site.lifestyle
  const productPhotos = photos.site.product + photos.catalog
  const photoParts = [
    site
      ? `${count(photos.site.product, 'product photo')} and ${count(photos.site.lifestyle, 'lifestyle photo')} from your website`
      : '',
    photos.catalog
      ? `${count(photos.catalog, 'product picture')} from your Klaviyo catalog`
      : ''
  ].filter(Boolean)
  const tokenSource =
    input.designTokens.owner && input.designTokens.site
      ? 'you and your website'
      : input.designTokens.owner
        ? 'you'
        : 'your website'
  return [
    item(
      'logo',
      'Logo',
      logo.onLight ? 'found' : 'missing',
      logo.onLight
        ? `From your website${logo.onDark ? ', with a version for dark backgrounds' : ''}`
        : 'Not found on your website yet'
    ),
    item(
      'colors',
      'Colors',
      input.colors >= 2 ? 'found' : input.colors === 1 ? 'partial' : 'missing',
      input.colors
        ? `${count(input.colors, 'color')} in your brand kit`
        : 'No brand colors saved yet',
      assets
    ),
    item(
      'fonts',
      'Fonts',
      input.siteFonts || input.kitFonts ? 'found' : 'missing',
      input.siteFonts
        ? `${count(input.siteFonts, 'font')} from your website`
        : input.kitFonts
          ? `${count(input.kitFonts, 'font')} in your brand kit`
          : 'Not found on your website yet',
      assets
    ),
    item(
      'design',
      'Design style',
      tokens >= 4 ? 'found' : tokens ? 'partial' : 'missing',
      tokens
        ? `${count(tokens, 'setting')} for spacing, text sizes, corners and buttons, from ${tokenSource}`
        : `Not read yet: ${name} uses its own spacing and buttons`
    ),
    designPreferences(input, name),
    item(
      'photos',
      'Photos',
      photos.site.lifestyle && productPhotos
        ? 'found'
        : site || photos.catalog
          ? 'partial'
          : 'missing',
      photoParts.length ? photoParts.join(', ') : 'No photos read yet'
    ),
    guidelinesFile(input, name),
    later(
      'cutouts',
      'Product cut-outs',
      name,
      'each product photo on a clear background'
    )
  ]
}

function products(input: CoverageInput, { name }: Words): CoverageItem[] {
  const p = input.products
  const sample = !p.live && p.count > 0
  return [
    item(
      'products',
      'Products',
      p.live && p.count ? 'found' : sample ? 'partial' : 'missing',
      p.live && p.count
        ? `${count(p.count, 'product')} from your Klaviyo catalog`
        : sample
          ? `Only ${count(p.count, 'sample product')}: connect Klaviyo for your real catalog`
          : 'No products yet',
      klaviyo
    ),
    item(
      'bestsellers',
      'Best sellers',
      p.live && p.bestsellers ? 'found' : sample ? 'partial' : 'missing',
      p.live && p.bestsellers
        ? `${count(p.bestsellers, 'best seller')} from your Klaviyo orders`
        : sample
          ? 'From sample data only'
          : 'Needs orders in Klaviyo'
    ),
    read('price_band', 'Price range', topics(input, 'price_band')),
    later(
      'bundles',
      'Bundles',
      name,
      'kits and products often bought together'
    ),
    later(
      'product_details',
      'Product details',
      name,
      'benefits, how to use, questions and proof for each product'
    )
  ]
}

function offers(input: CoverageInput, { name }: Words): CoverageItem[] {
  const promotions = topics(input, 'promotion')
  const claims = topics(input, 'claim')
  return [
    item(
      'max_discount',
      'Biggest discount',
      input.maxDiscount === null ? 'missing' : 'found',
      input.maxDiscount === null
        ? `Not set: ${name} offers no discount until you set it`
        : `${input.maxDiscount}% (your limit)`,
      settings
    ),
    item(
      'codes',
      'Discount codes',
      input.codes ? 'found' : 'missing',
      input.codes
        ? count(input.codes, 'active code')
        : `No real codes yet: ${name} never makes one up`,
      settings
    ),
    promotions.count
      ? item(
          'promotions',
          'Main and side offers',
          'partial',
          `${count(promotions.count, 'offer')} seen. ${fromSources(promotions.sources)}. Full offer rules come later`
        )
      : item(
          'promotions',
          'Main and side offers',
          'missing',
          'No offers seen yet'
        ),
    read(
      'shipping',
      'Shipping',
      topics(input, 'free_shipping', 'delivery_days', 'shipping')
    ),
    read(
      'returns',
      'Returns and guarantee',
      topics(input, 'returns', 'guarantee')
    ),
    claims.count
      ? item(
          'claims',
          'Reasons to buy',
          'partial',
          `${count(claims.count, 'reason')} found. ${fromSources(claims.sources)}. A ranked list with proof comes later`
        )
      : item('claims', 'Reasons to buy', 'missing', 'Not found yet')
  ]
}

function customers(input: CoverageInput, { name }: Words): CoverageItem[] {
  const audience = topics(input, 'audience')
  const said = topics(input, 'customer_words', 'review_theme', 'objection')
  const who = input.book?.customersWho ?? 0
  return [
    audience.count
      ? item('who_buys', 'Who buys', 'found', fromSources(audience.sources))
      : who
        ? item('who_buys', 'Who buys', 'found', 'From your Brand book')
        : item('who_buys', 'Who buys', 'missing', 'Not read yet'),
    read('customer_words', 'What customers say', said, 'No reviews read yet'),
    later(
      'typical_customer',
      'Typical customer',
      name,
      'who buys, why, their worries and their words'
    ),
    later(
      'customer_groups',
      'Customer groups',
      name,
      'first-time, repeat and lapsed buyers, and when they reorder'
    )
  ]
}

function ownerWords(
  key: string,
  label: string,
  state: OwnerWords,
  fix: CoverageFix,
  { name }: Words,
  seen = 0
) {
  if (state === 'approved')
    return item(key, label, 'found', 'In your own words')
  if (state === 'draft')
    return item(
      key,
      label,
      'partial',
      `Written: approve your brand so ${name} uses it`,
      approve
    )
  return seen
    ? item(
        key,
        label,
        'partial',
        'Read from your sources; add your own words',
        fix
      )
    : item(key, label, 'missing', 'Not written yet', fix)
}

function designPreferences(input: CoverageInput, name: string): CoverageItem {
  const d = input.design
  if (d === null)
    return item(
      'design_preferences',
      'Design preferences',
      'missing',
      'Could not be read just now'
    )
  const summary = d?.saved ? designSummary(d.prefs) : ''
  return d?.saved
    ? item(
        'design_preferences',
        'Design preferences',
        'found',
        summary || `Saved: ${name} chooses`,
        designFix
      )
    : item(
        'design_preferences',
        'Design preferences',
        'missing',
        `Not set yet: ${name} decides`,
        designFix
      )
}

/**
 * BDI-004: the guidelines PDF. BDI-004b: it counts in full once the AI
 * has read it; uploaded but unread is only "some".
 */
function guidelinesFile(input: CoverageInput, name: string): CoverageItem {
  const g = input.guidelines
  const label = 'Brand guidelines file'
  if (g === null)
    return item('guidelines', label, 'missing', 'Could not be read just now')
  if (!g?.files)
    return item(
      'guidelines',
      label,
      'missing',
      'Not uploaded yet: add the PDF your designer made, if you have one',
      guidelinesFix
    )
  const files = count(g.files, 'file')
  if (g.read)
    return item('guidelines', label, 'found', `${files} read by ${name}`)
  return item(
    'guidelines',
    label,
    'partial',
    g.waiting
      ? `${files} uploaded: ${name} is reading ${g.files === 1 ? 'it' : 'them'}`
      : `${files} uploaded: not read by ${name} yet`
  )
}

function exampleEmails(input: CoverageInput): CoverageItem {
  const e = input.examples
  if (!e)
    return item(
      'examples',
      'Example emails',
      'missing',
      'Could not be read just now'
    )
  const parts = [
    e.likes ? `${e.likes} you like` : '',
    e.never ? `${e.never} never again` : ''
  ].filter(Boolean)
  return parts.length
    ? item(
        'examples',
        'Example emails',
        e.likes && e.never ? 'found' : 'partial',
        e.likes && e.never
          ? parts.join(', ')
          : `${parts[0]}; mark ${e.likes ? 'one you never want again' : 'one you like'} too`,
        examples
      )
    : item(
        'examples',
        'Example emails',
        'missing',
        'None marked yet: pick emails you like and never want again',
        examples
      )
}

function voice(input: CoverageInput, words: Words): CoverageItem[] {
  return [
    ownerWords(
      'positioning',
      'Positioning',
      input.owner.positioning,
      identity,
      words
    ),
    ownerWords(
      'voice',
      'Brand voice',
      input.owner.voice,
      tone,
      words,
      input.book?.voice ?? 0
    ),
    read('founder', 'Founder story', topics(input, 'founder')),
    exampleEmails(input)
  ]
}

function channels(input: CoverageInput, { name }: Words): CoverageItem[] {
  const source = (
    key: string,
    label: string,
    missing: string,
    fix: CoverageFix | null = null
  ) =>
    item(
      key,
      label,
      has(input, key) ? 'found' : 'missing',
      has(input, key) ? 'Read' : missing,
      fix
    )
  return [
    source('site', 'Website', 'Not read yet', identity),
    source('klaviyo_history', 'Past Klaviyo emails', 'Not read yet', klaviyo),
    source('reviews', 'Reviews', 'Not found yet'),
    source('ads', 'Ads in the Meta Ad Library', 'No public ads found yet'),
    later('socials', 'Social profiles', name, 'Instagram, TikTok and others'),
    later('ad_account', 'Meta ad account', name, 'spend and best ads')
  ]
}

function memory({ name }: Words): CoverageItem[] {
  return [
    later(
      'priorities',
      'Business priorities',
      name,
      'products to push or leave out, and your goal'
    ),
    later(
      'events',
      'Launches and events',
      name,
      'launches, drops, restocks and shipping deadlines'
    ),
    later(
      'sent_and_scheduled',
      'Sent and scheduled emails',
      name,
      'what was sent, what is scheduled and which flows are live'
    ),
    later(
      'performance',
      'What works for you',
      name,
      'results by customer group, product, offer and design'
    )
  ]
}

const groupLabels: Record<CoverageGroupKey, string> = {
  look: 'Look',
  products: 'Products',
  offers: 'Offers and shipping',
  customers: 'Customers',
  voice: 'Voice',
  channels: 'Sources',
  memory: 'Plans and memory'
}

/** The checklist; `name` is the assistant's name (GROS unless white-labelled). */
export function coverage(input: CoverageInput, name = 'GROS'): Coverage {
  const words = { name }
  const lists: Record<CoverageGroupKey, CoverageItem[]> = {
    look: look(input, words),
    products: products(input, words),
    offers: offers(input, words),
    customers: customers(input, words),
    voice: voice(input, words),
    channels: channels(input, words),
    memory: memory(words)
  }
  const groups = (Object.keys(lists) as CoverageGroupKey[]).map((key) => ({
    key,
    label: groupLabels[key],
    items: lists[key]
  }))
  const now = groups.flatMap((g) => g.items).filter((i) => i.state !== 'later')
  return {
    groups,
    found: now.filter((i) => i.state === 'found').length,
    total: now.length
  }
}

type BookContent = {
  owner?: { positioning?: unknown; voice?: unknown } | null
  observed?: { voice?: unknown; customers?: { who?: unknown } }
  design?: Record<string, { source?: unknown } | undefined>
}

const lines = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((v) => typeof v === 'string' && v.trim()).length
    : 0

export const hasWords = (value: unknown) =>
  typeof value === 'string' && !!value.trim()

/** What the newest Brand book adds, read defensively (an older book has less). */
export function fromBook(content: unknown) {
  if (!content || typeof content !== 'object') return null
  const book = content as BookContent
  const tokens = Object.values(book.design ?? {})
  return {
    lines: {
      voice: lines(book.observed?.voice),
      customersWho: lines(book.observed?.customers?.who)
    },
    owner: {
      positioning: hasWords(book.owner?.positioning),
      voice: hasWords(book.owner?.voice)
    },
    tokens: {
      site: tokens.filter((t) => t?.source === 'site').length,
      owner: tokens.filter((t) => t?.source === 'owner').length
    }
  }
}
