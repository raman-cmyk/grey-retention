import 'server-only'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import {
  liveSiteFetcher,
  maxPageBytes,
  siteFetchOptions,
  type SiteFetcher,
  type SitePageResult
} from '@/features/brand/onboarding/site/fetch'
import {
  bareDomain,
  homeUrl
} from '@/features/brand/onboarding/site/fetch-hosts'
import { readPage } from '@/features/brand/onboarding/site/pages'
import {
  privacyPolicyFromPage,
  storePolicyUrl
} from '@/features/brand/onboarding/site/privacy'

/** A fallback read must not hold the popup editor open behind a slow store. */
export const privacyDiscoveryTimeoutMs = 3_000
export const privacyDiscoveryTtlMs = 60 * 60 * 1_000
export const privacyDiscoveryMissTtlMs = 5 * 60 * 1_000
export const maxPrivacyDiscoveryEntries = 200

type PageFetcher = Pick<SiteFetcher, 'fetch'>
type Dependencies = {
  fetcherFor?: (domain: string) => PageFetcher
  now?: () => number
}
type Entry = { until: number; result: Promise<string | null> }

/** Keep the established HTTPS, public DNS, redirect and HTML guards. */
function boundedSiteFetcher(domain: string): PageFetcher {
  const http = createImageFetcher(siteFetchOptions(domain))
  return liveSiteFetcher(domain, {
    fetch: (url, limits) =>
      http.fetch(url, {
        maxBytes: limits.maxBytes,
        timeoutMs: Math.min(limits.timeoutMs, privacyDiscoveryTimeoutMs)
      })
  })
}

async function readWithinDeadline(
  fetcher: PageFetcher,
  url: string
): Promise<SitePageResult | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.resolve().then(() => fetcher.fetch(url)),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), privacyDiscoveryTimeoutMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

const syntheticDomain = (domain: string) =>
  /(?:^|\.)(?:example|test|invalid|localhost|local|internal)$/.test(domain) ||
  /(?:^|\.)example\.(?:com|org|net)$/.test(domain)

/**
 * Discover one public footer link for an already-onboarded store whose
 * saved sources have none. Only its current homepage is read; the policy
 * destination is never guessed or fetched. No AI, job or database write.
 * The bounded process cache stores just URL/null, coalesces parallel reads
 * and briefly caches failures so a missing policy cannot cause a fetch on
 * every editor render. A separate factory keeps tests off the network.
 */
export function createPrivacyDiscovery(deps: Dependencies = {}) {
  const now = deps.now ?? Date.now
  const fetcherFor = deps.fetcherFor ?? boundedSiteFetcher
  const cache = new Map<string, Entry>()
  const discover = async (domain: string, url: string) => {
    try {
      const page = await readWithinDeadline(fetcherFor(domain), url)
      if (!page?.ok || page.html.length > maxPageBytes) return null
      return (
        privacyPolicyFromPage(readPage(page.html, page.url, 'home'), domain)
          ?.url ?? null
      )
    } catch {
      return null
    }
  }
  return async (currentDomain: string): Promise<string | null> => {
    const domain = bareDomain(currentDomain)
    const url = homeUrl(domain)
    if (!url || syntheticDomain(domain) || !storePolicyUrl(url, domain))
      return null
    const saved = cache.get(domain)
    if (saved && saved.until > now()) return saved.result
    cache.delete(domain)
    // Keep memory bounded even when many different stores have no policy.
    for (const [key, entry] of cache)
      if (entry.until <= now()) cache.delete(key)
    while (cache.size >= maxPrivacyDiscoveryEntries)
      cache.delete(cache.keys().next().value!)
    const entry: Entry = { until: Infinity, result: Promise.resolve(null) }
    entry.result = discover(domain, url).then((policy) => {
      entry.until =
        now() + (policy ? privacyDiscoveryTtlMs : privacyDiscoveryMissTtlMs)
      return policy
    })
    cache.set(domain, entry)
    return entry.result
  }
}

export const discoverPrivacyUrl = createPrivacyDiscovery()
