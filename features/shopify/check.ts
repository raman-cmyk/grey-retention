import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { minorUnits } from '@/features/onboarding/catalog/clean'
import { ShopifyError } from '@/lib/providers/shopify/errors'
import {
  readCodes,
  readProductsNow,
  type CodeNow
} from '@/lib/providers/shopify/reads'
import { openStore, storeFailed, type OpenStore } from './connection'
import { shopifyMode } from './mode'
import { shopifyRpc } from './rpc'

type Db = SupabaseClient<Database>

/** One store's check, and the longest one question to it may take. */
export const checkMs = 20_000
const callMs = 6_000

export type StoreCheck =
  /** `whole`: Shopify answered about every saved product and code. */
  | { state: 'checked'; products: number; codes: number; whole: boolean }
  /** Not connected, or the owner's switch is off. */
  | { state: 'none' }
  /** Shopify refused the key: the owner connects again. */
  | { state: 'expired' }
  | { state: 'failed' }

type Options = {
  env?: NodeJS.ProcessEnv
  ms?: number
  now?: () => number
  open?: (db: Db, tenantId: string) => Promise<OpenStore | null>
}

/**
 * Asks the store what changes between catalog reads: whether each of the
 * owner's codes works, how many of each saved product are left, and its
 * price. What there was no time for is left as it was, and comes first the
 * next time (the longest unasked first).
 */
export async function checkStore(
  db: Db,
  tenantId: string,
  options: Options = {}
): Promise<StoreCheck> {
  const now = options.now ?? Date.now
  const started = now()
  const ms = options.ms ?? checkMs
  const until = started + ms
  const more = () => now() + callMs <= until
  // Many codes never take the products' time.
  const moreCodes = () => now() < started + ms / 2 && more()
  return withStore(db, tenantId, until, options, async (open) => {
    const [codes, products, catalog] = await Promise.all([
      db
        .from('discount_codes')
        .select('id,code')
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .order('store_checked_at' as 'created_at', {
          ascending: true,
          nullsFirst: true
        })
        .limit(200),
      db
        .from('products')
        .select('external_id')
        .eq('tenant_id', tenantId)
        .eq('source', 'klaviyo')
        .is('retired_at', null)
        .order('stock_observed_at', { ascending: true, nullsFirst: true })
        .order('bestseller_rank', { ascending: true, nullsFirst: false })
        .limit(500),
      db
        .from('catalog_status')
        .select('store_domain' as 'source')
        .eq('tenant_id', tenantId)
        .maybeSingle()
    ])
    if (codes.error || products.error || catalog.error)
      throw new Error('Saved products or codes unavailable')
    const said = await readCodes(
      open.store,
      codes.data.map((c) => c.code),
      moreCodes
    )
    const ids = products.data.flatMap(({ external_id: id }) =>
      id && /^[0-9]{1,20}$/.test(id) ? [id] : []
    )
    const found = await readProductsNow(open.store, ids, more)
    // A product Shopify no longer sells is sold out until the next catalog
    // read removes it, but only when the products came from this store: a
    // product known only from Klaviyo may be another shop's.
    const from = catalog.data as { store_domain?: unknown } | null
    const own = from?.store_domain === open.domain
    const stock = found.flatMap((p): StockNow[] => {
      if (p.gone || !p.online)
        return own
          ? [{ id: p.id, stock: 0, priceMinor: null, currency: null }]
          : []
      const priceMinor = Math.round(p.price * minorUnits(p.currency))
      return [
        {
          id: p.id,
          stock: p.stock,
          priceMinor: priceMinor <= 999_999_999 ? priceMinor : null,
          currency: p.currency
        }
      ]
    })
    const answers = codesNow(codes.data, said)
    return {
      stock,
      codes: answers,
      whole: answers.length === codes.data.length && found.length === ids.length
    }
  })
}

type StockNow = {
  id: string
  stock: number | null
  priceMinor: number | null
  currency: string | null
}

/**
 * A code the owner has just added: what the store says about it, `none`
 * without a store to ask, `failed` when it did not answer.
 */
export async function checkCode(
  db: Db,
  tenantId: string,
  code: string,
  options: Options = {}
): Promise<CodeNow | 'none' | 'failed'> {
  let said: CodeNow | undefined
  const done = await withStore(
    db,
    tenantId,
    (options.now ?? Date.now)() + (options.ms ?? callMs),
    options,
    async (open) => {
      const saved = await db
        .from('discount_codes')
        .select('id,code')
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .eq('code', code)
        .limit(1)
      if (saved.error) throw new Error('Saved code unavailable')
      const answers = await readCodes(open.store, [code])
      said = answers.get(code)
      return {
        stock: null,
        codes: codesNow(saved.data, answers),
        whole: said !== undefined
      }
    }
  )
  if (done.state === 'none') return 'none'
  return (done.state === 'checked' && said) || 'failed'
}

const codesNow = (
  saved: { id: string; code: string }[],
  said: Map<string, CodeNow>
) =>
  saved.flatMap(({ id, code }) => {
    const now = said.get(code)
    return now ? [{ id, ...now }] : []
  })

async function withStore(
  db: Db,
  tenantId: string,
  until: number,
  options: Options,
  ask: (
    open: OpenStore
  ) => Promise<{ stock: unknown; codes: unknown; whole: boolean }>
): Promise<StoreCheck> {
  let open: OpenStore | null = null
  try {
    open = options.open
      ? await options.open(db, tenantId)
      : await openStore(db, tenantId, {
          env: options.env,
          waitUntil: until - callMs,
          timeoutMs: callMs
        })
    if (!open) return { state: 'none' }
    const { whole, ...answers } = await ask(open)
    const saved = await shopifyRpc(db)('record_shopify_check', {
      t: tenantId,
      expected: open.revision,
      ...answers
    })
    if (saved.error)
      throw Object.assign(new Error('Check not saved'), {
        code: saved.error.code
      })
    const counts = saved.data as { products?: number; codes?: number } | null
    return {
      state: 'checked',
      products: counts?.products ?? 0,
      codes: counts?.codes ?? 0,
      whole
    }
  } catch (error) {
    if (error instanceof ShopifyError && open)
      return {
        state: await storeFailed(
          db,
          tenantId,
          open.revision,
          error,
          'Shopify check'
        )
      }
    logger.warn('Shopify check failed', {
      code:
        error instanceof ShopifyError
          ? error.kind
          : ((error as { code?: string }).code ?? 'unknown')
    })
    return { state: 'failed' }
  }
}

/** The hourly run, inside its route's 60 seconds. */
export const runMs = 50_000
const atOnce = 3

export type ShopifyCheckRun = {
  state: 'off' | 'done'
  checked: number
  expired: number
  failed: number
}

/**
 * Checks every connected store whose hour has come, three at a time, the
 * one waiting longest first, while there is time for another. Reads only.
 */
export async function runShopifyChecks(
  db: Db,
  options: Omit<Options, 'ms'> = {}
): Promise<ShopifyCheckRun> {
  const mode = shopifyMode(options.env)
  const run = { checked: 0, expired: 0, failed: 0 }
  if (mode === 'off') return { state: 'off', ...run }
  const now = options.now ?? Date.now
  const until = now() + runMs
  while (now() + checkMs <= until) {
    const due = await shopifyRpc(db)('claim_shopify_checks', {
      want_live: mode === 'live',
      lim: atOnce
    })
    if (due.error)
      throw Object.assign(new Error('Stores to check unavailable'), {
        code: due.error.code
      })
    const tenants = Array.isArray(due.data) ? (due.data as string[]) : []
    for (const { state } of await Promise.all(
      tenants.map((t) => checkStore(db, t, options))
    ))
      if (state === 'checked' || state === 'expired' || state === 'failed')
        run[state]++
    if (tenants.length < atOnce) break
  }
  logger.info('Shopify stores checked', run)
  return { state: 'done', ...run }
}
