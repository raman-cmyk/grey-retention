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
  readLongHistory,
  readGroups
} from '@/lib/providers/klaviyo/customers'
import { journeyPeople } from '@/features/journey/people'
import { readJourneyEvents, readWhole } from '@/features/journey/people-read'
import { readBillCheck } from './bill-check'
import { buildInsights, type CustomerData } from './insights'
import { insightsDb } from './insights-db'
import type { StoredInsights } from './stored'

type Db = SupabaseClient<Database>

const dayMs = 86_400_000
/** Days of orders and of clicks a read asks for. */
export const orderDays = 730
export const clickDays = 180
/**
 * A read starts no new Klaviyo request after this long; with one last
 * request (`insightsCallMs`) and the save it ends inside the page's 120
 * seconds (`maxDuration`), of which reading the flows may take 35, and
 * inside the claim's 3 minutes, so a read is always recorded or failed.
 */
export const readBudgetMs = 60_000
/** The longest one Klaviyo request may take. */
export const insightsCallMs = 8_000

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
  const none = { records: [], complete: false, skipped: 0 }
  // The cheap reads first: segments, lists and the metrics.
  const segments = await readGroups(client, 'segments', more)
  const lists = more() ? await readGroups(client, 'lists', more) : null
  const metrics = await findStoreMetrics(client, more)
  // AUD-HOME-002: the bill check is a few small requests; before the events.
  const bill = more()
    ? await readBillCheck(client, metrics, currency, now, more)
    : undefined
  /** One metric's events, none once the time is used up. */
  const events = (
    metric: string,
    days: number,
    fields: readonly string[],
    pages: number,
    go = more
  ) =>
    go()
      ? readCustomerEvents(
          client,
          metric,
          new Date(now - days * dayMs),
          fields,
          pages,
          go
        )
      : Promise.resolve(none)
  const orders = metrics.placedOrder
    ? more()
      ? await readLongHistory(
          client,
          metrics.placedOrder,
          new Date(now - orderDays * dayMs),
          now,
          orderFields,
          maxOrderPages,
          more
        )
      : none
    : { records: [], complete: true, skipped: 0 }
  // FLOW-112: the people on the Flows page, before the clicks so they are not
  // the first thing lost, and in half of what is left so the clicks are not
  // either. Never the reason the numbers above are lost.
  const share = clock() + (deadline - clock()) / 2
  const journey = await readJourneyEvents(
    client,
    now,
    () => clock() < share,
    metrics.placedOrders.filter((id) => id !== metrics.placedOrder)
  )
  // Orders without a customer would leave people out of their group.
  if (!readWhole(orders)) journey.orders.complete = false
  // The clicks may use half of what is left: the refunds come after them.
  const halfway = clock() + (deadline - clock()) / 2
  const early = () => clock() < halfway
  const clicks = metrics.clickedEmail
    ? await events(metrics.clickedEmail, clickDays, [], maxClickPages, early)
    : null
  const refunds = metrics.refundedOrder
    ? await events(metrics.refundedOrder, orderDays, [], maxRefundPages)
    : null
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
    // Clicks not read in time say nothing (never "nobody clicked").
    clicks:
      clicks && clicks.records.length
        ? clicks.records.map((c) => ({ profile: c.profile, at: c.at }))
        : clicks?.complete
          ? []
          : null,
    clicksComplete: clicks?.complete ?? true,
    clickDays,
    refunds:
      refunds && (refunds.complete || refunds.records.length)
        ? refunds.records.map((r) => ({ profile: r.profile, at: r.at }))
        : null,
    segments: segments.records,
    lists: lists
      ? lists.records.map(({ id, name, people }) => ({ id, name, people }))
      : null,
    ...(bill ? { bill } : {}),
    journey
  }
}

/** What is stored from a read: the insights, or the segments alone. */
export function storedFrom(data: CustomerData): StoredInsights {
  const insights: StoredInsights = buildInsights(data) ?? {
    v: 1,
    empty: true,
    readAt: new Date(data.now).toISOString(),
    segments: data.segments,
    lists: data.lists
  }
  return {
    ...insights,
    ...(data.bill ? { bill: data.bill } : {}),
    people: journeyPeople(data, data.journey ?? null)
  }
}

/** Where a workspace's read goes: its live account, or why it is not read. */
async function liveConnection(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv
): Promise<{ currency: string | null } | null> {
  if (klaviyoMode(env) !== 'live' || !revisionOk(env)) return null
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
    return null
  const currency = connection.data.account_currency
  return { currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null }
}

const failures: Record<string, string> = {
  bad_key: 'bad_key',
  missing_scope: 'missing_scope',
  rate_limited: 'rate_limited',
  unavailable: 'unavailable'
}

/** A database error's code, safe to log (never its message). */
const codeOf = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,12}$/.test(code)
    ? code
    : 'none'
}

/**
 * One workspace's read, when its claim allows it (at most one at a time,
 * again after 12 hours, or 1 while its people are not counted): reads Klaviyo, stores the sums. The claim is
 * taken before the key is read, so a fresh read costs one cheap query.
 * Never throws.
 */
export async function refreshCustomerInsights(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env,
  now: () => number = Date.now
): Promise<'read' | 'skipped' | 'failed'> {
  let token: string | null = null
  try {
    const live = await liveConnection(db, tenantId, env)
    if (!live) return 'skipped'
    const claim = await insightsDb(db).rpc('claim_customer_insights_read', {
      t: tenantId
    })
    if (claim.error) throw claim.error
    if (!claim.data) return 'skipped'
    token = claim.data
    const key = await db.rpc('klaviyo_api_key', { t: tenantId })
    if (key.error) throw key.error
    if (!key.data) throw new KlaviyoError('bad_key', { endpoint: 'key' })
    const client = klaviyoClient(key.data, {
      maxWaits: 0,
      timeoutMs: insightsCallMs
    })
    const data = await readCustomerData(client, live.currency, now())
    const saved = await insightsDb(db).rpc('record_customer_insights', {
      t: tenantId,
      token,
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
        : { code: codeOf(error) })
    })
    if (token) {
      const failed = await insightsDb(db)
        .rpc('fail_customer_insights_read', { t: tenantId, token, reason })
        .then(
          (r) => r.error,
          (e: unknown) => e
        )
      if (failed)
        logger.warn('Customer insights failure not recorded', {
          code: codeOf(failed)
        })
    }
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
