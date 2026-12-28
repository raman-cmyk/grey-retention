import type { Metadata } from 'next'
import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { anglesSummary } from '@/features/angles/page-model'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BrandExtraLook, BrandExtraVoice } from '@/features/brand-profile/extra'
import { brandPage } from '@/features/brand-profile/page-model'
import { BrandScreen } from '@/features/brand-profile/screen'
import { sectionSpec } from '@/features/brand-profile/sections'
import { brandTab, brandTabHref } from '@/features/brand-profile/tabs'
import { needsPage } from '@/features/needs/page-read'
import { offersView } from '@/features/offers/page'

// UI-BRAND-2: the Brand book rewrite runs after the owner's click on this
// page (approve, a correction, Try again), within 25 s of the reply.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Brand' }

/**
 * Brand (UI-BRAND; one page since UI-BRAND-7, the owner: never a separate
 * page). An old `?tab=` address lands on its part; `?edit=` opens a card
 * to change.
 */
export default async function BrandPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[]; edit?: string | string[] }>
}) {
  const params = await searchParams
  if (params.tab !== undefined)
    redirect(brandTabHref(brandTab(params.tab)) as Route)
  const context = await requireRequestContext('client')
  const role = context.tenantRole === 'admin' ? 'admin' : context.tenantRole
  const [view, offers, angles, needs] = await Promise.all([
    brandPage(),
    offersView(context).catch(() => null),
    anglesSummary().catch(() => null),
    needsPage(context.tenantId).catch(() => null)
  ])
  return (
    <BrandScreen
      view={view}
      offers={offers}
      editing={params.edit === '1'}
      editSection={
        typeof params.edit === 'string'
          ? (sectionSpec(params.edit)?.key ?? null)
          : null
      }
      angles={angles}
      needs={needs}
      needsRole={role === 'owner' || role === 'admin' ? role : 'staff'}
      extraLook={
        <BrandExtraLook
          tenantId={context.tenantId}
          owner={context.tenantRole === 'owner'}
        />
      }
      extraVoice={
        <BrandExtraVoice
          tenantId={context.tenantId}
          owner={context.tenantRole === 'owner'}
        />
      }
    />
  )
}
