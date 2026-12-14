import { homeUrl, siteHosts } from './fetch-hosts'
import type { ReadPage } from './pages'

export type PrivacyPolicyLink = {
  url: string
  page: string
  label: string
}

/** A policy URL is always an address the store supplied, never a guessed route. */
export const maxPrivacyUrl = 500

/**
 * An HTTPS destination on this store's own site. Rechecked when a saved
 * source is used, so changing the store's website cannot reuse its old link.
 */
export function storePolicyUrl(
  address: unknown,
  domain: string,
  base?: string
): string | null {
  if (
    typeof address !== 'string' ||
    !address ||
    address.length > maxPrivacyUrl ||
    /[\s\\<>"'\u0000-\u001f\u007f]/.test(address) ||
    /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(address) ||
    address.startsWith('#') ||
    !homeUrl(domain) ||
    /^[0-9.]+$/.test(domain)
  )
    return null
  try {
    const url = base ? new URL(address, base) : new URL(address)
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !siteHosts(domain).has(url.hostname)
    )
      return null
    url.hash = ''
    return url.href.length <= maxPrivacyUrl ? url.href : null
  } catch {
    return null
  }
}

const policyWords = /\bprivacy(?:\s+(?:policy|notice|statement))?\b/i
const policyPath =
  /(?:^|\/)(?:privacy(?:[-_](?:policy|notice|statement))?|datenschutz)(?:\/|$)/i
const preferenceWords =
  /do[\s_-]*not[\s_-]*(?:sell|share)|(?:privacy|cookie)[\s_/-]*(?:choices?|preferences?|settings|cent(?:er|re)|requests?)|cookie[\s_-]*(?:policy|notice)|opt[\s_-]*out/i

/** Whether a captured source URL itself names a privacy policy. */
export function isPrivacyPolicyUrl(url: string): boolean {
  try {
    const { pathname } = new URL(url)
    return policyPath.test(pathname) && !preferenceWords.test(pathname)
  } catch {
    return false
  }
}

/**
 * Finds the visible privacy-policy link in a page already fetched by
 * onboarding. No network call or model is needed. A policy labelled by the
 * store wins over a path-only match; privacy choices and cookie controls do
 * not become the policy link.
 */
export function privacyPolicyFromPage(
  page: Pick<ReadPage, 'url' | 'links'>,
  domain: string
): PrivacyPolicyLink | null {
  const source = storePolicyUrl(page.url, domain)
  if (!source) return null
  let picked: (PrivacyPolicyLink & { score: number }) | null = null
  for (const link of page.links) {
    const url = storePolicyUrl(link.href, domain, source)
    if (!url) continue
    const label = link.text.replace(/\s+/g, ' ').trim().slice(0, 80)
    const path = new URL(url).pathname
    if (preferenceWords.test(`${label} ${path}`)) continue
    const named = policyWords.test(label)
    const policy = isPrivacyPolicyUrl(url)
    // A footer's placeholder "Privacy" pointing at the current page is
    // not evidence of a policy. A query-based policy route is supported.
    if ((!named && !policy) || (url === source && !policy)) continue
    const score = /\bprivacy\s+(?:policy|notice|statement)\b/i.test(label)
      ? 3
      : named
        ? 2
        : 1
    if (!picked || score > picked.score)
      picked = { url, page: source, label: label || 'Privacy policy', score }
  }
  if (!picked) return null
  const { url, page: sourcePage, label } = picked
  return { url, page: sourcePage, label }
}
