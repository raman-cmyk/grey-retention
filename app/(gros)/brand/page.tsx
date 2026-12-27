import type { Metadata } from 'next'
import { anglesSummary } from '@/features/angles/page-model'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { brandPage } from '@/features/brand-profile/page-model'
import { BrandScreen } from '@/features/brand-profile/screen'
import { brandTab } from '@/features/brand-profile/tabs'
import { offersView } from '@/features/offers/page'

// UI-BRAND-2: the Brand book rewrite runs after the owner's click on this
// page (approve, a correction, Try again), within 25 s of the reply.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Brand' }

/**
 * Brand (UI-BRAND; a main page at /brand since UI-BRAND-2). `?tab=` picks
 * the part shown: Overview without it.
 */
export default async function BrandPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[]; edit?: string | string[] }>
}) {
  const params = await searchParams
  const tab = brandTab(params.tab)
  const [view, offers, angles] = await Promise.all([
    brandPage(),
    // Only the Offers part reads them (POP-OFFER-202).
    tab === 'offers'
      ? requireRequestContext('client').then(offersView)
      : Promise.resolve(null),
    // Only Overview links to Angles; without it the page is as it was.
    tab === 'overview' ? anglesSummary().catch(() => null) : null
  ])
  return (
    <BrandScreen
      view={view}
      tab={tab}
      offers={offers}
      editing={params.edit === '1'}
      angles={angles}
    />
  )
}
