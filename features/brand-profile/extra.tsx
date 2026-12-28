import { BrandFooterCard } from '@/features/brand-footer/card'
import { readFooterBrand } from '@/features/brand-footer/data'
import {
  readBrandSocials,
  readDesignFacts
} from '@/features/client-design/brand-kit'
import {
  BrandSocialsCard,
  DesignFactsCard
} from '@/features/client-design/brand-kit-card'
import { createClient } from '@/lib/supabase/server'
import type { BrandTab } from './tabs'

/**
 * The parts of Look and Voice kept in their own tables: the email footer
 * and the social profiles (Look), and the claims he can prove (Voice).
 * They were on Brand assets, one link away from where he looks for them.
 */
export async function BrandExtra({
  tab,
  tenantId,
  owner
}: {
  tab: BrandTab
  tenantId: string
  owner: boolean
}) {
  if (tab !== 'look' && tab !== 'profile') return null
  const db = await createClient()
  if (!db) return null
  if (tab === 'profile')
    return (
      <DesignFactsCard
        facts={await readDesignFacts(db, tenantId).catch(() => null)}
        owner={owner}
      />
    )
  const [footer, socials] = await Promise.all([
    readFooterBrand(db, tenantId).catch(() => null),
    readBrandSocials(db, tenantId).catch(() => null)
  ])
  return (
    <>
      <BrandFooterCard view={footer} owner={owner} />
      <BrandSocialsCard socials={socials} owner={owner} />
    </>
  )
}
