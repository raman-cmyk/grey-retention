import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { discountCap } from './cap'
import {
  readShopperOffers,
  shopperGroups,
  type OfferPlan,
  type ShopperGroup,
  type ShopperOffer
} from './plan'
import { SupabaseOfferSource, type ManagedCode } from './source'
import { offerSuggestions, type OfferSuggestion } from './suggestions'

/** A popup live now and what it gives, for "your live popup still gives". */
export type LivePopupOffer = {
  id: string
  name: string
  /** The offer's or code's id; null when it gives nothing. */
  offerId: string | null
  label: string | null
  /** What other shoppers get in it, by group. */
  groups: Partial<Record<ShopperGroup, string>>
  /** The owner picked one offer for this popup alone. */
  oneOffer: boolean
}

/** "What can GROS offer shoppers?": setup's step and Brand's Offers part. */
export type OffersView = {
  /** ISO code of the store's currency; null when Klaviyo did not say. */
  currency: string | null
  /** As the owner typed it. */
  maxDiscountPercent: number | null
  /** The biggest percent usable now (their margin floor may allow less). */
  capPercent: number | null
  limitRevision: number
  codes: ManagedCode[]
  offers: ShopperOffer[]
  plan: OfferPlan | null
  suggestions: OfferSuggestion[]
  live: LivePopupOffer[]
}

type Untyped = {
  from(table: string): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): {
        eq(
          column: string,
          value: string
        ): {
          limit(n: number): PromiseLike<{
            data: Record<string, unknown>[] | null
            error: unknown
          }>
        }
      }
    }
  }
}

/** The popups live now, from what they went live with. */
export async function livePopupOffers(
  client: SupabaseClient<Database>,
  tenantId: string
): Promise<LivePopupOffer[] | null> {
  const { data, error } = await (client as unknown as Untyped)
    .from('brand_popups')
    .select('id,name,published_payload')
    .eq('tenant_id', tenantId)
    .eq('status', 'published')
    .limit(20)
  if (error || !data) return null
  return data.map((row) => {
    const payload = row.published_payload as {
      reward?: Record<string, unknown> | null
      groups?: Record<string, { reward?: Record<string, unknown> | null }>
      oneOffer?: boolean
    } | null
    const reward = payload?.reward ?? null
    const idOf = (r: Record<string, unknown> | null | undefined) =>
      r?.offerId ?? r?.codeId
    const id = idOf(reward)
    const groups: LivePopupOffer['groups'] = {}
    for (const { key } of shopperGroups) {
      const own = idOf(payload?.groups?.[key]?.reward)
      if (typeof own === 'string') groups[key] = own
    }
    return {
      id: String(row.id),
      name: String(row.name),
      offerId: typeof id === 'string' ? id : null,
      label: typeof reward?.label === 'string' ? reward.label : null,
      groups,
      oneOffer: payload?.oneOffer === true
    }
  })
}

async function currencyOf(db: SupabaseClient<Database>, tenantId: string) {
  const { data } = await db
    .from('workspace_connections')
    .select('account_currency')
    .eq('tenant_id', tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  const currency = data?.account_currency
  return currency && /^[A-Z]{3}$/.test(currency) ? currency : null
}

/** What the readers saw the store promise, in its own words. */
async function seenOffers(db: SupabaseClient<Database>, tenantId: string) {
  const { data } = await db
    .from('brand_findings')
    .select('statement,evidence')
    .eq('tenant_id', tenantId)
    .in('topic', ['promotion', 'free_shipping'])
    .is('superseded_at', null)
    .order('confidence', { ascending: false })
    .limit(40)
  return (data ?? []).map((f) => {
    const quote = (f.evidence as { quote?: unknown } | null)?.quote
    return typeof quote === 'string' ? quote : f.statement
  })
}

/**
 * Everything the offers screen shows; null when the owner's own offers or
 * limits could not be read. The currency, what GROS found and the live
 * popups only help: without them the screen still works.
 */
export async function offersView(context: {
  tenantId: string
}): Promise<OffersView | null> {
  if (getServerEnvironment().AUTH_MODE === 'demo') return null
  const db = await createClient()
  if (!db) return null
  const t = context.tenantId
  const soft = <T>(work: Promise<T>, fallback: T) =>
    work.catch((error: unknown) => {
      logger.warn('offers.view_part_unavailable', {
        error: error instanceof Error ? error.message : 'unknown'
      })
      return fallback
    })
  const [managed, shopper, currency, seen, live] = await Promise.all([
    new SupabaseOfferSource(db).managed(t),
    readShopperOffers(db, t),
    soft(currencyOf(db, t), null),
    soft(seenOffers(db, t), []),
    soft(livePopupOffers(db, t), null)
  ])
  if (!managed || !shopper) return null
  const codes = managed.codes.filter((c) => !c.ended)
  return {
    currency,
    maxDiscountPercent: managed.maxDiscountPercent,
    capPercent: discountCap(managed).maxDiscountPercent,
    limitRevision: managed.revision,
    codes,
    offers: shopper.offers,
    plan: shopper.plan,
    suggestions: offerSuggestions(seen, {
      labels: [
        ...shopper.offers.map((o) => o.label),
        ...codes.map((c) => `${c.percent}% off`)
      ],
      codes: [
        ...codes.map((c) => c.code),
        ...shopper.offers.flatMap((o) => (o.code ? [o.code] : []))
      ]
    }),
    live: live ?? []
  }
}
