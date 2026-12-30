import 'server-only'
import { readBounded, retryAfterSeconds, safeToken } from '../bounded-read'
import { isStoreChange, isStoreRead, shopifyApiVersion } from './documents'
import { ShopifyError } from './errors'

/** A store GROS can ask the fixed reads of `documents.ts`. */
export interface ShopifyStore {
  /** The answer's `data`, unchecked. Throws `ShopifyError`. */
  ask(document: string, variables?: Record<string, unknown>): Promise<unknown>
  /**
   * OFFER-CODES-001: the one fixed change (`isStoreChange`). Absent when
   * this way of connecting only reads. After `unavailable` or
   * `invalid_response` the change may still have been made: look first.
   */
  change?(
    document: string,
    variables: Record<string, unknown>
  ): Promise<unknown>
}

export type StoreKey = {
  /** `your-store.myshopify.com`, checked. */
  domain: string
  clientId: string
  clientSecret: string
}

export const shopDomainPattern = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/
const maxBytes = 2 * 1024 * 1024

type Answer = {
  data?: unknown
  errors?: { message?: unknown; extensions?: { code?: unknown } }[] | string
  extensions?: {
    cost?: {
      requestedQueryCost?: number
      throttleStatus?: { currentlyAvailable?: number; restoreRate?: number }
    }
  }
}

/** Shopify's own names for why it gives an app no token. */
const refusals: [RegExp, ConstructorParameters<typeof ShopifyError>[0]][] = [
  [/shop_not_permitted/i, 'other_organization'],
  [/app_not_installed/i, 'not_installed'],
  [/application_cannot_be_found|invalid_client/i, 'rejected']
]

/**
 * Way 2 (SHOPIFY-ACCESS): the owner's own app on their own store. Its
 * client ID and secret get an access token for one run (Shopify's client
 * credentials grant); the token stays in memory. Only this store's
 * `.myshopify.com` address is called, over HTTPS, never following a
 * redirect; only the fixed reads and the one fixed change are sent.
 */
export class ShopifyKeyStore implements ShopifyStore {
  private token?: Promise<{ value: string; scopes: string[] }>
  private readonly fetcher: typeof fetch
  private readonly timeoutMs: number
  private readonly waitUntil: number
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  constructor(
    private readonly key: StoreKey,
    options: {
      fetcher?: typeof fetch
      timeoutMs?: number
      /** Shopify's pace is waited for until then; after it, `rate_limited`. */
      waitUntil?: number
      now?: () => number
      sleep?: (ms: number) => Promise<void>
    } = {}
  ) {
    if (!shopDomainPattern.test(key.domain))
      throw new ShopifyError('unknown_store')
    this.fetcher = options.fetcher ?? fetch
    this.timeoutMs = options.timeoutMs ?? 8_000
    this.waitUntil = options.waitUntil ?? 0
    this.now = options.now ?? Date.now
    this.sleep =
      options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)))
  }

  private async post(path: string, headers: HeadersInit, body: string) {
    try {
      const response = await this.fetcher(`https://${this.key.domain}${path}`, {
        method: 'POST',
        headers: { accept: 'application/json', ...headers },
        body,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(this.timeoutMs)
      })
      return { response, text: await readBounded(response, maxBytes) }
    } catch {
      // What failed may name the address or a header: only the kind is kept.
      throw new ShopifyError('unavailable')
    }
  }

  private async access() {
    const { response, text } = await this.post(
      '/admin/oauth/access_token',
      { 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.key.clientId,
        client_secret: this.key.clientSecret
      }).toString()
    )
    const status = response.status
    if (!response.ok) {
      const refused = refusals.find(([words]) => words.test(text))
      if (refused) throw new ShopifyError(refused[1], { status })
      if (status === 404) throw new ShopifyError('unknown_store', { status })
      if (status === 429) throw new ShopifyError('rate_limited', { status })
      // Only a plain no is a refused key (the owner is told then): a busy
      // or guarded address (403, 408, 425, 430…) is tried again later.
      throw new ShopifyError(
        status === 400 || status === 401 ? 'rejected' : 'unavailable',
        { status }
      )
    }
    const answer = parse(text) as { access_token?: unknown; scope?: unknown }
    if (
      typeof answer?.access_token !== 'string' ||
      !/^[\x21-\x7e]{8,2000}$/.test(answer.access_token)
    )
      throw new ShopifyError('invalid_response', { status })
    return {
      value: answer.access_token,
      scopes:
        typeof answer.scope === 'string'
          ? answer.scope
              .split(/[\s,]+/)
              .filter((s) => /^[a-z_]{3,60}$/.test(s))
              .slice(0, 200)
          : []
    }
  }

  /** This run's token; a new one when Shopify stopped taking `refused`. */
  private async granted(refused?: string) {
    if (refused && (await this.token)?.value === refused) this.token = undefined
    this.token ??= this.access()
    try {
      return await this.token
    } catch (error) {
      this.token = undefined
      throw error
    }
  }

  /** What the owner's app may do on this store, as Shopify granted it. */
  async scopes(): Promise<string[]> {
    return (await this.granted()).scopes
  }

  async ask(document: string, variables: Record<string, unknown> = {}) {
    if (!isStoreRead(document)) throw new Error('Only the fixed store reads')
    return this.send(document, variables)
  }

  async change(document: string, variables: Record<string, unknown>) {
    if (!isStoreChange(document)) throw new Error('Only the fixed store change')
    return this.send(document, variables)
  }

  /** Sent again only when Shopify turned it away before doing anything. */
  private async send(document: string, variables: Record<string, unknown>) {
    let { value } = await this.granted()
    let renewed = false
    for (let tries = 0; ; tries++) {
      const { response, text } = await this.post(
        `/admin/api/${shopifyApiVersion}/graphql.json`,
        {
          'content-type': 'application/json',
          'x-shopify-access-token': value
        },
        JSON.stringify({ query: document, variables })
      )
      const status = response.status
      let waitMs: number | null = null
      // Shopify may end a token early: one new one, then it is a refusal.
      if (status === 401 && !renewed) {
        renewed = true
        value = (await this.granted(value)).value
        continue
      }
      if (status === 429)
        waitMs = (retryAfterSeconds(response.headers) ?? 2) * 1000
      else if (!response.ok)
        throw new ShopifyError(
          status === 401
            ? 'rejected'
            : status === 403
              ? 'missing_access'
              : status === 404
                ? 'unknown_store'
                : status >= 500 || status === 402 || status === 423
                  ? 'unavailable'
                  : 'invalid_response',
          { status }
        )
      else {
        const answer = parse(text) as Answer | null
        const code = errorCode(answer)
        if (code === null) {
          if (!answer || typeof answer.data !== 'object' || !answer.data)
            throw new ShopifyError('invalid_response', { status })
          return answer.data
        }
        if (code !== 'THROTTLED')
          throw new ShopifyError(
            code === 'ACCESS_DENIED'
              ? 'missing_access'
              : code === 'INTERNAL_SERVER_ERROR' || code === 'TIMEOUT'
                ? 'unavailable'
                : 'invalid_response',
            { status, code: safeToken(code) }
          )
        waitMs = refillMs(answer)
      }
      if (tries >= 8 || this.now() + waitMs > this.waitUntil)
        throw new ShopifyError('rate_limited', { status, waitMs })
      await this.sleep(waitMs)
    }
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The first error's code, '' when it has none, null without an error. */
function errorCode(answer: Answer | null): string | null {
  const errors = answer?.errors
  if (!errors || (Array.isArray(errors) && !errors.length)) return null
  const code = Array.isArray(errors) ? errors[0]?.extensions?.code : ''
  return typeof code === 'string' ? code : ''
}

/** How long until the store's allowance covers the question again. */
function refillMs(answer: Answer | null) {
  const cost = answer?.extensions?.cost
  const rate = Number(cost?.throttleStatus?.restoreRate)
  const missing =
    Number(cost?.requestedQueryCost) -
    Number(cost?.throttleStatus?.currentlyAvailable)
  return rate > 0 && missing > 0
    ? Math.min(30_000, Math.ceil((missing / rate) * 1000) + 100)
    : 2_000
}
