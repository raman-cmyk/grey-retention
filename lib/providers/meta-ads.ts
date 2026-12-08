/**
 * The brand's own Meta ad account (META-ADS-001), through Meta's free
 * Marketing API, read only (`ads_read`).
 *
 * The owner signs in with Facebook and picks one ad account; a read then
 * lists that account's ads that run now or spent in the last 30 days, with
 * their words, link, format and results (spend, clicks, purchases and what
 * the purchases were worth). Nothing is ever written to Meta.
 *
 * Set up by the platform owner: `META_APP_ID` and `META_APP_SECRET` (a Meta
 * app with the Marketing API and Facebook Login for Business),
 * optionally `META_LOGIN_CONFIG_ID` (a Login for Business configuration)
 * and `META_GRAPH_VERSION`. Until Meta approves the app, only people with a
 * role on the app can connect their accounts. Every request carries an
 * `appsecret_proof`; the token and the secret are never logged.
 */
import { createHmac } from 'node:crypto'
import type {
  AdLibrary,
  AdLibraryAnswer,
  AdMedia,
  AdResults,
  LibraryAd
} from './ad-library'

export const defaultGraphVersion = 'v26.0'
/** The read's window for results. */
export const resultDays = 30
/** Ads one page holds, and the pages one read follows (up to 300 ads). */
export const accountAdsLimit = 100
export const accountPages = 3

export type MetaConfig = {
  appId: string
  appSecret: string
  version: string
  configId: string | null
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** The app as the environment sets it; null when Meta is not set up. */
export function metaConfig(
  env: Record<string, string | undefined> = process.env
): MetaConfig | null {
  const appId = env.META_APP_ID?.trim()
  const appSecret = env.META_APP_SECRET?.trim()
  if (!appId || !/^[0-9]{5,25}$/.test(appId) || !appSecret) return null
  const version = env.META_GRAPH_VERSION?.trim()
  const configId = env.META_LOGIN_CONFIG_ID?.trim()
  return {
    appId,
    appSecret,
    version:
      version && /^v[0-9]{2}\.0$/.test(version) ? version : defaultGraphVersion,
    configId: configId && /^[0-9]{5,25}$/.test(configId) ? configId : null
  }
}

/** Facebook's sign-in page for the owner, asking to read ads only. */
export function metaAuthorizeUrl(
  config: MetaConfig,
  redirectUri: string,
  state: string
): string {
  const url = new URL(`https://www.facebook.com/${config.version}/dialog/oauth`)
  const params: Record<string, string> = {
    client_id: config.appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code'
  }
  if (config.configId) params.config_id = config.configId
  else params.scope = 'ads_read'
  url.search = new URLSearchParams(params).toString()
  return url.href
}

export class MetaError extends Error {
  constructor(
    /** `expired`: the token no longer works; `refused`: no permission. */
    readonly code: 'expired' | 'refused' | 'rate_limited' | 'unavailable',
    readonly retryAfterSeconds?: number
  ) {
    super(`Meta: ${code}`)
    this.name = 'MetaError'
  }
}

const graph = (config: MetaConfig) =>
  `https://graph.facebook.com/${config.version}`

const proof = (token: string, secret: string) =>
  createHmac('sha256', secret).update(token).digest('hex')

/** Meta's error codes as the port reads them. */
export function metaFailure(status: number, body: unknown): MetaError {
  const error =
    body && typeof body === 'object' && 'error' in body
      ? ((body as { error?: { code?: unknown; error_subcode?: unknown } })
          .error ?? {})
      : {}
  const code = Number(error.code)
  if (code === 190 || code === 102 || code === 463 || code === 467)
    return new MetaError('expired')
  if ([4, 17, 32, 613, 80000, 80004].includes(code) || status === 429)
    return new MetaError('rate_limited')
  if ([10, 200, 272, 294].includes(code) || (code >= 200 && code < 300))
    return new MetaError('refused')
  if (status === 401) return new MetaError('expired')
  if (status === 403) return new MetaError('refused')
  return new MetaError('unavailable')
}

async function getJson(
  fetchFn: Fetch,
  url: URL,
  signal?: AbortSignal,
  token?: string | null
): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetchFn(url.href, {
      signal,
      // The token travels in a header, never in the address.
      headers: token
        ? { accept: 'application/json', authorization: `Bearer ${token}` }
        : { accept: 'application/json' },
      cache: 'no-store'
    })
  } catch {
    throw new MetaError('unavailable')
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok || !body || typeof body !== 'object' || 'error' in body)
    throw metaFailure(res.status, body)
  return body as Record<string, unknown>
}

export type MetaClient = ReturnType<typeof metaClient>

export function metaClient(config: MetaConfig, fetchFn: Fetch = fetch) {
  const call = (
    path: string,
    params: Record<string, string>,
    token: string | null,
    signal?: AbortSignal
  ) => {
    const url = new URL(`${graph(config)}${path}`)
    url.search = new URLSearchParams(
      token
        ? { ...params, appsecret_proof: proof(token, config.appSecret) }
        : params
    ).toString()
    return getJson(fetchFn, url, signal, token)
  }
  /** A list and its next pages (Meta's own links, on its own host), at most `max`. */
  const pages = async (
    path: string,
    params: Record<string, string>,
    token: string,
    max: number,
    signal?: AbortSignal
  ): Promise<unknown[]> => {
    let body = await call(path, params, token, signal)
    const rows: unknown[] = []
    for (let page = 1; ; page++) {
      if (Array.isArray(body.data)) rows.push(...body.data)
      const next = String(obj(body.paging).next ?? '')
      if (page >= max || !next) return rows
      let url: URL
      try {
        url = new URL(next)
      } catch {
        return rows
      }
      if (url.protocol !== 'https:' || url.hostname !== 'graph.facebook.com')
        return rows
      url.searchParams.delete('access_token')
      url.searchParams.set('appsecret_proof', proof(token, config.appSecret))
      body = await getJson(fetchFn, url, signal, token)
    }
  }
  return {
    /**
     * The sign-in's code for a long-lived token (about 60 days): null
     * expiry when Meta gives none (a token that does not expire).
     */
    async exchange(
      code: string,
      redirectUri: string,
      now = Date.now()
    ): Promise<{ token: string; expiresAt: string | null }> {
      const short = await call(
        '/oauth/access_token',
        {
          client_id: config.appId,
          client_secret: config.appSecret,
          redirect_uri: redirectUri,
          code
        },
        null
      )
      const shortToken = String(short.access_token ?? '')
      if (!shortToken) throw new MetaError('unavailable')
      const long = await call(
        '/oauth/access_token',
        {
          grant_type: 'fb_exchange_token',
          client_id: config.appId,
          client_secret: config.appSecret,
          fb_exchange_token: shortToken
        },
        null
      ).catch(() => short)
      const token = String(long.access_token ?? shortToken)
      const seconds = Number(long.expires_in)
      return {
        token,
        expiresAt:
          Number.isFinite(seconds) && seconds > 0
            ? new Date(now + seconds * 1000).toISOString()
            : null
      }
    },
    async me(token: string): Promise<{ id: string }> {
      const me = await call('/me', { fields: 'id' }, token)
      const id = String(me.id ?? '')
      if (!/^[0-9]{1,30}$/.test(id)) throw new MetaError('unavailable')
      return { id }
    },
    /** The ad accounts the signed-in person can read (at most 500). */
    async adAccounts(token: string): Promise<MetaAdAccount[]> {
      const rows = await pages(
        '/me/adaccounts',
        { fields: 'account_id,name,currency,account_status', limit: '100' },
        token,
        5
      )
      return rows.map(adAccountOf).filter((a): a is MetaAdAccount => !!a)
    },
    /** The account's ads: running now or spent in the window, with results. */
    async ads(
      token: string,
      account: string,
      signal?: AbortSignal
    ): Promise<LibraryAd[]> {
      const rows = await pages(
        `/act_${account}/ads`,
        {
          fields: [
            'id',
            'name',
            'effective_status',
            'created_time',
            'creative{id,body,title,link_url,object_type,video_id,object_story_spec,asset_feed_spec}',
            `insights.date_preset(last_${resultDays}d){spend,impressions,clicks,actions,action_values,account_currency}`
          ].join(','),
          effective_status: JSON.stringify([
            'ACTIVE',
            'PAUSED',
            'CAMPAIGN_PAUSED',
            'ADSET_PAUSED'
          ]),
          limit: String(accountAdsLimit)
        },
        token,
        accountPages,
        signal
      )
      return rows
        .map(fromMetaAd)
        .filter((ad): ad is LibraryAd => !!ad)
        .filter((ad) => ad.active || (ad.results?.spend ?? 0) > 0)
    }
  }
}

export type MetaAdAccount = {
  id: string
  name: string
  currency: string | null
  /** Meta's account_status 1: active. */
  active: boolean
}

function adAccountOf(raw: unknown): MetaAdAccount | null {
  if (!raw || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  const id = String(a.account_id ?? '')
  if (!/^[0-9]{1,30}$/.test(id)) return null
  const currency = typeof a.currency === 'string' ? a.currency : ''
  return {
    id,
    name: (typeof a.name === 'string' && a.name.trim()
      ? a.name.trim()
      : `Ad account ${id}`
    ).slice(0, 200),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    active: Number(a.account_status) === 1
  }
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const strs = (...vs: unknown[]) => vs.map(str).filter(Boolean)
const texts = (list: unknown) =>
  Array.isArray(list) ? list.map((x) => str(obj(x).text)).filter(Boolean) : []
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const purchaseTypes = [
  'purchase',
  'omni_purchase',
  'offsite_conversion.fb_pixel_purchase'
]
/** Meta counts one purchase under several names: the first found. */
function purchaseCount(list: unknown): number {
  const rows = Array.isArray(list) ? list.map(obj) : []
  for (const type of purchaseTypes) {
    const row = rows.find((r) => r.action_type === type)
    if (row) return num(row.value)
  }
  return 0
}

export function resultsOf(insights: unknown): AdResults | undefined {
  const row = obj((obj(insights).data as unknown[] | undefined)?.[0])
  if (!Object.keys(row).length) return undefined
  const currency = str(row.account_currency)
  return {
    days: resultDays,
    spend: num(row.spend),
    impressions: num(row.impressions),
    clicks: num(row.clicks),
    purchases: purchaseCount(row.actions),
    purchaseValue: purchaseCount(row.action_values),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null
  }
}

function link(raw: unknown): string | null {
  const s = str(raw).trim()
  if (!s) return null
  try {
    const url = new URL(s)
    if (url.protocol === 'http:') url.protocol = 'https:'
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** One ad of the account as the Ad Library port reads it. */
export function fromMetaAd(raw: unknown): LibraryAd | null {
  const ad = obj(raw)
  const id = str(ad.id)
  if (!/^[0-9]{1,25}$/.test(id)) return null
  const creative = obj(ad.creative)
  const story = obj(creative.object_story_spec)
  const linkData = obj(story.link_data)
  const video = obj(story.video_data)
  const feed = obj(creative.asset_feed_spec)
  const children = Array.isArray(linkData.child_attachments)
    ? linkData.child_attachments.map(obj)
    : []
  const cta = obj(obj(video.call_to_action).value)
  const media: AdMedia =
    str(creative.video_id) || Object.keys(video).length
      ? 'video'
      : children.length > 1
        ? 'carousel'
        : Object.keys(linkData).length || str(creative.object_type) === 'PHOTO'
          ? 'image'
          : 'unknown'
  const created = Date.parse(str(ad.created_time))
  return {
    id,
    pageId: str(story.page_id),
    pageName: str(ad.name).slice(0, 120),
    startedAt: new Date(Number.isFinite(created) ? created : 0).toISOString(),
    active: ad.effective_status === 'ACTIVE',
    texts: strs(
      creative.body,
      linkData.message,
      video.message,
      ...texts(feed.bodies)
    ),
    titles: strs(
      creative.title,
      linkData.name,
      video.title,
      ...children.map((c) => c.name),
      ...texts(feed.titles)
    ),
    descriptions: strs(
      linkData.description,
      ...children.map((c) => c.description),
      ...texts(feed.descriptions)
    ),
    linkUrl:
      link(linkData.link) ??
      link(creative.link_url) ??
      link(cta.link) ??
      link(children[0]?.link) ??
      link(
        obj((Array.isArray(feed.link_urls) ? feed.link_urls : [])[0])
          .website_url
      ),
    platforms: [],
    media,
    source: 'account',
    results: resultsOf(ad.insights)
  }
}

/**
 * The connected account as an Ad Library: its own ads, all the brand's
 * (`own`), with their results. A token Meta no longer takes calls
 * `onExpired` (the connection is marked for the owner to reconnect).
 */
export function metaAccountLibrary(options: {
  client: MetaClient
  token: string
  account: string
  onExpired?: () => Promise<unknown>
}): AdLibrary {
  return {
    live: true,
    own: true,
    async activeAds({ signal }): Promise<AdLibraryAnswer> {
      try {
        return {
          ok: true,
          ads: await options.client.ads(options.token, options.account, signal)
        }
      } catch (error) {
        const code = error instanceof MetaError ? error.code : 'unavailable'
        if (code === 'expired') {
          await options.onExpired?.().catch(() => undefined)
          return { ok: false, code: 'refused' }
        }
        return code === 'rate_limited'
          ? { ok: false, code: 'rate_limited' }
          : code === 'refused'
            ? { ok: false, code: 'refused' }
            : { ok: false, code: 'unavailable' }
      }
    }
  }
}
