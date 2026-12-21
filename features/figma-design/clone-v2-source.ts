import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { SupabaseOfferSource } from '@/features/plan/offers/source'
import { enforceCloneV2Plan } from './clone-v2'
import { readCloneRuntime } from './clone-stage-store'
/** Read authoritative tenant facts at the gate, including an approved offer omitted by the old planner. */
export async function enforceCurrentClonePlan(
  db: SupabaseClient<Database>,
  input: Parameters<typeof enforceCloneV2Plan>[0]
) {
  const config = await readCloneRuntime(db, input.tenantId)
  if (!config) return null
  const offers = await new SupabaseOfferSource(db).offers(input.tenantId)
  if (!offers)
    throw Error(
      'Exact clone blocked: G9: current approved offers are unavailable.'
    )
  const codes = offers.codes.filter(
    (c) => c.percent <= (offers.maxDiscountPercent ?? 0)
  )
  const requested =
    config.offerCode ??
    (input.rules as { offer?: { code?: string } } | undefined)?.offer?.code
  const selected = requested
    ? codes.find((c) => c.code.toLowerCase() === requested.toLowerCase())
    : codes.length === 1
      ? codes[0]
      : null
  if ((requested && !selected) || (!selected && codes.length > 1))
    throw Error(
      'Exact clone blocked: G9: select one current approved offer for clone_v2.'
    )
  const catalog = []
  for (let from = 0; ; from += 500) {
    const read = await db
      .from('products')
      .select('id,title,price_minor,compare_at_minor,retired_at,featurable')
      .eq('tenant_id', input.tenantId)
      .order('id')
      .range(from, from + 499)
    if (read.error || !read.data)
      throw Error(
        'Exact clone blocked: G9: current catalog facts are unavailable.'
      )
    catalog.push(...read.data)
    if (read.data.length < 500) break
  }
  return enforceCloneV2Plan(
    {
      ...input,
      catalog,
      approvedOffer: selected
        ? {
            percent: selected.percent,
            code: selected.code,
            productIds: null,
            automatic: false
          }
        : null
    },
    {
      CLONE_V2: 'true',
      CLONE_V2_CONFIG_JSON: JSON.stringify({ [input.tenantId]: config })
    }
  )
}
