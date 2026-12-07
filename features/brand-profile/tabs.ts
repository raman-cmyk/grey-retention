/**
 * The Brand page's parts (`/brand?tab=…`): one part on screen at a time,
 * so the page stays short. Overview is the page without a `tab`.
 */
export const brandTabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'profile', label: 'Voice and profile' },
  { key: 'look', label: 'Look' },
  { key: 'products', label: 'Products and offers' },
  { key: 'history', label: 'History' }
] as const
export type BrandTab = (typeof brandTabs)[number]['key']

/** The part a `?tab=` value names; Overview for anything else. */
export function brandTab(value: string | string[] | undefined): BrandTab {
  const v = Array.isArray(value) ? value[0] : value
  return brandTabs.find((t) => t.key === v)?.key ?? 'overview'
}

/** A part's address, at one of its cards when `anchor` names it. */
export function brandTabHref(tab: BrandTab, anchor?: string) {
  return `/brand${tab === 'overview' ? '' : `?tab=${tab}`}${anchor ? `#${anchor}` : ''}`
}
