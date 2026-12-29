import 'server-only'
import { rulesToWrite } from '@/features/brand-rules/store'
import { rulesAsData } from '@/features/brand-rules/words'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { SupabaseOfferSource } from '@/features/offers/source'
import type { ReferenceCampaign } from './campaign-contract'

const clip = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim()
    ? Array.from(value.trim()).slice(0, max).join('')
    : null

/**
 * What the design conversation knows besides the email itself: the brand's
 * voice and banned words, the owner's approved offers and this email's saved
 * direction. Each part is optional; a failed read only leaves it out, and
 * the saved-copy checks still run when the owner applies a change.
 */
export async function designChatContext(
  db: SupabaseClient<Database>,
  tenant: string,
  row: Pick<ReferenceCampaign, 'draft' | 'send_at'>
) {
  const [rules, profile, offers] = await Promise.all([
    rulesToWrite(db, tenant),
    db
      .from('brand_profiles')
      .select('brand_name,positioning,voice,prohibitions')
      .eq('tenant_id', tenant)
      .maybeSingle()
      .then(
        (r) => (r.error ? null : r.data),
        () => null
      ),
    new SupabaseOfferSource(db)
      .offers(tenant, row.send_at ?? undefined)
      .catch(() => null)
  ])
  const brief = row.draft?.editorial_brief ?? null
  return {
    // BRAND-RULES-001: his hard rules, also when he only changes a draft.
    owner_rules: rulesAsData(rules),
    brand: profile
      ? {
          name: clip(profile.brand_name, 120),
          positioning: clip(profile.positioning, 600),
          voice: clip(profile.voice, 900),
          avoid: clip(profile.prohibitions, 600)
        }
      : null,
    offers: offers
      ? {
          maxDiscountPercent: offers.maxDiscountPercent,
          codes: offers.codes
            .slice(0, 10)
            .map(({ code, percent }) => ({ code, percent }))
        }
      : null,
    direction: brief
      ? {
          objective: brief.objective,
          angle: brief.angle,
          audience: brief.audience,
          leadProduct: brief.lead_product_title,
          offerCode: brief.offer_code,
          readerTakeaway: brief.reader_takeaway,
          proof: brief.proof.map((p) => p.text)
        }
      : null
  }
}
