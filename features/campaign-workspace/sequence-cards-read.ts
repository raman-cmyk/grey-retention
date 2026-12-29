import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { hexColor } from '@/features/brand-look/colors'
import { readOwnerLook } from '@/features/brand-look/choice'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import {
  originalFirstCards,
  sampleBrand,
  sequenceCards,
  sequenceShelf,
  cardPhotos,
  type CardBrand,
  type SavedCard,
  type SequenceCard,
  type SequenceShelf
} from './sequence-cards'

type Db = SupabaseClient<Database>

/** Every card with what super admins changed. Throws when unreadable. */
export async function readSequenceCards(
  db: Db
): Promise<{ cards: SequenceCard[]; first: string[] }> {
  const [saved, order] = await Promise.all([
    untyped(db).from('sequence_cards').select('playbook,card,revision'),
    untyped(db).from('sequence_card_order').select('first').maybeSingle()
  ])
  if (saved.error) throw saved.error
  if (order.error) throw order.error
  const rows = (saved.data ?? []) as unknown as {
    playbook: string
    card: unknown
    revision: number
  }[]
  const first = (order.data as { first?: unknown } | null)?.first
  return {
    cards: sequenceCards(
      rows.map(({ playbook, card, revision }): SavedCard => ({
        id: playbook,
        card,
        revision
      }))
    ),
    first:
      Array.isArray(first) && first.every((id) => typeof id === 'string')
        ? first
        : originalFirstCards
  }
}

const mostPhotos = 8
/** Read a few more: add-ons such as shipping protection often sell most. */
const photosRead = 3 * mostPhotos

/** The store's name, main color and best-selling products' photos. */
async function readCardBrand(
  db: Db,
  context: ClientRequestContext
): Promise<CardBrand> {
  const t = context.tenantId
  const [look, kit, status] = await Promise.all([
    readOwnerLook(db, t),
    db.from('brand_kits').select('colors').eq('tenant_id', t).maybeSingle(),
    db.from('catalog_status').select('live').eq('tenant_id', t).maybeSingle()
  ])
  const color = [look.mainColor, ...(kit.data?.colors ?? [])]
    .map((value) => (value ? hexColor(value) : null))
    .find((value) => value !== null)
  const products = status.data
    ? await db
        .from('products')
        .select('title,image_url')
        .eq('tenant_id', t)
        .eq('source', 'klaviyo')
        .eq('synthetic', status.data.live !== true)
        .eq('featurable', true)
        .is('retired_at', null)
        .not('image_url', 'is', null)
        .order('bestseller_rank', { ascending: true, nullsFirst: false })
        .order('title')
        .limit(photosRead)
    : null
  if (products?.error) throw products.error
  const photos = cardPhotos(products?.data ?? [])
  return {
    name: context.tenantName,
    color: color ?? sampleBrand.color,
    photos: photos.slice(0, mostPhotos)
  }
}

/**
 * The cards one store sees. They are a picture of what a sequence is, so a
 * part that cannot be read falls back (the original cards, the sample look)
 * and never stops the Campaigns page.
 */
export async function sequenceShelfData(
  context: ClientRequestContext
): Promise<{ shelf: SequenceShelf; brand: CardBrand }> {
  const fallback = { ...sampleBrand, name: context.tenantName }
  const db = await createClient().catch(() => null)
  if (!db || process.env.AUTH_MODE === 'demo')
    return { shelf: sequenceShelf(), brand: fallback }
  const warn = (part: string) => (error: unknown) => {
    logger.warn('Sequence cards part unreadable', {
      part,
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return null
  }
  const [cards, brand] = await Promise.all([
    readSequenceCards(db).catch(warn('cards')),
    readCardBrand(db, context).catch(warn('brand'))
  ])
  return {
    shelf: cards ? sequenceShelf(cards.cards, cards.first) : sequenceShelf(),
    brand: brand ?? fallback
  }
}
