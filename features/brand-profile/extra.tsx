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

/**
 * The parts of Look and Voice kept in their own tables, on the one Brand
 * page: the email footer and the social profiles (Look), and the claims
 * he can prove (Voice). They were on Brand assets, a page away from where
 * he looks for them.
 */
export async function BrandExtraVoice({
  tenantId,
  owner
}: {
  tenantId: string
  owner: boolean
}) {
  const db = await createClient()
  if (!db) return null
  return (
    <DesignFactsCard
      facts={await readDesignFacts(db, tenantId).catch(() => null)}
      owner={owner}
    />
  )
}

export async function BrandExtraLook({
  tenantId,
  owner
}: {
  tenantId: string
  owner: boolean
}) {
  const db = await createClient()
  if (!db) return null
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
