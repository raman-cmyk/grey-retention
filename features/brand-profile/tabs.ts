/**
 * Brand is a workspace (UI-BRAND-8, the owner: "one big block is hard to
 * navigate", and never "a hidden page with no back"): a menu that stays on
 * the left, and one part at a time beside it. These are its parts, in the
 * menu's order; `group` is where the menu leaves a little room.
 */
export const brandParts = [
  { key: 'overview', label: 'Overview', group: 0 },
  { key: 'about', label: 'About the brand', group: 1 },
  { key: 'voice', label: 'Voice', group: 1 },
  // BRAND-RULES-001: the owner's own hard rules for every email.
  { key: 'rules', label: 'Do’s and don’ts', group: 1 },
  { key: 'look', label: 'Look', group: 1 },
  { key: 'footer', label: 'Footer', group: 1 },
  { key: 'products', label: 'Products', group: 2 },
  { key: 'photos', label: 'Photos', group: 2 },
  { key: 'offers', label: 'Offers', group: 2 },
  { key: 'angles', label: 'Angles', group: 2 }
] as const
export type BrandPart = (typeof brandParts)[number]['key']

const isPart = (v: string | undefined): v is BrandPart =>
  brandParts.some((p) => p.key === v)

/** The part a `/brand/<part>` address names; null when it names none. */
export function brandPart(value: string | undefined): BrandPart | null {
  return isPart(value) && value !== 'overview' ? value : null
}

/** The part an old `?tab=` address meant ("profile" was Voice). */
export function brandTab(value: string | string[] | undefined): BrandPart {
  const v = Array.isArray(value) ? value[0] : value
  if (v === 'profile') return 'voice'
  if (v === 'images') return 'photos'
  return isPart(v) ? v : 'overview'
}

/**
 * Where each place on the old one-page Brand lives now. A saved link such
 * as `/brand#colors` still opens the right part (see `HashRoute`).
 */
export const anchorPart: Record<string, BrandPart> = {
  voice: 'voice',
  tone: 'voice',
  identity: 'about',
  facts: 'about',
  knows: 'about',
  look: 'look',
  colors: 'look',
  design: 'look',
  guidelines: 'look',
  footer: 'footer',
  socials: 'footer',
  products: 'products',
  images: 'photos',
  offers: 'offers'
}

/** A part of Brand, at one of its cards when `anchor` names it. */
export function brandTabHref(part: BrandPart, anchor?: string) {
  return `/brand${part === 'overview' ? '' : `/${part}`}${anchor ? `#${anchor}` : ''}`
}

/** A card of Brand already open to edit. */
export const editSectionHref = (section: 'identity' | 'tone') =>
  `/brand/${section === 'identity' ? 'about' : 'voice'}?edit=${section}#${section}`

/** The part of Brand an in-app address opens; null when it is not Brand's. */
export function partOfHref(href: string): BrandPart | null {
  const [path = '', hash = ''] = href.split('#')
  const [pathname = ''] = path.split('?')
  if (pathname === '/brand') return anchorPart[hash] ?? 'overview'
  const match = /^\/brand\/([a-z]+)$/.exec(pathname)
  return match ? brandPart(match[1]) : null
}
