import type { Metadata } from 'next'
import { anglesSummary } from '@/features/angles/page-model'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BrandExtra } from '@/features/brand-profile/extra'
import { brandPage } from '@/features/brand-profile/page-model'
import { BrandScreen } from '@/features/brand-profile/screen'
import { sectionSpec } from '@/features/brand-profile/sections'
import { brandTab } from '@/features/brand-profile/tabs'
import { needsPage } from '@/features/needs/page-read'
import { offersView } from '@/features/offers/page'

// UI-BRAND-2: the Brand book rewrite runs after the owner's click on this
// page (approve, a correction, Try again), within 25 s of the reply.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Brand' }

/**
 * Brand (UI-BRAND; a main page at /brand since UI-BRAND-2). `?tab=` picks
 * the part shown: Overview without it. `&edit=` opens it to change.
 */
export default async function BrandPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[]; edit?: string | string[] }>
}) {
  const params = await searchParams
  const tab = brandTab(params.tab)
  const context = await requireRequestContext('client')
  const [view, offers, angles, needs] = await Promise.all([
    brandPage(),
    // Only the Offers part reads them (POP-OFFER-202).
    tab === 'offers' ? offersView(context) : null,
    // Only Overview links to Angles; without it the page is as it was.
    tab === 'overview' ? anglesSummary().catch(() => null) : null,
    tab === 'overview' && context.tenantRole === 'owner'
      ? needsPage(context.tenantId)
      : null
  ])
  return (
    <BrandScreen
      view={view}
      tab={tab}
      offers={offers}
      editing={params.edit === '1'}
      editSection={
        typeof params.edit === 'string'
          ? (sectionSpec(params.edit)?.key ?? null)
          : null
      }
      angles={angles}
      needs={needs}
      extra={
        <BrandExtra
          tab={tab}
          tenantId={context.tenantId}
          owner={context.tenantRole === 'owner'}
        />
      }
    />
  )
}
