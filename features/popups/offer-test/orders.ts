import 'server-only'
import { z } from 'zod'
import { logger } from '@/lib/logger'
import {
  findStoreMetrics,
  readPages,
  type MorePages
} from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  orderValue,
  readCustomerEvents
} from '@/lib/providers/klaviyo/customers'
import { untyped } from '../data'
import { liveKlaviyoClient, type Db } from '../lists'
import type { SideKey, TestOrders } from './model'

/**
 * POP-OFFER-TEST-001: what the people who signed up on each side of an
 * offer test ordered afterwards, read from the store's own Klaviyo (GET
 * only). Sign-ups alone favour the bigger discount; orders show what it
 * brought. Numbers are saved only when everything was read: a part that is
 * missing would make one side look worse than it is.
 */

type Person = { email: string; arm: SideKey; at: string }
type Due = { id: string; tenant: string; startedAt: string; people: Person[] }

/** Addresses asked for at once (Klaviyo takes at most 100). */
const perRead = 50
/** The database hands over at most this many sign-ups of one test. */
const maxPeople = 5_000
const maxOrderPages = 30
const callMs = 5_000

const profileRecord = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,64}$/),
  attributes: z.object({ email: z.string().nullish() })
})

/** One filter value; an address with a quote or backslash is never sent. */
const quotable = (email: string) => !/["\\\s]/.test(email)

export const profilesPath = (emails: readonly string[]) =>
  `/api/profiles?fields[profile]=email&page[size]=100&filter=${encodeURIComponent(
    `any(email,[${emails.map((e) => `"${e}"`).join(',')}])`
  )}`

/** Klaviyo's ids for these addresses; one it does not know has no order. */
async function profileIds(
  client: KlaviyoClient,
  emails: readonly string[],
  more: MorePages
): Promise<Map<string, string> | null> {
  const out = new Map<string, string>()
  const asked = emails.filter(quotable)
  for (let i = 0; i < asked.length; i += perRead) {
    if (!more()) return null
    const read = await readPages(
      client,
      profilesPath(asked.slice(i, i + perRead)),
      'profiles:read',
      2,
      more,
      (body) => ({
        records: body.data.flatMap((raw) => {
          const p = profileRecord.safeParse(raw)
          return p.success ? [p.data] : []
        }),
        skipped: 0
      })
    )
    if (!read.complete) return null
    for (const p of read.records)
      if (p.attributes.email) out.set(p.attributes.email.toLowerCase(), p.id)
  }
  return out
}

/** Both sides' orders after each sign-up, or null when not all was read. */
export async function readTestOrders(
  client: KlaviyoClient,
  test: Pick<Due, 'startedAt' | 'people'>,
  currency: string | null,
  more: MorePages
): Promise<TestOrders | null> {
  const metrics = await findStoreMetrics(client, more)
  if (!metrics.placedOrder || !more()) return null
  const ids = await profileIds(
    client,
    test.people.map((p) => p.email),
    more
  )
  if (!ids || !more()) return null
  const orders = await readCustomerEvents(
    client,
    metrics.placedOrder,
    new Date(test.startedAt),
    ['$value'],
    maxOrderPages,
    more
  )
  if (!orders.complete) return null
  const side = new Map<string, { arm: SideKey; from: number }>()
  for (const p of test.people) {
    const id = ids.get(p.email.toLowerCase())
    if (id) side.set(id, { arm: p.arm, from: Date.parse(p.at) })
  }
  const none = () => ({ people: 0, orders: 0, value: 0 })
  const out: TestOrders = { a: none(), b: none(), currency }
  const buyers = new Set<string>()
  for (const order of orders.records) {
    const who = side.get(order.profile)
    if (!who || order.at < who.from) continue
    const s = out[who.arm]
    s.orders++
    s.value += orderValue(order.props)
    if (!buyers.has(order.profile)) s.people++
    buyers.add(order.profile)
  }
  for (const key of ['a', 'b'] as const)
    out[key].value = Math.round(out[key].value * 100) / 100
  return out
}

async function currencyOf(db: Db, tenantId: string) {
  const { data } = await db
    .from('workspace_connections')
    .select('account_currency')
    .eq('tenant_id', tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  const code = data?.account_currency
  return code && /^[A-Z]{3}$/.test(code) ? code : null
}

/** One scheduled run: a few tests, each at most every six hours. */
export async function runOfferTestOrders(
  db: Db,
  options: {
    deadline: number
    client?: (
      tenantId: string
    ) => Promise<{ client: KlaviyoClient } | { error: string }>
  }
): Promise<{ read: number; saved: number }> {
  const result = { read: 0, saved: 0 }
  // One request may still be on its way when the time is up.
  const more = () => Date.now() < options.deadline - callMs
  const connect =
    options.client ??
    ((tenantId: string) =>
      liveKlaviyoClient(db, tenantId, process.env, callMs, 'worker'))
  while (more()) {
    // One at a time: a test that is claimed waits six hours.
    const { data, error } = await untyped(db).rpc('claim_popup_offer_orders', {
      max: 1
    })
    if (error) {
      logger.warn('popups.offer_orders_unavailable', { code: error.code })
      return result
    }
    const due = (Array.isArray(data) ? data[0] : null) as Due | null
    if (!due) return result
    result.read++
    // The list was cut: a part of the orders is never shown as all.
    if (due.people.length >= maxPeople) continue
    try {
      const live = await connect(due.tenant)
      if ('error' in live) continue
      const orders = await readTestOrders(
        live.client,
        due,
        await currencyOf(db, due.tenant),
        more
      )
      if (!orders) continue
      const saved = await untyped(db).rpc('save_popup_offer_orders', {
        test: due.id,
        orders
      })
      if (!saved.error) result.saved++
    } catch (e) {
      logger.warn('popups.offer_orders_failed', {
        kind: e instanceof KlaviyoError ? e.kind : 'unknown'
      })
    }
  }
  return result
}
