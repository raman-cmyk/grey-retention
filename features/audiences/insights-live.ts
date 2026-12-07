import 'server-only'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { klaviyoMode, revisionOk } from '@/features/connections/live-klaviyo'
import { findStoreMetrics } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  klaviyoClient,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  maxClickPages,
  maxOrderPages,
  maxRefundPages,
  orderDiscounted,
  orderFields,
  orderItems,
  orderValue,
  readCustomerEvents,
  readGroups
} from '@/lib/providers/klaviyo/customers'
import { buildInsights, type CustomerData } from './insights'
import { insightsDb } from './insights-db'
import type { StoredInsights } from './stored'

type Db = SupabaseClient<Database>

const dayMs = 86_400_000
/** Days of orders and of clicks a read asks for. */
export const orderDays = 730
export const clickDays = 180
/** A read starts no new Klaviyo request after this long. */
export const readBudgetMs = 45_000
/** The longest one Klaviyo request may take. */
export const insightsCallMs = 12_000

/**
 * Everything the insights need from one Klaviyo account, read within
 * `budgetMs`: Placed Order (two years), Clicked Email (180 days), Refunded
 * Order, segments and lists. Where time runs out, what was read is kept
 * and the page says how far back it goes.
 */
export async function readCustomerData(
  client: KlaviyoClient,
  currency: string | null,
  now: number,
  budgetMs = readBudgetMs,
  clock: () => number = Date.now
): Promise<CustomerData> {
  const deadline = clock() + budgetMs
  const more = () => clock() < deadline
  const metrics = await findStoreMetrics(client, more)
  const orders = metrics.placedOrder
    ? await readCustomerEvents(
        client,
        metrics.placedOrder,
        new Date(now - orderDays * dayMs),
        orderFields,
        maxOrderPages,
        more
      )
    : { records: [], complete: true, skipped: 0 }
  const clicks = metrics.clickedEmail
    ? await readCustomerEvents(
        client,
        metrics.clickedEmail,
        new Date(now - clickDays * dayMs),
        [],
        maxClickPages,
        more
      )
    : null
  const refunds = metrics.refundedOrder
    ? await readCustomerEvents(
        client,
        metrics.refundedOrder,
        new Date(now - orderDays * dayMs),
        [],
        maxRefundPages,
        more
      )
    : null
  const segments = await readGroups(client, 'segments', () => true)
  const lists = await readGroups(client, 'lists', () => true)
  return {
    now,
    currency,
    orders: orders.records.map((o) => ({
      profile: o.profile,
      at: o.at,
      value: orderValue(o.props),
      items: orderItems(o.props),
      discounted: orderDiscounted(o.props)
    })),
    ordersComplete: orders.complete,
    windowDays: orderDays,
    clicks:
      clicks?.records.map((c) => ({ profile: c.profile, at: c.at })) ?? null,
    clicksComplete: clicks?.complete ?? true,
    clickDays,
    refunds:
      refunds?.records.map((r) => ({ profile: r.profile, at: r.at })) ?? null,
    segments: segments.records,
    lists: lists.records.map(({ id, name, people }) => ({ id, name, people }))
  }
}

/** What is stored from a read: the insights, or the segments alone. */
export function storedFrom(data: CustomerData): StoredInsights {
  return (
    buildInsights(data) ?? {
      v: 1,
      empty: true,
      readAt: new Date(data.now).toISOString(),
      segments: data.segments,
      lists: data.lists
    }
  )
}

/** The live client for a workspace, or why there is none. */
export async function insightsSourceFor(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<
  | { kind: 'live'; client: KlaviyoClient; currency: string | null }
  | { kind: 'off'; reason: string }
> {
  if (klaviyoMode(env) !== 'live') return { kind: 'off', reason: 'klaviyo_off' }
  if (!revisionOk(env)) return { kind: 'off', reason: 'klaviyo_revision' }
  const connection = await db
    .from('workspace_connections')
    .select('mode,status,account_currency')
    .eq('tenant_id', tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  if (connection.error) throw connection.error
  if (
    connection.data?.status !== 'connected' ||
    connection.data.mode !== 'live'
  )
    return { kind: 'off', reason: 'klaviyo_not_connected' }
  const key = await db.rpc('klaviyo_api_key', { t: tenantId })
  if (key.error) throw key.error
  if (!key.data) return { kind: 'off', reason: 'klaviyo_no_key' }
  const currency = connection.data.account_currency
  return {
    kind: 'live',
    client: klaviyoClient(key.data, { maxWaits: 0, timeoutMs: insightsCallMs }),
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null
  }
}

const failures: Record<string, string> = {
  bad_key: 'bad_key',
  missing_scope: 'missing_scope',
  rate_limited: 'rate_limited',
  unavailable: 'unavailable'
}

/**
 * One workspace's read, when its claim allows it (at most one at a time,
 * again after 12 hours): reads Klaviyo, stores the sums. Never throws.
 */
export async function refreshCustomerInsights(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env,
  now: () => number = Date.now
): Promise<'read' | 'skipped' | 'failed'> {
  try {
    const source = await insightsSourceFor(db, tenantId, env)
    if (source.kind === 'off') return 'skipped'
    const claim = await insightsDb(db).rpc('claim_customer_insights_read', {
      t: tenantId
    })
    if (claim.error) throw claim.error
    if (!claim.data) return 'skipped'
    try {
      const data = await readCustomerData(source.client, source.currency, now())
      const saved = await insightsDb(db).rpc('record_customer_insights', {
        t: tenantId,
        insights: storedFrom(data) as unknown as Json
      })
      if (saved.error) throw saved.error
      return 'read'
    } catch (error) {
      const reason =
        error instanceof KlaviyoError
          ? (failures[error.kind] ?? 'failed')
          : 'failed'
      logger.warn('Customer insights read failed', {
        reason,
        ...(error instanceof KlaviyoError
          ? {
              endpoint: error.details.endpoint,
              status: error.details.status ?? 0
            }
          : {})
      })
      await insightsDb(db).rpc('fail_customer_insights_read', {
        t: tenantId,
        reason
      })
      return 'failed'
    }
  } catch {
    logger.warn('Customer insights read could not start')
    return 'failed'
  }
}

/** The read, after the page is sent (`after`): the page never waits for it. */
export function readCustomerInsightsSoon(
  db: Db | null,
  tenantId: string,
  schedule: (task: () => Promise<unknown>) => void = after
) {
  if (!db) return
  schedule(() => refreshCustomerInsights(db, tenantId))
}
