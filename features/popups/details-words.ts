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

const after = (seconds: number) =>
  seconds === 0
    ? 'Right away'
    : `After ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`

/** Automatic never opens sooner than this (`./loader`), whatever is saved. */
export const automaticFrom = { computer: 10, phone: 8 } as const

/**
 * "After 8 seconds". The small button never holds the popup back: it opens
 * by itself then, tapped or not.
 */
export function whenWords({ display }: Display): string {
  if (display.mode === 'manual') return after(display.delaySeconds)
  const computer = Math.max(display.delaySeconds, automaticFrom.computer)
  const phone = Math.max(display.delaySeconds, automaticFrom.phone)
  if (display.devices === 'mobile') return after(phone)
  return display.devices === 'desktop' || phone === computer
    ? after(computer)
    : `${after(computer)}, ${phone} on phones`
}
