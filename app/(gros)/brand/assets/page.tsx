import type { Metadata } from 'next'
import { onboardingWorkspace } from '@/features/brand/onboarding/data'
import { AssetsScreen } from '@/features/brand/assets/screen'
import {
  BrandSocialsCard,
  DesignFactsCard
} from '@/features/client-design/brand-kit-card'
import {
  readBrandSocials,
  readDesignFacts
} from '@/features/client-design/brand-kit'
import { createClient } from '@/lib/supabase/server'
import { assetFilter, assetsView } from '@/features/brand/assets/view'

export const metadata: Metadata = { title: 'Brand assets' }

/** Brand assets (UI-BRAND; under Brand at /brand/assets since UI-BRAND-2). */
export default async function BrandAssetsPage({
  searchParams
}: {
  searchParams: Promise<{ category?: string | string[] }>
}) {
  const [workspace, { category }] = await Promise.all([
    onboardingWorkspace(),
    searchParams
  ])
  const db = await createClient()
  const owner = workspace.context.tenantRole === 'owner'
  const [facts, socials] = db
    ? await Promise.all([
        readDesignFacts(db, workspace.context.tenantId).catch(() => null),
        readBrandSocials(db, workspace.context.tenantId).catch(() => null)
      ])
    : [null, null]
  return (
    <AssetsScreen
      designKit={
        db && (
          <>
            <DesignFactsCard facts={facts} owner={owner} />
            <BrandSocialsCard socials={socials} owner={owner} />
          </>
        )
      }
      view={assetsView({
        owner: workspace.context.tenantRole === 'owner',
        filter: assetFilter(category),
        setup: workspace.setup,
        products: workspace.data?.products ?? null
      })}
    />
  )
}
