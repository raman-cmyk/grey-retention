import type { Metadata } from 'next'
import { onboardingWorkspace } from '@/features/brand/onboarding/data'
import { AssetsScreen } from '@/features/brand/assets/screen'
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
  return (
    <AssetsScreen
      view={assetsView({
        owner: workspace.context.tenantRole === 'owner',
        filter: assetFilter(category),
        setup: workspace.setup,
        products: workspace.data?.products ?? null
      })}
    />
  )
}
