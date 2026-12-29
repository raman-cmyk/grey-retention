import 'server-only'
import { z } from 'zod'
import { readPages, type MorePages, type PagedRead } from './catalog'
import { KlaviyoError, type KlaviyoClient } from './client'

/**
 * AUD-INSIGHTS-001: the reads behind the Audiences page's customer
 * insights. GET only (the write lock lets them through). Each event keeps
 * its customer's Klaviyo id for the sums worked out in code; nothing here
 * reads a name, an email address or any other personal field.
 */

/** Orders read per page (Klaviyo allows 1,000 events a page). */
export const eventPageSize = 1000
/** At most this many pages of orders for each part of the time asked for. */
export const maxOrderPages = 40
/** Orders are read in this many parts of the time at once. */
export const orderParts = 4
/** At most this many pages of clicks and of refunds. */
export const maxClickPages = 15
export const maxRefundPages = 3
/** Segments and lists come 10 a page when their size is asked for. */
export const maxGroupPages = 10

export type CustomerEvent = {
  profile: string
  at: number
  props: Record<string, unknown>
}

const kid = /^[A-Za-z0-9]{1,64}$/
const after = (since: Date) => since.toISOString().replace(/\.\d{3}Z$/, 'Z')

/** The address of one metric's events since `since` (and before `until`), newest first. */
export function customerEventsPath(
  metricId: string,
  since: Date,
  fields: readonly string[],
  until?: Date
) {
  if (!kid.test(metricId))
    throw new KlaviyoError('invalid_response', { endpoint: '/api/metrics/' })
  const wanted = ['datetime', ...fields.map((f) => `event_properties.${f}`)]
  return (
    `/api/events?fields[event]=${encodeURIComponent(wanted.join(','))}` +
    `&filter=${encodeURIComponent(`equals(metric_id,"${metricId}"),greater-than(datetime,${after(since)})${until ? `,less-or-equal(datetime,${after(until)})` : ''}`)}` +
    `&sort=-datetime&page[size]=${eventPageSize}`
  )
}

const eventRecord = z.object({
  type: z.literal('event'),
  attributes: z.object({
    datetime: z.iso.datetime({ offset: true }),
    event_properties: z.record(z.string(), z.unknown()).nullish()
  }),
  relationships: z.object({
    profile: z.object({
      data: z.object({ id: z.string().min(1).max(64) }).nullable()
    })
  })
})

/** One metric's events, each with its customer's id; others are skipped. */
export function readCustomerEvents(
  client: KlaviyoClient,
  metricId: string,
  since: Date,
  fields: readonly string[],
  maxPages: number,
  more: MorePages,
  until?: Date
): Promise<PagedRead<CustomerEvent>> {
  return readPages(
    client,
    customerEventsPath(metricId, since, fields, until),
    'events:read',
    maxPages,
    more,
    (body) => {
      let skipped = 0
      const records = body.data.flatMap((raw): CustomerEvent[] => {
        const e = eventRecord.safeParse(raw)
        const profile = e.success ? e.data.relationships.profile.data?.id : null
        if (!e.success || !profile) {
          skipped++
          return []
        }
        return [
          {
            profile,
            at: Date.parse(e.data.attributes.datetime),
            props: e.data.attributes.event_properties ?? {}
          }
        ]
      })
      return { records, skipped }
    }
  )
}

/**
 * FLOW-JOURNEY-001: the same events, read in `orderParts` parts of the time
 * at once, so a long history fits in one read. Newest first and without a
 * hole: past a part that was not read to its end, older ones are left out.
 * An older part that Klaviyo is too busy for only shortens the history.
 */
export async function readLongHistory(
  client: KlaviyoClient,
  metricId: string,
  since: Date,
  now: number,
  fields: readonly string[],
  maxPages: number,
  more: MorePages
): Promise<PagedRead<CustomerEvent>> {
  const from = since.getTime()
  // Whole seconds: the address carries no smaller part.
  const edge = (part: number) =>
    new Date(
      Math.floor((now - ((now - from) * part) / orderParts) / 1000) * 1000
    )
  /** The newest part that was not finished: older ones have no use now. */
  let stopped = orderParts
  const parts = await Promise.all(
    Array.from({ length: orderParts }, (_, i) =>
      readCustomerEvents(
        client,
        metricId,
        i === orderParts - 1 ? since : edge(i + 1),
        fields,
        maxPages,
        () => i <= stopped && more(),
        i ? edge(i) : undefined
      ).then(
        (part) => {
          if (!part.complete) stopped = Math.min(stopped, i)
          return part
        },
        (error: unknown): PagedRead<CustomerEvent> => {
          stopped = Math.min(stopped, i ? i : -1)
          const busy =
            error instanceof KlaviyoError &&
            (error.kind === 'unavailable' || error.kind === 'rate_limited')
          if (!i || !busy) throw error
          return { records: [], complete: false, skipped: 0 }
        }
      )
    )
  )
  const cut = parts.findIndex((part) => !part.complete)
  const kept = cut < 0 ? parts : parts.slice(0, cut + 1)
  return {
    records: kept.flatMap((part) => part.records),
    complete: cut < 0,
    skipped: kept.reduce((sum, part) => sum + part.skipped, 0)
  }
}

/** A number Klaviyo may send as text ("119.96"). */
function amount(value: unknown) {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 10_000_000
    ? n
    : null
}

/** The product names of an order: Shopify's `Items` names, or another store's `Items` objects. */
export function orderItems(props: Record<string, unknown>): string[] {
  const items = Array.isArray(props.Items)
    ? props.Items
    : Array.isArray(props.ItemNames)
      ? props.ItemNames
      : []
  const names = items.flatMap((item) => {
    const name =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object'
          ? (item as Record<string, unknown>).ProductName
          : null
    return typeof name === 'string' && name.trim()
      ? [name.trim().slice(0, 120)]
      : []
  })
  return [...new Set(names)].slice(0, 30)
}

/** Whether a discount code was used; null when the order does not say. */
export function orderDiscounted(
  props: Record<string, unknown>
): boolean | null {
  const codes = props['Discount Codes'] ?? props.DiscountCodes
  if (Array.isArray(codes)) return codes.length > 0
  if (typeof props.DiscountCode === 'string')
    return props.DiscountCode.trim() !== ''
  const off = amount(props['Total Discounts'] ?? props.DiscountValue)
  return off === null ? null : off > 0
}

/** The fields of a Placed Order the insights use. */
export const orderFields = [
  '$value',
  'Items',
  'ItemNames',
  'Discount Codes',
  'Total Discounts'
] as const

export const orderValue = (props: Record<string, unknown>) =>
  amount(props.$value) ?? 0

const groupRecord = z.object({
  id: z.string().min(1).max(64),
  attributes: z.object({
    name: z.string().max(400),
    profile_count: z.number().int().nonnegative().nullish(),
    is_active: z.boolean().nullish(),
    is_starred: z.boolean().nullish()
  })
})

export type KlaviyoGroup = {
  id: string
  name: string
  people: number | null
  active: boolean
  starred: boolean
}

/**
 * The account's segments or lists with their sizes. Should Klaviyo refuse
 * the size (an older account), they are read again without it.
 */
export async function readGroups(
  client: KlaviyoClient,
  kind: 'segments' | 'lists',
  more: MorePages
): Promise<PagedRead<KlaviyoGroup>> {
  const type = kind === 'segments' ? 'segment' : 'list'
  const fields = kind === 'segments' ? 'name,is_active,is_starred' : 'name'
  const path = (sized: boolean) =>
    `/api/${kind}?fields[${type}]=${fields}` +
    (sized ? `&additional-fields[${type}]=profile_count` : '')
  const parse = (body: { data: unknown[] }) => {
    let skipped = 0
    const records = body.data.flatMap((raw): KlaviyoGroup[] => {
      const g = groupRecord.safeParse(raw)
      if (!g.success) {
        skipped++
        return []
      }
      return [
        {
          id: g.data.id,
          name: g.data.attributes.name.trim() || 'Untitled',
          people: g.data.attributes.profile_count ?? null,
          active: g.data.attributes.is_active ?? true,
          starred: g.data.attributes.is_starred ?? false
        }
      ]
    })
    return { records, skipped }
  }
  const scope = kind === 'segments' ? 'segments:read' : 'lists:read'
  try {
    return await readPages(
      client,
      path(true),
      scope,
      maxGroupPages,
      more,
      parse
    )
  } catch (error) {
    if (error instanceof KlaviyoError && error.kind === 'rejected')
      return readPages(client, path(false), scope, maxGroupPages, more, parse)
    throw error
  }
}
