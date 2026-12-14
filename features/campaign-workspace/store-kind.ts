import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { listCorrections } from '@/features/onboarding/brand-book-corrections'
import { listFindings } from '@/features/onboarding/findings'
import { correctedIndustry } from '@/features/onboarding/store-source'
import type { Industry } from '@/features/intelligence/taxonomy'
import { brandStyleOf, type BrandStyle } from './playbooks'

export type StoreKind = { industry: Industry | null; style: BrandStyle }

/**
 * The store's industry (as Inspiration's niche finds it: the "offering"
 * findings with the owner's corrections) and its kind for sequences, which
 * also reads the store's own words, so a streetwear label is not treated
 * like any apparel store. A sample run never counts for a real store. A
 * failed read gives "Other stores", never an error on the page.
 */
export async function readStoreKind(
  db: SupabaseClient<Database>,
  tenantId: string,
  positioning?: string | null
): Promise<StoreKind> {
  try {
    const [profile, findings, corrections] = await Promise.all([
      db
        .from('brand_profiles')
        .select('synthetic')
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      listFindings(db, tenantId, { topic: 'offering' }),
      listCorrections(db, tenantId)
    ])
    if (profile.error) throw profile.error
    // A real store never counts what the sample rules found.
    const live = profile.data ? !profile.data.synthetic : true
    const own = live ? findings.filter((f) => f.pass !== 'sample') : findings
    if (!own.length && !positioning) return { industry: null, style: 'general' }
    const industry = own.length ? correctedIndustry(own, corrections) : null
    const words = [positioning ?? '', ...own.map((f) => f.statement)].join(' ')
    return { industry, style: brandStyleOf(industry, words) }
  } catch {
    return { industry: null, style: 'general' }
  }
}
