import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { IdeaProduct } from './next-ideas'

const dayMs = 86_400_000

/**
 * The products a campaign may be about, with the day each came on sale or
 * back in stock. A sold-out one is left out; when the stock cannot be read
 * this throws, because nothing is suggested on a guess.
 */
export async function withMoments(
  db: SupabaseClient<Database>,
  tenantId: string,
  now: number
): Promise<<T extends { id: string }>(products: T[]) => (T & IdeaProduct)[]> {
  const since = new Date(now - 60 * dayMs).toISOString()
  const [dated, empty] = await Promise.all([
    db
      .from('products')
      // The generated types do not know the newest column yet.
      .select('id,launched_at,restocked_at' as 'id,launched_at')
      .eq('tenant_id', tenantId)
      .eq('source', 'klaviyo')
      .is('retired_at', null)
      .or(`launched_at.gte.${since},restocked_at.gte.${since}`)
      .order('launched_at', { ascending: false, nullsFirst: false })
      .limit(1000),
    db
      .from('products')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('source', 'klaviyo')
      .is('retired_at', null)
      .eq('featurable', true)
      .eq('stock_known', true)
      .lte('stock', 0)
      .order('bestseller_rank', { ascending: true, nullsFirst: false })
      .limit(1000)
  ])
  // Unknown stock could be none: nothing is suggested on a guess.
  if (empty.error) throw empty.error
  const soldOut = new Set(empty.data.map((p) => p.id))
  const dates = new Map(
    (
      (dated.data ?? []) as unknown as {
        id: string
        launched_at: string | null
        restocked_at: string | null
      }[]
    ).map((p) => [p.id, p])
  )
  return (products) =>
    products
      .filter((p) => !soldOut.has(p.id))
      .map((p) => ({
        ...p,
        launchedAt: dates.get(p.id)?.launched_at,
        restockedAt: dates.get(p.id)?.restocked_at
      })) as never
}
