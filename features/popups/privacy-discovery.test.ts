// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const made = vi.hoisted(() => [] as unknown[])
const http = vi.hoisted(() => vi.fn())
vi.mock('@/features/competitors/inbox/image-fetch', () => ({
  createImageFetcher: (options: unknown) => {
    made.push(options)
    return { fetch: http }
  }
}))
import {
  maxPageBytes,
  type SitePageResult,
  type siteFetchOptions
} from '@/features/brand/onboarding/site/fetch'
import {
  createPrivacyDiscovery,
  maxPrivacyDiscoveryEntries,
  privacyDiscoveryMissTtlMs,
  privacyDiscoveryTimeoutMs,
  privacyDiscoveryTtlMs
} from './privacy-discovery'

const domain = 'store.com'
const homepage = `https://${domain}/`
const html =
  '<footer><a href="/policies/privacy-policy">Privacy policy</a></footer>'
const page = (body = html, url = homepage): SitePageResult => ({
  ok: true,
  html: body,
  url
})
const setup = (result: SitePageResult = page()) => {
  const fetch = vi.fn(async () => result)
  let time = 0
  const fetcherFor = vi.fn(() => ({ fetch }))
  const discover = createPrivacyDiscovery({
    fetcherFor,
    now: () => time
  })
  return { fetch, fetcherFor, discover, at: (at: number) => (time = at) }
}

beforeEach(() => {
  made.length = 0
  http.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('privacy discovery for stores without saved policy sources', () => {
  it('reads exactly the current homepage and reuses its visible policy link', async () => {
    const read = setup()
    expect(await read.discover(domain)).toBe(
      'https://store.com/policies/privacy-policy'
    )
    expect(read.fetcherFor).toHaveBeenCalledWith(domain)
    expect(read.fetch).toHaveBeenCalledExactlyOnceWith(homepage)
  })

  it('keeps a labelled nonstandard destination on the same brand’s site', async () => {
    const read = setup(
      page(
        '<a href="https://www.store.com/legal/data?lang=en">Privacy notice</a>'
      )
    )
    expect(await read.discover(domain)).toBe(
      'https://www.store.com/legal/data?lang=en'
    )
  })

  it('does not invent a policy when none is published visibly', async () => {
    const read = setup(
      page(
        '<a hidden href="/privacy">Privacy policy</a><a href="/about">About</a>'
      )
    )
    expect(await read.discover(domain)).toBeNull()
    expect(read.fetch).toHaveBeenCalledExactlyOnceWith(homepage)
  })

  it.each([
    'https://other.com/privacy',
    'https://store.com.evil.com/privacy',
    'http://store.com/privacy',
    'https://owner@store.com/privacy',
    'https://store.com:8443/privacy',
    'javascript:alert(1)'
  ])('rejects an untrusted destination: %s', async (destination) => {
    const read = setup(page(`<a href="${destination}">Privacy policy</a>`))
    expect(await read.discover(domain)).toBeNull()
  })

  it('does not trust HTML returned from another site', async () => {
    const read = setup(
      page(
        '<a href="https://store.com/privacy">Privacy policy</a>',
        'https://other.com/'
      )
    )
    expect(await read.discover(domain)).toBeNull()
  })

  it.each([
    '',
    'https://store.com/path',
    'owner@store.com',
    '127.0.0.1',
    'localhost',
    'store.example',
    'store.test',
    'store.invalid',
    'fieldco.example.com',
    'store.local',
    'store.internal'
  ])('skips invalid, local or synthetic websites: %s', async (site) => {
    const read = setup()
    expect(await read.discover(site)).toBeNull()
    expect(read.fetcherFor).not.toHaveBeenCalled()
  })

  it.each(['blocked', 'broken', 'timeout', 'too_large'] as const)(
    'leaves the policy empty after a %s fetch',
    async (failure) => {
      const read = setup({ ok: false, failure })
      expect(await read.discover(domain)).toBeNull()
    }
  )

  it('handles thrown transport failures and oversized injected responses', async () => {
    const thrown = createPrivacyDiscovery({
      fetcherFor: () => {
        throw new Error('unavailable')
      }
    })
    expect(await thrown(domain)).toBeNull()
    const read = setup(page('a'.repeat(maxPageBytes + 1)))
    expect(await read.discover(domain)).toBeNull()
  })

  it('keeps a successful result through its TTL and refreshes after expiry', async () => {
    const read = setup()
    await read.discover(domain)
    read.at(privacyDiscoveryTtlMs - 1)
    expect(await read.discover(' WWW.STORE.COM ')).toBe(
      'https://store.com/policies/privacy-policy'
    )
    expect(read.fetch).toHaveBeenCalledTimes(1)
    read.at(privacyDiscoveryTtlMs)
    await read.discover(domain)
    expect(read.fetch).toHaveBeenCalledTimes(2)
  })

  it('briefly caches no-policy and failed results too', async () => {
    const read = setup({ ok: false, failure: 'broken' })
    await read.discover(domain)
    read.at(privacyDiscoveryMissTtlMs - 1)
    expect(await read.discover(domain)).toBeNull()
    expect(read.fetch).toHaveBeenCalledTimes(1)
    read.at(privacyDiscoveryMissTtlMs)
    await read.discover(domain)
    expect(read.fetch).toHaveBeenCalledTimes(2)
  })

  it('coalesces concurrent reads of the same website', async () => {
    let resolve!: (page: SitePageResult) => void
    const fetch = vi.fn(
      () =>
        new Promise<SitePageResult>((done) => {
          resolve = done
        })
    )
    const discover = createPrivacyDiscovery({ fetcherFor: () => ({ fetch }) })
    const first = discover(domain)
    const second = discover(domain)
    await Promise.resolve()
    expect(fetch).toHaveBeenCalledTimes(1)
    resolve(page())
    expect(await Promise.all([first, second])).toEqual([
      'https://store.com/policies/privacy-policy',
      'https://store.com/policies/privacy-policy'
    ])
  })

  it('releases the editor at the deadline and caches the failure', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(() => new Promise<SitePageResult>(() => {}))
    const discover = createPrivacyDiscovery({ fetcherFor: () => ({ fetch }) })
    const result = discover(domain)
    await vi.advanceTimersByTimeAsync(privacyDiscoveryTimeoutMs)
    expect(await result).toBeNull()
    expect(await discover(domain)).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds the cache across different stores', async () => {
    const fetch = vi.fn(async (url: string) =>
      page('<a href="/about">About</a>', url)
    )
    const discover = createPrivacyDiscovery({ fetcherFor: () => ({ fetch }) })
    for (let n = 0; n <= maxPrivacyDiscoveryEntries; n++)
      await discover(`store${n}.com`)
    await discover('store0.com')
    expect(fetch).toHaveBeenCalledTimes(maxPrivacyDiscoveryEntries + 2)
  })

  it('uses the existing safe HTML transport with the shorter HTTP deadline', async () => {
    http.mockResolvedValue({
      ok: true,
      bytes: new TextEncoder().encode(html),
      url: homepage
    })
    const discover = createPrivacyDiscovery()
    expect(await discover(domain)).toBe(
      'https://store.com/policies/privacy-policy'
    )
    expect(http).toHaveBeenCalledExactlyOnceWith(homepage, {
      maxBytes: maxPageBytes,
      timeoutMs: privacyDiscoveryTimeoutMs
    })
    const options = made[0] as ReturnType<typeof siteFetchOptions>
    expect(options.protocols).toEqual(['https:'])
    expect(options.ports).toEqual(['443'])
    expect(options.types.test('text/html; charset=utf-8')).toBe(true)
    expect(options.types.test('application/json')).toBe(false)
    expect(options.allowHost('www.store.com')).toBe(true)
    expect(options.allowHost('store.com.evil.com')).toBe(false)
  })
})
