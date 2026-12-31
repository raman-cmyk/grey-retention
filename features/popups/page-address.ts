import { cleanOrigin } from './content'
import { safeLinkUrl } from './slots'

/**
 * POP-EDIT-001: addresses the owner types in the Rules part. Pasted links,
 * a missing slash or a missing https are put right when he leaves the field;
 * what cannot be put right is said there, never first when he saves.
 */

/** As many as a popup can keep of each. */
export const maxAddresses = 20
const longestPath = 200

/** Always off, whatever he types (the storefront refuses them as well). */
export const alwaysOff = ['/checkout*', '/cart*', '/account*'] as const
const usual = alwaysOff.join('\n')

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

const cleaned = (text: string, clean: (line: string) => string) =>
  [...new Set(lines(text).map(clean))].join('\n')

/** The pages he chose himself, without the ones that are always off. */
export function ownHidden(text: string): string {
  if (text === usual) return ''
  if (text.startsWith(`${usual}\n`)) return text.slice(usual.length + 1)
  return text
    .split('\n')
    .filter((l) => !(alwaysOff as readonly string[]).includes(l.trim()))
    .join('\n')
}

/** Everything to save: always off first, then his own. */
export const withAlwaysOff = (own: string) => (own ? `${usual}\n${own}` : usual)

/** "shop.com/a/b", but not "/a/b" or "a/b". */
const startsWithHost = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?\//i

function cleanPath(line: string): string {
  const full = /^https?:\/\//i.test(line)
    ? line
    : startsWithHost.test(line)
      ? `https://${line}`
      : null
  try {
    const { pathname } = full
      ? new URL(full)
      : new URL(`/${line.replace(/^\/+/, '')}`, 'https://store.example')
    return pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname
  } catch {
    return line
  }
}

/** Page paths, one per line, the way the storefront compares them. */
export const cleanPages = (text: string) => cleaned(text, cleanPath)

/** Pages where a popup never shows, so choosing only them shows nothing. */
const neverShown =
  /^\/(?:cart|checkouts?|account|orders)(?:\/|\*|$)|\/checkouts?\//i

/** What is wrong with these pages, or null. */
export function pagesProblem(
  text: string,
  kind: 'show' | 'hide'
): string | null {
  const paths = lines(text).map(cleanPath)
  const most = kind === 'show' ? maxAddresses : maxAddresses - alwaysOff.length
  if (paths.length > most) return `${most} pages at most.`
  for (const path of paths) {
    if (path.length > longestPath) return 'One of these pages is too long.'
    const sign = /[^A-Za-z0-9/_\-.*%~]/.exec(path)
    if (sign) return `Use * instead of ${sign[0]} in ${path}`
    if (kind === 'show' && neverShown.test(path))
      return `It never shows on ${path}`
  }
  return null
}

function cleanWebsite(line: string): string {
  const address = /^https?:\/\//i.test(line) ? line : `https://${line}`
  try {
    const { hostname, host, protocol } = new URL(address)
    const local = hostname === 'localhost' || hostname === '127.0.0.1'
    if (!local && !hostname.includes('.')) return line
    return local ? `${protocol}//${host}` : `https://${host}`
  } catch {
    return line
  }
}

/** Websites, one per line: https added, the page after it dropped. */
export const cleanWebsites = (text: string) => cleaned(text, cleanWebsite)

export function websitesProblem(text: string): string | null {
  const sites = lines(text).map(cleanWebsite)
  if (sites.length > maxAddresses) return `${maxAddresses} websites at most.`
  const wrong = sites.find((s) => !cleanOrigin(s))
  return wrong ? `${wrong.slice(0, 60)} is not a website address.` : null
}

/** One link: a website's page, or a page of the store itself. */
export function cleanLink(value: string): string {
  const v = value.trim()
  if (!v || v.startsWith('/')) return v
  if (/^https?:\/\//i.test(v)) return v.replace(/^http:/i, 'https:')
  return startsWithHost.test(v) ? `https://${v}` : `/${v}`
}

export const linkProblem = (value: string) =>
  value.trim() && !safeLinkUrl(cleanLink(value))
    ? 'Use a link like https://yourstore.com/privacy'
    : null

/** A Klaviyo list ID, also out of a pasted Klaviyo link; null when neither. */
export function listIdFrom(text: string): string | null {
  const v = text.trim()
  const id = /\/lists?\/([A-Za-z0-9_-]+)/.exec(v)?.[1] ?? v
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null
}
