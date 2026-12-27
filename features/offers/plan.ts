import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/**
 * POP-OFFER-202: the offers a store gives shoppers and the one a new
 * visitor gets, as the owner confirmed them while setting up (changed
 * later in Brand). Percent codes are `discount_codes`, under the biggest
 * discount; every other offer is a `ShopperOffer`, under the cost limit.
 * GROS never makes up an offer, its words or its code.
 */

export const shopperOfferKinds = [
  'amount',
  'shipping',
  'gift',
  'access'
] as const
export type ShopperOfferKind = (typeof shopperOfferKinds)[number]

export type ShopperOffer = {
  id: string
  kind: ShopperOfferKind
  /** The words shoppers see, as saved: "Free lip balm". */
  label: string
  /** Null: the store applies it by itself, or there is nothing to enter. */
  code: string | null
  /** What it costs the store per order. */
  cost: number
}

/** The longest words for an offer: they sit on the popup's cards. */
export const maxOfferLabel = 24

export const neverDiscountGroups = [
  { key: 'gift_cards', label: 'Gift cards' },
  { key: 'sale_items', label: 'Items already on sale' },
  { key: 'new_products', label: 'New products' }
] as const
export type NeverDiscount = (typeof neverDiscountGroups)[number]['key']

/**
 * Shoppers who can get something else than a new visitor, in the order the
 * popup looks: the first that fits is what they are. One offer per shopper.
 */
export const shopperGroups = [
  {
    key: 'bought',
    name: 'Bought before',
    who: 'Signed in to your store'
  },
  { key: 'big_cart', name: 'Big cart', who: 'A lot in the cart' },
  {
    key: 'leaving',
    name: 'About to leave',
    who: 'Closing the page, cart empty'
  }
] as const
export type ShopperGroup = (typeof shopperGroups)[number]['key']

/** A group's own offer; `over` is the cart amount, for a big cart only. */
export type GroupChoice = {
  group: ShopperGroup
  kind: 'code' | 'offer'
  id: string
  over: number | null
}

/** What the owner chose for a new visitor, by id. */
export type VisitorChoice =
  | { kind: 'code'; id: string }
  | { kind: 'offer'; id: string }
  | { kind: 'none' }

export type OfferPlan = {
  maxCost: number | null
  neverDiscount: NeverDiscount[]
  newVisitor: VisitorChoice
  /** Groups that get something else; one not here gets the same. */
  groups: GroupChoice[]
  revision: number
}

/** The saved offers and plan; `plan` is null until the owner confirms one. */
export type ShopperOffers = { offers: ShopperOffer[]; plan: OfferPlan | null }

/** May the store give this offer now? The database checks the same. */
export const offerWithinLimit = (
  offer: Pick<ShopperOffer, 'cost'>,
  maxCost: number | null
) => offer.cost === 0 || (maxCost !== null && offer.cost <= maxCost)

/** "Not valid on gift cards or items already on sale." */
export function neverDiscountWords(
  never: readonly NeverDiscount[]
): string | null {
  const names = neverDiscountGroups
    .filter((g) => never.includes(g.key))
    .map((g) => g.label.toLowerCase())
  if (!names.length) return null
  const last = names.pop()!
  return `Not valid on ${names.length ? `${names.join(', ')} or ` : ''}${last}.`
}

type Row = Record<string, unknown>

function toOffer(row: Row): ShopperOffer | null {
  const cost = Number(row.cost)
  return typeof row.id === 'string' &&
    typeof row.label === 'string' &&
    shopperOfferKinds.includes(row.kind as ShopperOfferKind) &&
    Number.isFinite(cost)
    ? {
        id: row.id,
        kind: row.kind as ShopperOfferKind,
        label: row.label,
        code: typeof row.code === 'string' ? row.code : null,
        cost
      }
    : null
}

function toGroup(row: Row): GroupChoice | null {
  const group = shopperGroups.find((g) => g.key === row.shopper_group)?.key
  const id = row.code_id ?? row.offer_id
  const over = row.over_amount == null ? null : Number(row.over_amount)
  if (!group || typeof id !== 'string' || (group === 'big_cart' && !over))
    return null
  return { group, kind: row.code_id ? 'code' : 'offer', id, over }
}

function toPlan(row: Row, groups: Row[]): OfferPlan | null {
  const choice: VisitorChoice | null =
    row.new_visitor === 'none'
      ? { kind: 'none' }
      : row.new_visitor === 'code' && typeof row.new_visitor_code === 'string'
        ? { kind: 'code', id: row.new_visitor_code }
        : row.new_visitor === 'offer' &&
            typeof row.new_visitor_offer === 'string'
          ? { kind: 'offer', id: row.new_visitor_offer }
          : null
  if (!choice) return null
  return {
    maxCost: row.max_cost == null ? null : Number(row.max_cost),
    neverDiscount: neverDiscountGroups
      .map((g) => g.key)
      .filter(
        (k) =>
          Array.isArray(row.never_discount) && row.never_discount.includes(k)
      ),
    newVisitor: choice,
    groups: groups.map(toGroup).filter((g): g is GroupChoice => g !== null),
    revision: Number(row.revision)
  }
}

type Untyped = {
  from(table: 'shopper_offers' | 'offer_plans' | 'offer_groups'): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): PromiseLike<{ data: Row[] | null; error: unknown }> & {
        eq(
          column: string,
          value: string
        ): PromiseLike<{ data: Row[] | null; error: unknown }>
      }
    }
  }
}

/**
 * Read with the caller's own client (row security decides); null when it
 * cannot be read, never "no offers". The new tables are reached untyped
 * until the next `pnpm supabase:types`.
 */
export async function readShopperOffers(
  client: SupabaseClient<Database>,
  tenantId: string
): Promise<ShopperOffers | null> {
  const db = client as unknown as Untyped
  const [offers, plan, groups] = await Promise.all([
    db
      .from('shopper_offers')
      .select('id,kind,label,code,cost')
      .eq('tenant_id', tenantId)
      .eq('status', 'active'),
    db
      .from('offer_plans')
      .select(
        'max_cost,never_discount,new_visitor,new_visitor_code,new_visitor_offer,revision'
      )
      .eq('tenant_id', tenantId),
    db
      .from('offer_groups')
      .select('shopper_group,code_id,offer_id,over_amount')
      .eq('tenant_id', tenantId)
  ])
  if (offers.error || plan.error || !offers.data || !plan.data) return null
  if (groups.error || !groups.data) return null
  const row = plan.data[0]
  return {
    offers: offers.data
      .map(toOffer)
      .filter((o): o is ShopperOffer => o !== null)
      .sort((a, b) => a.label.localeCompare(b.label)),
    plan: row ? toPlan(row, groups.data) : null
  }
}

/** Free words for an offer, checked the way the database checks them. */
export function parseOfferLabel(value: FormDataEntryValue | null) {
  if (typeof value !== 'string') return null
  const label = value.replace(/\s+/g, ' ').trim()
  return label.length >= 2 &&
    label.length <= maxOfferLabel &&
    !/[%<>{}]/.test(label)
    ? label
    : null
}

/** "8", "$8", "7.80": an amount of money of 0 or more; undefined when invalid, null when empty. */
export function parseMoney(
  value: FormDataEntryValue | null
): number | null | undefined {
  if (value === null || value === '') return null
  if (typeof value !== 'string') return undefined
  const text = value.trim().replace(/^[^\d.-]{1,3}/, '')
  if (!text && !value.trim()) return null
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return undefined
  const n = Number(text)
  return n <= 100_000 ? n : undefined
}
