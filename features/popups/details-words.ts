import type { PopupContent } from './content'

/** POP-UX-201: a popup's settings in a few plain words. */

type Display = Pick<PopupContent, 'display'>

/** "Every page but checkout", "3 pages only". */
export function whereWords({ display }: Display): string {
  if (display.include.length)
    return display.include.length === 1
      ? `Only on ${display.include[0]}`
      : `Only on ${display.include.length} pages`
  // Never on cart, checkout or account pages: the storefront script refuses them.
  const usual = ['/checkout*', '/cart*', '/account*']
  const extra = display.exclude.filter((p) => !usual.includes(p))
  return extra.length
    ? `Every page but checkout and ${extra.length} more`
    : 'Every page but checkout'
}

/** "After 8 seconds". */
export function whenWords({ display }: Display): string {
  if (display.teaser && display.teaserTiming === 'before')
    return 'When they tap the small button'
  return display.delaySeconds === 0
    ? 'Right away'
    : `After ${display.delaySeconds} ${display.delaySeconds === 1 ? 'second' : 'seconds'}`
}

/** "once every 14 days", for people who close it. */
export function againWords({ display }: Display): string {
  if (display.dismissDays === 0) return 'every visit'
  return display.dismissDays === 1
    ? 'once a day'
    : `once every ${display.dismissDays} days`
}
