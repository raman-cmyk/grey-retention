import { describe, expect, it, vi } from 'vitest'
import { ownAds } from './ad-library'
import {
  adLink,
  adMedia,
  fromSerpApi,
  liveAdLibraryFrom,
  readWithinMs,
  serpApiAdLibrary
} from './serpapi-ad-library'

const domain = 'cedarlane.com'

const raw = (n: number, over: Record<string, unknown> = {}) => ({
  ad_archive_id: String(1000 + n),
  is_active: true,
  start_date: `2026-11-0${n}`,
  publisher_platforms: ['FACEBOOK', 'instagram'],
  page_id: '555',
  page_name: 'Cedar Lane',
  display_format: 'IMAGE',
  body: `Ad ${n}: 20% off knitwear.`,
  link: `https://www.${domain}/p/${n}`,
  cards: [],
  ...over
})

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })

/** A fake SerpApi: answers by the search's own q / page_id. */
function serp(answer: (params: URLSearchParams) => Response) {
  const calls: URLSearchParams[] = []
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input)
    calls.push(url.searchParams)
    return answer(url.searchParams)
  })
  return { fetch, calls }
}

describe('one SerpApi ad as the port reads it (fromSerpApi)', () => {
  it('maps texts, cards, dates, platforms and format', () => {
    const ad = fromSerpApi(
      raw(1, {
        display_format: 'CAROUSEL',
        cards: [
          {
            title: 'The Weekend Knit',
            body: 'Soft undyed wool.',
            link_description: '$120',
            link: `https://${domain}/products/weekend-knit`
          }
        ]
      })
    )
    expect(ad).toEqual({
      id: '1001',
      pageId: '555',
      pageName: 'Cedar Lane',
      startedAt: '2026-11-01T00:00:00.000Z',
      active: true,
      texts: ['Ad 1: 20% off knitwear.', 'Soft undyed wool.'],
      titles: ['The Weekend Knit'],
      descriptions: ['$120'],
      linkUrl: `https://www.${domain}/p/1`,
      platforms: ['facebook', 'instagram'],
      media: 'carousel'
    })
  })

  it('drops an ad without a numeric id or page, and keeps a bad date as unknown', () => {
    expect(fromSerpApi(raw(1, { ad_archive_id: 'x' }))).toBeNull()
    expect(fromSerpApi(raw(1, { page_id: null }))).toBeNull()
    expect(fromSerpApi(null)).toBeNull()
    expect(fromSerpApi(raw(1, { start_date: 'soon' }))!.startedAt).toBe(
      new Date(0).toISOString()
    )
    // Numbers as ids are read too.
    expect(
      fromSerpApi(raw(1, { ad_archive_id: 77, page_id: 88 }))
    ).toMatchObject({ id: '77', pageId: '88' })
  })

  it('unwraps Facebook’s redirect, lifts http to https and drops other schemes', () => {
    expect(
      adLink(
        `https://l.facebook.com/l.php?u=${encodeURIComponent(`http://${domain}/x?a=1`)}`
      )
    ).toBe(`https://${domain}/x?a=1`)
    expect(adLink(`http://${domain}/y`)).toBe(`https://${domain}/y`)
    expect(adLink('javascript:alert(1)')).toBeNull()
    expect(adLink('https://l.facebook.com/l.php')).toBeNull()
    expect(adLink('')).toBeNull()
    // The first card's link when the ad has none.
    expect(
      fromSerpApi(
        raw(2, { link: '', cards: [{ link: `https://${domain}/c` }] })
      )!.linkUrl
    ).toBe(`https://${domain}/c`)
  })

  it('reads the formats it knows', () => {
    expect(adMedia('VIDEO')).toBe('video')
    expect(adMedia('image')).toBe('image')
    expect(adMedia('DPA')).toBe('carousel')
    expect(adMedia('TEXT')).toBe('unknown')
    expect(adMedia(undefined)).toBe('unknown')
  })
})

describe('the SerpApi library', () => {
  it('searches the domain and the name at once, then the brand’s own page, active ads in every country', async () => {
    const { fetch, calls } = serp((p) =>
      p.get('page_id')
        ? json({ ads: [raw(3, { body: 'An ad without the domain in it.' })] })
        : p.get('q') === domain
          ? json({ ads: [raw(1), raw(2)] })
          : json({
              ads: [
                raw(4, {
                  page_id: '999',
                  page_name: 'Reseller',
                  link: `https://${domain}/x`
                })
              ]
            })
    )
    const library = serpApiAdLibrary({ apiKey: 'k-secret', fetch })
    const answer = await library.activeAds({ brandName: 'Cedar Lane', domain })
    expect(library.live).toBe(true)
    expect(answer.ok).toBe(true)
    expect(calls.map((c) => c.get('q') ?? `page:${c.get('page_id')}`)).toEqual([
      domain,
      'Cedar Lane',
      'page:555'
    ])
    for (const c of calls) {
      expect(c.get('engine')).toBe('meta_ad_library')
      expect(c.get('country')).toBe('ALL')
      expect(c.get('active_status')).toBe('active')
      expect(c.get('api_key')).toBe('k-secret')
    }
    // ownAds then keeps the brand's own page only (the reseller is left out).
    const kept = ownAds(answer.ok ? answer.ads : [], domain, 'Cedar Lane')
    expect(kept.map((a) => a.id)).toEqual(['1003', '1002', '1001'])
  })

  it('asks once when the name is the domain, and skips the page search without a clear own page', async () => {
    const { fetch, calls } = serp(() => json({ ads: [] }))
    const answer = await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
      brandName: domain,
      domain
    })
    expect(answer).toEqual({ ok: true, ads: [] })
    expect(calls).toHaveLength(1)
  })

  it('skips the page search when the first two took too long', async () => {
    let t = 0
    const { fetch, calls } = serp(() => {
      t += readWithinMs / 2
      return json({ ads: [raw(1)] })
    })
    await serpApiAdLibrary({ apiKey: 'k', fetch, now: () => t }).activeAds({
      brandName: 'Cedar Lane',
      domain
    })
    expect(calls).toHaveLength(2)
  })

  it('answers no ads, not an error, when the library found nothing', async () => {
    const { fetch } = serp(() =>
      json({
        search_metadata: { status: 'Success' },
        error: "Meta Ad Library hasn't returned any results for this query."
      })
    )
    expect(
      await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
        brandName: 'Cedar Lane',
        domain
      })
    ).toEqual({ ok: true, ads: [] })
  })

  it('keeps what was found when one search failed but the brand’s own page answered', async () => {
    const { fetch } = serp((p) =>
      p.get('page_id')
        ? json({ ads: [raw(2)] })
        : p.get('q') === domain
          ? json({ ads: [raw(1)] })
          : json({}, 502)
    )
    const answer = await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
      brandName: 'Cedar Lane',
      domain
    })
    expect(answer.ok && answer.ads.map((a) => a.id).sort()).toEqual([
      '1001',
      '1002'
    ])
  })

  it('fails (to be tried again), never “no ads”, when a search failed and no own page answered', async () => {
    // The domain search is rate limited and the name search finds nothing.
    const { fetch } = serp((p) =>
      p.get('q') === domain
        ? json({ error: 'Out of searches.' }, 429)
        : json({ ads: [] })
    )
    expect(
      await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
        brandName: 'Cedar Lane',
        domain
      })
    ).toEqual({ ok: false, code: 'rate_limited' })
    // The own page found, but its search failed: an outage too.
    const second = serp((p) =>
      p.get('page_id')
        ? json({}, 500)
        : p.get('q') === domain
          ? json({ ads: [raw(1)] })
          : json({}, 502)
    )
    expect(
      await serpApiAdLibrary({ apiKey: 'k', fetch: second.fetch }).activeAds({
        brandName: 'Cedar Lane',
        domain
      })
    ).toEqual({ ok: false, code: 'unavailable' })
  })

  it('stops a search that hangs, within the read’s own limit', async () => {
    vi.useFakeTimers()
    try {
      const fetch = vi.fn(
        (_: string, init?: RequestInit) =>
          new Promise<Response>((_, reject) =>
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError'))
            )
          )
      )
      const read = serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
        brandName: 'Cedar Lane',
        domain
      })
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await read).toEqual({ ok: false, code: 'unavailable' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads an ad without is_active as active (the search asks for active ads)', () => {
    expect(fromSerpApi(raw(1, { is_active: undefined }))!.active).toBe(true)
    expect(fromSerpApi(raw(1, { is_active: false }))!.active).toBe(false)
  })

  it('does not search the same words twice, whatever their case', async () => {
    const { fetch, calls } = serp(() => json({ ads: [] }))
    await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
      brandName: 'CedarLane.com',
      domain
    })
    expect(calls).toHaveLength(1)
  })

  it.each([
    [401, {}, { ok: false, code: 'refused' }],
    [403, {}, { ok: false, code: 'refused' }],
    [
      429,
      { 'retry-after': '60' },
      { ok: false, code: 'rate_limited', retryAfterSeconds: 60 }
    ],
    [429, {}, { ok: false, code: 'rate_limited' }],
    [500, {}, { ok: false, code: 'unavailable' }]
  ])('answers HTTP %i as the port’s failure', async (status, headers, want) => {
    const { fetch } = serp(() => json({ error: 'No.' }, status, headers))
    expect(
      await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
        brandName: 'Cedar Lane',
        domain
      })
    ).toEqual(want)
  })

  it('reads an error in a 200 answer, a broken body and a network failure as an outage', async () => {
    for (const answer of [
      () => json({ error: 'Something went wrong.' }),
      () => new Response('<html>', { status: 200 }),
      () => {
        throw new TypeError('fetch failed')
      }
    ]) {
      const { fetch } = serp(answer)
      expect(
        await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
          brandName: 'Cedar Lane',
          domain
        })
      ).toEqual({ ok: false, code: 'unavailable' })
    }
  })

  it('stops every search when the read’s own signal is aborted', async () => {
    const abort = new AbortController()
    const fetch = vi.fn(async (_: string, init?: RequestInit) => {
      abort.abort()
      expect(init?.signal?.aborted).toBe(true)
      return json({ ads: [] })
    })
    await serpApiAdLibrary({ apiKey: 'k', fetch }).activeAds({
      brandName: 'Cedar Lane',
      domain,
      signal: abort.signal
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('the owner’s switch (liveAdLibraryFrom)', () => {
  it('is on only with AD_LIBRARY_SOURCE=serpapi and a key', () => {
    expect(liveAdLibraryFrom({})).toBeNull()
    expect(liveAdLibraryFrom({ SERPAPI_API_KEY: 'k' })).toBeNull()
    expect(liveAdLibraryFrom({ AD_LIBRARY_SOURCE: 'serpapi' })).toBeNull()
    expect(
      liveAdLibraryFrom({ AD_LIBRARY_SOURCE: 'serpapi', SERPAPI_API_KEY: ' ' })
    ).toBeNull()
    expect(
      liveAdLibraryFrom({ AD_LIBRARY_SOURCE: 'SerpApi', SERPAPI_API_KEY: 'k' })
    ).toBeNull()
    expect(
      liveAdLibraryFrom({ AD_LIBRARY_SOURCE: 'serpapi', SERPAPI_API_KEY: 'k' })
        ?.live
    ).toBe(true)
  })
})
