// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import {
  homeUrl,
  liveSiteFetcher,
  logoFetchOptions,
  logoTimeoutMs,
  maxPageBytes,
  pageTimeoutMs,
  sampleSiteFetcher,
  siteFetchOptions,
  siteFetcherFor,
  siteHosts
} from './fetch'

const answering = (result: Awaited<ReturnType<ImageFetcher['fetch']>>) => {
  const fetch = vi.fn(async () => result)
  return { fetch, fetcher: { fetch } as ImageFetcher }
}

describe('the site hosts', () => {
  it("are the brand's domain and its www., and the home page is https", () => {
    const hosts = siteHosts('WWW.Cedar-Lane.example ')
    expect(hosts.domain).toBe('cedar-lane.example')
    for (const host of [
      'cedar-lane.example',
      'www.cedar-lane.example',
      'shop.cedar-lane.example',
      'SHOP.Cedar-Lane.example'
    ])
      expect(hosts.has(host), host).toBe(true)
    for (const host of [
      'evilcedar-lane.example',
      'cedar-lane.example.evil.com',
      'cedar-lane.exampl',
      ''
    ])
      expect(hosts.has(host), host).toBe(false)
    expect(homeUrl('cedar-lane.example')).toBe('https://cedar-lane.example/')
    for (const bad of [
      '',
      'localhost',
      'https://x.com',
      'x.com/path',
      'a b.com'
    ])
      expect(homeUrl(bad), bad).toBeNull()
  })
})

describe('the live site reader', () => {
  it("opens only https pages on the brand's own host, within the page limits", async () => {
    const { fetch, fetcher } = answering({
      ok: true,
      bytes: new TextEncoder().encode('<p>Hi</p>'),
      url: 'https://www.shop.com/'
    })
    const site = liveSiteFetcher('shop.com', fetcher)
    expect(site.live).toBe(true)
    expect(await site.fetch('https://www.shop.com/')).toEqual({
      ok: true,
      url: 'https://www.shop.com/',
      html: '<p>Hi</p>'
    })
    expect(fetch).toHaveBeenCalledWith('https://www.shop.com/', {
      maxBytes: maxPageBytes,
      timeoutMs: pageTimeoutMs
    })
    for (const url of [
      'http://shop.com/',
      'https://other.com/',
      'https://shop.com.evil.com/',
      'not a url'
    ])
      expect(await site.fetch(url), url).toMatchObject({ ok: false })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a page it cannot read, and refuses a binary body', async () => {
    for (const [failure, expected] of [
      ['blocked', 'blocked'],
      ['timeout', 'timeout'],
      ['too_large', 'too_large'],
      ['not_image', 'broken'],
      ['broken', 'broken']
    ] as const)
      expect(
        await liveSiteFetcher(
          'shop.com',
          answering({ ok: false, failure }).fetcher
        ).fetch('https://shop.com/')
      ).toEqual({ ok: false, failure: expected })
    expect(
      await liveSiteFetcher(
        'shop.com',
        answering({ ok: true, bytes: new Uint8Array([60, 0, 62]) }).fetcher
      ).fetch('https://shop.com/')
    ).toEqual({ ok: false, failure: 'broken' })
  })
})

describe('the logo pictures (ONB-060b)', () => {
  it('reads a logo picture over https, from any public host, within its limits', async () => {
    const bytes = new Uint8Array([60, 115, 118, 103])
    const page = answering({ ok: false, failure: 'broken' })
    const pictures = answering({ ok: true, bytes })
    const site = liveSiteFetcher('shop.com', page.fetcher, pictures.fetcher)
    expect(await site.picture!('https://cdn.shopify.com/logo.svg')).toBe(bytes)
    expect(pictures.fetch).toHaveBeenCalledWith(
      'https://cdn.shopify.com/logo.svg',
      { maxBytes: 1_000_000, timeoutMs: logoTimeoutMs }
    )
    // Never through the page reader, which keeps to the brand's own host.
    expect(page.fetch).not.toHaveBeenCalled()
    expect(await site.picture!('http://cdn.shopify.com/logo.svg')).toBeNull()
    expect(pictures.fetch).toHaveBeenCalledTimes(1)
  })

  it('gives nothing for a picture it cannot read, never an error', async () => {
    const page = answering({ ok: false, failure: 'broken' }).fetcher
    for (const pictures of [
      answering({ ok: false, failure: 'blocked' }).fetcher,
      {
        fetch: async () => {
          throw new Error('socket hang up')
        }
      } as ImageFetcher
    ])
      expect(
        await liveSiteFetcher('shop.com', page, pictures).picture!(
          'https://cdn.shopify.com/logo.png'
        )
      ).toBeNull()
  })

  it('asks only for the pictures an email may show, over https on 443', () => {
    expect(logoFetchOptions).toMatchObject({
      ports: ['443'],
      protocols: ['https:']
    })
    for (const type of ['image/png', 'image/jpeg; q=1', 'image/gif'])
      expect(logoFetchOptions.types.test(type), type).toBe(true)
    for (const type of [
      'image/svg+xml',
      'image/webp',
      'text/html',
      'application/json',
      ''
    ])
      expect(logoFetchOptions.types.test(type), type).toBe(false)
  })

  it('has none for the sample site', () => {
    expect(sampleSiteFetcher('cedar-lane.example').picture).toBeUndefined()
  })
})

describe('the sample site reader', () => {
  it('serves the sample site for a synthetic brand and opens nothing', async () => {
    const site = sampleSiteFetcher('cedar-lane.example')
    expect(site.live).toBe(false)
    expect(
      await site.fetch('https://cedar-lane.example/pages/returns')
    ).toMatchObject({
      ok: true
    })
    expect(await site.fetch('https://cedar-lane.example/nowhere')).toEqual({
      ok: false,
      failure: 'not_found'
    })
    expect(await site.fetch('https://other.example/')).toEqual({
      ok: false,
      failure: 'blocked'
    })
  })

  it('never invents a page for a real brand', async () => {
    expect(
      await sampleSiteFetcher('shop.com').fetch('https://shop.com/')
    ).toEqual({
      ok: false,
      failure: 'not_found'
    })
  })

  it('is used unless the live reader is switched on, and always for a synthetic brand', () => {
    const env = (values: Record<string, string>) =>
      values as unknown as NodeJS.ProcessEnv
    expect(siteFetcherFor('shop.com', env({})).live).toBe(false)
    expect(
      siteFetcherFor('shop.com', env({ SITE_READER_MODE: 'live' })).live
    ).toBe(true)
    expect(
      siteFetcherFor('cedar-lane.example', env({ SITE_READER_MODE: 'live' }))
        .live
    ).toBe(false)
  })
})

describe("the live reader's guards, against a real server", () => {
  let server: Server
  let port = ''
  let seen: Record<string, unknown> = {}
  beforeAll(async () => {
    server = createServer((req, res) => {
      seen = { ...req.headers }
      const path = req.url ?? '/'
      if (path === '/')
        return res
          .writeHead(200, { 'content-type': 'text/html' })
          .end('<p>Home</p>')
      if (path === '/logo.png')
        return res.writeHead(200, { 'content-type': 'image/png' }).end('png')
      if (path === '/away')
        return res
          .writeHead(302, { location: `http://other.test:${port}/` })
          .end()
      if (path === '/down')
        return res
          .writeHead(302, { location: `http://shop.test:${port}/` })
          .end()
      res.writeHead(404).end()
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = String((server.address() as AddressInfo).port)
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })
  // The site reader's own options, on this machine's test server: only the
  // port and the name lookup differ (and http stands in for https here).
  const fetcher = (protocols: ('https:' | 'http:')[]) =>
    createImageFetcher({
      ...siteFetchOptions('shop.test'),
      protocols,
      ports: [port],
      isReserved: (a) => a.startsWith('10.'),
      resolve: (host, done) =>
        host === 'shop.test' || host === 'other.test'
          ? done(null, [{ address: '127.0.0.1', family: 4 }])
          : host === 'inside.shop.test'
            ? done(null, [{ address: '10.0.0.9', family: 4 }])
            : done(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }), [])
    })
  const limits = { maxBytes: maxPageBytes, timeoutMs: 2_000 }
  const at = (path: string, host = 'shop.test') =>
    `http://${host}:${port}${path}`

  it('reads a logo picture from any public host, never a private address or a page (ONB-060b)', async () => {
    const pictures = createImageFetcher({
      ...logoFetchOptions,
      protocols: ['http:'],
      ports: [port],
      isReserved: (a) => a.startsWith('10.'),
      resolve: (host, done) =>
        host === 'other.test'
          ? done(null, [{ address: '127.0.0.1', family: 4 }])
          : done(null, [{ address: '10.0.0.9', family: 4 }])
    })
    const limits = { maxBytes: 1_000_000, timeoutMs: 2_000 }
    expect(
      await pictures.fetch(at('/logo.png', 'other.test'), limits)
    ).toMatchObject({ ok: true })
    expect(
      await pictures.fetch(at('/logo.png', 'inside.shop.test'), limits)
    ).toEqual({ ok: false, failure: 'blocked' })
    expect(await pictures.fetch(at('/', 'other.test'), limits)).toEqual({
      ok: false,
      failure: 'broken'
    })
  })

  it('reads an HTML page of the brand, and nothing else', async () => {
    const site = fetcher(['http:'])
    expect(await site.fetch(at('/'), limits)).toMatchObject({ ok: true })
    expect(await site.fetch(at('/logo.png'), limits)).toEqual({
      ok: false,
      failure: 'broken'
    })
    expect(await site.fetch(at('/away'), limits)).toEqual({
      ok: false,
      failure: 'blocked'
    })
    expect(await site.fetch(at('/', 'other.test'), limits)).toEqual({
      ok: false,
      failure: 'blocked'
    })
  })

  it('sends no cookie and no credentials: a plain request for HTML', async () => {
    await fetcher(['http:']).fetch(at('/'), limits)
    expect(Object.keys(seen).sort()).toEqual(
      ['accept', 'connection', 'host', 'user-agent'].sort()
    )
    expect(seen['user-agent']).toMatch(/BrandReader/)
    expect(seen.accept).toMatch(/^text\/html/)
    // A link with a name and password is never opened at all.
    expect(
      await fetcher(['http:']).fetch(
        `http://user:secret@shop.test:${port}/`,
        limits
      )
    ).toEqual({ ok: false, failure: 'blocked' })
  })

  it("never reaches a private address, also behind the brand's own name", async () => {
    expect(
      await fetcher(['http:']).fetch(at('/', 'inside.shop.test'), limits)
    ).toEqual({ ok: false, failure: 'blocked' })
  })

  it('refuses plain http, also on a redirect, when https is required', async () => {
    expect(await fetcher(['https:']).fetch(at('/'), limits)).toEqual({
      ok: false,
      failure: 'blocked'
    })
    expect(siteFetchOptions('shop.test')).toMatchObject({
      ports: ['443'],
      protocols: ['https:']
    })
  })
})
