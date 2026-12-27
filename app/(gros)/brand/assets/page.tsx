import type { Metadata } from 'next'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { onboardingWorkspace } from '@/features/onboarding/data'
import { BrandFooterCard } from '@/features/brand-footer/card'
import { readFooterBrand } from '@/features/brand-footer/data'
import { AssetsScreen } from '@/features/assets/screen'
import {
  BrandSocialsCard,
  DesignFactsCard
} from '@/features/client-design/brand-kit-card'
import {
  readBrandSocials,
  readDesignFacts
} from '@/features/client-design/brand-kit'
import { createClient } from '@/lib/supabase/server'
import { assetFilter, assetsView } from '@/features/assets/view'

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
  const [facts, socials, footer] = db
    ? await Promise.all([
        readDesignFacts(db, workspace.context.tenantId).catch(() => null),
        readBrandSocials(db, workspace.context.tenantId).catch(() => null),
        readFooterBrand(db, workspace.context.tenantId).catch(() => null)
      ])
    : [null, null, null]
  return (
    <AssetsScreen
      designKit={
        db && (
          <>
            <DesignFactsCard facts={facts} owner={owner} />
            <BrandSocialsCard socials={socials} owner={owner} />
            <BrandFooterCard view={footer} owner={owner} />
          </>
        )
      }
      view={assetsView({
        owner: workspace.context.tenantRole === 'owner',
        filter: assetFilter(category),
        setup: workspace.setup,
        products: workspace.data?.products ?? null,
        liveKlaviyo: klaviyoMode() === 'live'
      })}
    />
  )
}
