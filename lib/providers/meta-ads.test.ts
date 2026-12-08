import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { accountAds, adEvidenceUrl, adsManagerUrl } from './ad-library'
import {
  fromMetaAd,
  metaAccountLibrary,
  metaAuthorizeUrl,
  metaClient,
  metaConfig,
  metaFailure,
  MetaError,
  resultsOf,
  type MetaConfig
} from './meta-ads'

const config: MetaConfig = {
  appId: '1234567',
  appSecret: 'app-secret',
  version: 'v26.0',
  configId: null
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })

function graph(answer: (url: URL) => Response) {
  const calls: URL[] = []
  const headers: (HeadersInit | undefined)[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    calls.push(url)
    headers.push(init?.headers)
    return answer(url)
  })
  return { fetch, calls, headers }
}

const metaAd = (n: number, over: Record<string, unknown> = {}) => ({
  id: String(2000 + n),
  name: `Ad ${n}`,
  effective_status: 'ACTIVE',
  created_time: `2026-11-0${n}T10:00:00+0000`,
  creative: {
    id: '1',
    object_story_spec: {
      page_id: '555',
      link_data: {
        message: `Ad ${n}: the Weekend Knit, 20% off.`,
        name: 'Shop knitwear',
        description: 'Free shipping over $75',
        link: `http://www.cedarlane.com/p/${n}`
      }
    }
  },
  insights: {
    data: [
      {
        spend: '120.50',
        impressions: '10000',
        clicks: '240',
        account_currency: 'USD',
        actions: [
          { action_type: 'link_click', value: '240' },
          { action_type: 'omni_purchase', value: '9' },
          { action_type: 'purchase', value: '9' }
        ],
        action_values: [{ action_type: 'purchase', value: '480.00' }]
      }
    ]
  },
  ...over
})

describe('the Meta app (metaConfig)', () => {
  it('is set up only with an app id and secret', () => {
    expect(metaConfig({})).toBeNull()
    expect(metaConfig({ META_APP_ID: '1234567' })).toBeNull()
    expect(metaConfig({ META_APP_ID: 'abc', META_APP_SECRET: 's' })).toBeNull()
    expect(
      metaConfig({
        META_APP_ID: '1234567',
        META_APP_SECRET: 's',
        META_GRAPH_VERSION: 'latest',
        META_LOGIN_CONFIG_ID: '7654321'
      })
    ).toEqual({
      appId: '1234567',
      appSecret: 's',
      version: 'v26.0',
      configId: '7654321'
    })
  })

  it('asks Facebook to read ads only, or uses the Login for Business configuration', () => {
    const url = new URL(
      metaAuthorizeUrl(config, 'https://app.example/cb', 'state-1')
    )
    expect(url.origin + url.pathname).toBe(
      'https://www.facebook.com/v26.0/dialog/oauth'
    )
    expect(url.searchParams.get('scope')).toBe('ads_read')
    expect(url.searchParams.get('state')).toBe('state-1')
    expect(url.searchParams.get('client_id')).toBe('1234567')
    const business = new URL(
      metaAuthorizeUrl({ ...config, configId: '99999' }, 'https://a.b/c', 's')
    )
    expect(business.searchParams.get('config_id')).toBe('99999')
    expect(business.searchParams.has('scope')).toBe(false)
  })
})

describe('Meta’s errors (metaFailure)', () => {
  it.each([
    [400, { error: { code: 190 } }, 'expired'],
    [400, { error: { code: 17 } }, 'rate_limited'],
    [400, { error: { code: 80004 } }, 'rate_limited'],
    [403, { error: { code: 200 } }, 'refused'],
    [400, { error: { code: 10 } }, 'refused'],
    [500, null, 'unavailable'],
    [429, {}, 'rate_limited']
  ])('HTTP %i %j is %s', (status, body, code) => {
    expect(metaFailure(status, body).code).toBe(code)
  })
})

describe('the Meta client', () => {
  it('trades the code for a long-lived token, never sending the token without its proof', async () => {
    const { fetch, calls } = graph((url) =>
      url.searchParams.get('grant_type') === 'fb_exchange_token'
        ? json({ access_token: 'long-token', expires_in: 5_184_000 })
        : url.pathname.endsWith('/oauth/access_token')
          ? json({ access_token: 'short-token', expires_in: 3600 })
          : json({ id: '42' })
    )
    const client = metaClient(config, fetch)
    const now = Date.UTC(2026, 11, 8)
    const answer = await client.exchange('code-1', 'https://a.b/cb', now)
    expect(answer).toEqual({
      token: 'long-token',
      expiresAt: new Date(now + 5_184_000_000).toISOString()
    })
    expect(calls[0]!.searchParams.get('code')).toBe('code-1')
    expect(calls[0]!.searchParams.get('redirect_uri')).toBe('https://a.b/cb')
    expect(calls[1]!.searchParams.get('fb_exchange_token')).toBe('short-token')
    expect(await client.me('long-token')).toEqual({ id: '42' })
    const me = calls[2]!
    expect(me.searchParams.get('appsecret_proof')).toBe(
      createHmac('sha256', 'app-secret').update('long-token').digest('hex')
    )
    // The token goes in a header, never in the address.
    expect(me.searchParams.has('access_token')).toBe(false)
    expect(me.href).not.toContain('long-token')
  })

  it('lists the ad accounts the login can read', async () => {
    const { fetch } = graph(() =>
      json({
        data: [
          {
            account_id: '111',
            name: 'Cedar Lane',
            currency: 'USD',
            account_status: 1
          },
          { account_id: '222', name: '', currency: 'x', account_status: 2 },
          { account_id: 'bad' }
        ]
      })
    )
    expect(await metaClient(config, fetch).adAccounts('t')).toEqual([
      { id: '111', name: 'Cedar Lane', currency: 'USD', active: true },
      { id: '222', name: 'Ad account 222', currency: null, active: false }
    ])
  })

  it('reads the account’s ads that run now or spent, with results', async () => {
    const { fetch, calls } = graph(() =>
      json({
        data: [
          metaAd(1),
          metaAd(2, { effective_status: 'PAUSED' }),
          metaAd(3, { effective_status: 'PAUSED', insights: undefined })
        ]
      })
    )
    const ads = await metaClient(config, fetch).ads('t', '111')
    expect(calls[0]!.pathname).toBe('/v26.0/act_111/ads')
    expect(calls[0]!.searchParams.get('fields')).toContain('insights')
    // The paused ad that spent stays; the one that spent nothing does not.
    expect(ads.map((a) => [a.id, a.active])).toEqual([
      ['2001', true],
      ['2002', false]
    ])
  })

  it('follows Meta’s next pages on its own host, at most three', async () => {
    const page = (n: number) =>
      json({
        data: [metaAd(n)],
        paging: {
          next: `https://graph.facebook.com/v26.0/act_1/ads?after=${n}&access_token=leak`
        }
      })
    const { fetch, calls, headers } = graph((url) =>
      page(Number(url.searchParams.get('after') ?? 0) + 1)
    )
    const ads = await metaClient(config, fetch).ads('tok', '1')
    expect(ads.map((a) => a.id)).toEqual(['2001', '2002', '2003'])
    expect(calls).toHaveLength(3)
    for (const c of calls)
      expect(c.searchParams.has('access_token')).toBe(false)
    expect(headers[1]).toMatchObject({ authorization: 'Bearer tok' })
    const elsewhere = graph(() =>
      json({ data: [metaAd(1)], paging: { next: 'https://evil.example/x' } })
    )
    await metaClient(config, elsewhere.fetch).ads('tok', '1')
    expect(elsewhere.calls).toHaveLength(1)
  })

  it('turns a refused call into a MetaError', async () => {
    const { fetch } = graph(() => json({ error: { code: 190 } }, 400))
    await expect(metaClient(config, fetch).ads('t', '1')).rejects.toEqual(
      new MetaError('expired')
    )
  })
})

describe('one account ad as the port reads it (fromMetaAd)', () => {
  it('maps words, link, format and results', () => {
    expect(fromMetaAd(metaAd(1))).toEqual({
      id: '2001',
      pageId: '555',
      pageName: 'Ad 1',
      startedAt: '2026-11-01T10:00:00.000Z',
      active: true,
      texts: ['Ad 1: the Weekend Knit, 20% off.'],
      titles: ['Shop knitwear'],
      descriptions: ['Free shipping over $75'],
      linkUrl: 'https://www.cedarlane.com/p/1',
      platforms: [],
      media: 'image',
      source: 'account',
      results: {
        days: 30,
        spend: 120.5,
        impressions: 10000,
        clicks: 240,
        purchases: 9,
        purchaseValue: 480,
        currency: 'USD'
      }
    })
  })

  it('reads videos, carousels and dynamic creatives', () => {
    expect(
      fromMetaAd(
        metaAd(1, {
          creative: {
            video_id: '9',
            object_story_spec: {
              video_data: {
                message: 'Watch it made.',
                call_to_action: { value: { link: 'https://cedarlane.com/v' } }
              }
            }
          }
        })
      )
    ).toMatchObject({
      media: 'video',
      texts: ['Watch it made.'],
      linkUrl: 'https://cedarlane.com/v'
    })
    expect(
      fromMetaAd(
        metaAd(1, {
          creative: {
            object_story_spec: {
              link_data: {
                child_attachments: [
                  { name: 'One', link: 'https://cedarlane.com/1' },
                  { name: 'Two' }
                ]
              }
            }
          }
        })
      )
    ).toMatchObject({
      media: 'carousel',
      titles: ['One', 'Two'],
      linkUrl: 'https://cedarlane.com/1'
    })
    expect(
      fromMetaAd(
        metaAd(1, {
          creative: {
            asset_feed_spec: {
              bodies: [{ text: 'Body A' }, { text: 'Body B' }],
              titles: [{ text: 'Title A' }],
              link_urls: [{ website_url: 'https://cedarlane.com/d' }]
            }
          }
        })
      )
    ).toMatchObject({
      texts: ['Body A', 'Body B'],
      titles: ['Title A'],
      linkUrl: 'https://cedarlane.com/d'
    })
    expect(fromMetaAd({ id: 'x' })).toBeNull()
    expect(resultsOf(undefined)).toBeUndefined()
  })

  it('cites Ads Manager for an account ad', () => {
    const ad = fromMetaAd(metaAd(1))!
    expect(adEvidenceUrl(ad)).toBe(adsManagerUrl('2001'))
    expect(adEvidenceUrl({ id: '7' })).toBe(
      'https://www.facebook.com/ads/library/?id=7'
    )
  })
})

describe('the account’s ads the analyst reads (accountAds)', () => {
  it('keeps live ads newest first, then ended ones by spend, links on the brand’s domain only', () => {
    const ads = [
      fromMetaAd(metaAd(1))!,
      fromMetaAd(metaAd(2))!,
      fromMetaAd(metaAd(3, { effective_status: 'PAUSED' }))!,
      {
        ...fromMetaAd(metaAd(4, { effective_status: 'PAUSED' }))!,
        results: { ...fromMetaAd(metaAd(4))!.results!, spend: 900 }
      },
      fromMetaAd(
        metaAd(5, {
          creative: {
            object_story_spec: {
              link_data: { message: 'Elsewhere', link: 'https://amazon.com/x' }
            }
          }
        })
      )!
    ]
    const kept = accountAds(ads, 'cedarlane.com')
    expect(kept.map((a) => a.id)).toEqual([
      '2005',
      '2002',
      '2001',
      '2004',
      '2003'
    ])
    expect(kept[0]!.linkUrl).toBeNull()
    expect(kept[1]!.linkUrl).toBe('https://www.cedarlane.com/p/2')
  })
})

describe('the connected account as a library', () => {
  it('answers its ads as the brand’s own', async () => {
    const { fetch } = graph(() => json({ data: [metaAd(1)] }))
    const library = metaAccountLibrary({
      client: metaClient(config, fetch),
      token: 't',
      account: '111'
    })
    expect(library.own).toBe(true)
    const answer = await library.activeAds({ brandName: 'x', domain: 'y' })
    expect(answer.ok && answer.ads[0]!.id).toBe('2001')
  })

  it('marks the connection expired when Meta no longer takes the token', async () => {
    const onExpired = vi.fn(async () => undefined)
    const { fetch } = graph(() => json({ error: { code: 190 } }, 400))
    const answer = await metaAccountLibrary({
      client: metaClient(config, fetch),
      token: 't',
      account: '111',
      onExpired
    }).activeAds({ brandName: 'x', domain: 'y' })
    expect(answer).toEqual({ ok: false, code: 'refused' })
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it.each([
    [{ error: { code: 17 } }, 400, 'rate_limited'],
    [{ error: { code: 200 } }, 403, 'refused'],
    [null, 502, 'unavailable']
  ])('answers %j as %s', async (body, status, code) => {
    const { fetch } = graph(() => json(body, status))
    expect(
      await metaAccountLibrary({
        client: metaClient(config, fetch),
        token: 't',
        account: '1'
      }).activeAds({ brandName: 'x', domain: 'y' })
    ).toEqual({ ok: false, code })
  })
})
