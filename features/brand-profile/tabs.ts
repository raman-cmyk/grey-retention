/**
 * The Brand page is ONE page (`/brand`, UI-BRAND-7, the owner: never a
 * separate page). These are its parts, in reading order: the links at the
 * top scroll to them, and every old `?tab=` address lands on its part.
 */
export const brandTabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'voice', label: 'Voice' },
  { key: 'look', label: 'Look' },
  { key: 'products', label: 'Products' },
  { key: 'images', label: 'Images' },
  { key: 'offers', label: 'Offers' },
  { key: 'needs', label: 'What GROS needs' }
] as const
export type BrandTab = (typeof brandTabs)[number]['key']

/** The part an old `?tab=` address meant ("profile" was Voice). */
export function brandTab(value: string | string[] | undefined): BrandTab {
  const v = Array.isArray(value) ? value[0] : value
  if (v === 'profile') return 'voice'
  return brandTabs.find((t) => t.key === v)?.key ?? 'overview'
}

/** Voice with one card already open to edit. */
export const editSectionHref = (section: 'identity' | 'tone') =>
  `/brand?edit=${section}#${section}`

/** A part of the one Brand page, at one of its cards when `anchor` names it. */
export function brandTabHref(tab: BrandTab, anchor?: string) {
  const at = anchor ?? (tab === 'overview' ? '' : tab)
  return `/brand${at ? `#${at}` : ''}`
}
