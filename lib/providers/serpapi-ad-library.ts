/**
 * The live Ad Library through SerpApi (ADS-READ-001): the brand's active
 * Meta ads, as the public Ad Library shows them, in every country.
 *
 * Off until the owner sets `AD_LIBRARY_SOURCE=serpapi` and
 * `SERPAPI_API_KEY` (a paid service, the owner's choice); until then a real
 * brand's ads stay `not_set_up`. Read only: it never writes anywhere and
 * never logs the key (it travels only in the request to serpapi.com).
 *
 * One read asks twice at once (the brand's domain, then its name, as
 * keywords), and once more for the brand's own page when there is time:
 * `ownAds` then keeps only that page's ads. Three searches at most.
 */
import {
  ownPage,
  type AdLibrary,
  type AdLibraryAnswer,
  type AdMedia,
  type AdQuery,
  type LibraryAd
} from './ad-library'

export const serpApiEndpoint = 'https://serpapi.com/search.json'

/**
 * Time limits, inside the worker's 10 s wait for the library: each search
 * at most `searchMs`, the whole read at most `readWithinMs`, and the page
 * search only starts with at least `minPageSearchMs` left.
 */
export const searchMs = 4_500
export const readWithinMs = 8_500
export const minPageSearchMs = 2_000

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

type Failure = Extract<AdLibraryAnswer, { ok: false }>['code']

type Search =
  | { ok: true; ads: LibraryAd[] }
  | { ok: false; code: Failure; retryAfterSeconds?: number }

const text = (v: unknown) => (typeof v === 'string' ? v : '')
const texts = (...vs: unknown[]) => vs.map(text).filter(Boolean)

/** An ad's link: Facebook's redirect unwrapped, http lifted to https. */
export function adLink(raw: unknown): string | null {
  const link = text(raw).trim()
  if (!link) return null
  try {
    let url = new URL(link)
    if (/^l[m]?\.facebook\.com$/i.test(url.hostname)) {
      const inner = url.searchParams.get('u')
      if (!inner) return null
      url = new URL(inner)
    }
    if (url.protocol === 'http:') url.protocol = 'https:'
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function adMedia(format: unknown): AdMedia {
  const f = text(format).toLowerCase()
  if (f === 'image') return 'image'
  if (f === 'video') return 'video'
  if (f === 'carousel' || f === 'dpa' || f === 'dco') return 'carousel'
  return 'unknown'
}

const day = /^\d{4}-\d{2}-\d{2}$/

/** One SerpApi ad as the Ad Library port reads it; null when unusable. */
export function fromSerpApi(raw: unknown): LibraryAd | null {
  if (!raw || typeof raw !== 'object') return null
  const ad = raw as Record<string, unknown>
  const id = text(ad.ad_archive_id) || String(ad.ad_archive_id ?? '')
  const pageId = text(ad.page_id) || String(ad.page_id ?? '')
  if (!/^[0-9]+$/.test(id) || !/^[0-9]+$/.test(pageId)) return null
  const cards = (Array.isArray(ad.cards) ? ad.cards : []).filter(
    (c): c is Record<string, unknown> => !!c && typeof c === 'object'
  )
  const start = text(ad.start_date)
  const platforms = Array.isArray(ad.publisher_platforms)
    ? ad.publisher_platforms.map((p) => text(p).toLowerCase()).filter(Boolean)
    : []
  return {
    id,
    pageId,
    pageName: text(ad.page_name),
    startedAt: day.test(start)
      ? `${start}T00:00:00.000Z`
      : new Date(0).toISOString(),
    // The search asks for active ads only: an ad is ended only when it says so.
    active: ad.is_active !== false,
    texts: texts(ad.body, ...cards.map((c) => c.body)),
    titles: texts(ad.title, ...cards.map((c) => c.title)),
    descriptions: texts(
      ad.link_description,
      ...cards.map((c) => c.link_description)
    ),
    linkUrl: adLink(ad.link) ?? adLink(cards[0]?.link),
    platforms,
    media: adMedia(ad.display_format)
  }
}

const noResults = /hasn.?t returned any results/i

/** One search, answered as ads or why there are none. */
async function search(
  params: Record<string, string>,
  apiKey: string,
  fetchFn: Fetch,
  signal?: AbortSignal
): Promise<Search> {
  const url = new URL(serpApiEndpoint)
  url.search = new URLSearchParams({
    engine: 'meta_ad_library',
    country: 'ALL',
    active_status: 'active',
    ...params,
    api_key: apiKey
  }).toString()
  let res: Response
  try {
    res = await fetchFn(url.href, {
      signal,
      headers: { accept: 'application/json' },
      cache: 'no-store'
    })
  } catch {
    return { ok: false, code: 'unavailable' }
  }
  let body: Record<string, unknown> | null = null
  try {
    body = (await res.json()) as Record<string, unknown>
  } catch {
    body = null
  }
  const error = text(body?.error)
  if (error && noResults.test(error)) return { ok: true, ads: [] }
  if (res.status === 429) {
    const after = Number(res.headers.get('retry-after'))
    return Number.isFinite(after) && after > 0
      ? { ok: false, code: 'rate_limited', retryAfterSeconds: after }
      : { ok: false, code: 'rate_limited' }
  }
  if (res.status === 401 || res.status === 403)
    return { ok: false, code: 'refused' }
  if (!res.ok || !body || error) return { ok: false, code: 'unavailable' }
  const ads = (Array.isArray(body.ads) ? body.ads : [])
    .map(fromSerpApi)
    .filter((ad): ad is LibraryAd => !!ad)
  return { ok: true, ads }
}

/** The failure a read reports when no search answered (worst first). */
const worst = (codes: Failure[]): Failure =>
  (['refused', 'rate_limited', 'unavailable'] as const).find((c) =>
    codes.includes(c)
  ) ?? 'unavailable'

export function serpApiAdLibrary(options: {
  apiKey: string
  fetch?: Fetch
  now?: () => number
}): AdLibrary {
  const fetchFn = options.fetch ?? ((i, init) => fetch(i, init))
  const now = options.now ?? Date.now
  return {
    live: true,
    async activeAds({ brandName, domain, signal }: AdQuery) {
      const started = now()
      const timed = (params: Record<string, string>, ms: number) => {
        const limit = limited(signal, ms)
        return search(params, options.apiKey, fetchFn, limit.signal).finally(
          limit.done
        )
      }
      const asks = [domain, brandName.trim()]
        .filter(
          (q, i, all) =>
            q.length >= 3 &&
            all.findIndex((o) => o.toLowerCase() === q.toLowerCase()) === i
        )
        .map((q) => timed({ q }, searchMs))
      if (!asks.length) return { ok: true, ads: [] }
      const answers = await Promise.all(asks)
      const found = answers.flatMap((a) => (a.ok ? a.ads : []))
      const failed = answers.filter((a) => !a.ok)
      // The brand's own page, searched by its id, finds its ads that do not
      // mention the domain or the name, while the read has time left.
      const page = ownPage(found, domain, brandName)
      const left = readWithinMs - (now() - started)
      const more =
        page && left >= minPageSearchMs && !signal?.aborted
          ? await timed({ page_id: page }, Math.min(searchMs, left))
          : null
      if (more?.ok) found.push(...more.ads)
      // A search that failed could have held the brand's ads: never answer
      // "no ads" or part of them then, unless its own page answered in full.
      if (failed.length && !more?.ok)
        return failure([...failed, ...(more ? [more] : [])])
      return { ok: true, ads: found }
    }
  }
}

/** Why a read found nothing usable: the worst failure, with its wait. */
function failure(answers: Search[]): AdLibraryAnswer {
  const failed = answers.filter(
    (a): a is Extract<Search, { ok: false }> => !a.ok
  )
  const code = worst(failed.map((a) => a.code))
  const retry = failed.find(
    (a) => a.code === code && a.retryAfterSeconds
  )?.retryAfterSeconds
  return retry
    ? { ok: false, code, retryAfterSeconds: retry }
    : { ok: false, code }
}

/** The caller's signal, also aborted after `ms`; `done` clears the timer. */
function limited(signal: AbortSignal | undefined, ms: number) {
  const abort = new AbortController()
  const stop = () => abort.abort()
  const timer = setTimeout(stop, Math.max(0, ms))
  if (signal?.aborted) abort.abort()
  else signal?.addEventListener('abort', stop, { once: true })
  return {
    signal: abort.signal,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
}

/**
 * The live library the environment names: SerpApi when
 * `AD_LIBRARY_SOURCE` is exactly `serpapi` and a key is set; else null.
 */
export function liveAdLibraryFrom(
  env: Record<string, string | undefined>,
  fetchFn?: Fetch
): AdLibrary | null {
  const key = env.SERPAPI_API_KEY?.trim()
  if (env.AD_LIBRARY_SOURCE !== 'serpapi' || !key) return null
  return serpApiAdLibrary({ apiKey: key, fetch: fetchFn })
}
