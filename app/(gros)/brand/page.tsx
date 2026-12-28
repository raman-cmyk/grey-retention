import type { Metadata } from 'next'
import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { BrandPartPage } from '@/features/brand-profile/part-page'
import { brandTab, brandTabHref } from '@/features/brand-profile/tabs'

// UI-BRAND-2: the Brand book rewrite runs after the owner's click on this
// page (approve, a correction, Try again), within 25 s of the reply.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Brand' }

/**
 * Brand (UI-BRAND; a menu and one part at a time since UI-BRAND-8). This is
 * its Overview. An old `?tab=` address opens its part.
 */
export default async function BrandPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[]; edit?: string | string[] }>
}) {
  const params = await searchParams
  if (params.tab !== undefined) {
    const part = brandTab(params.tab)
    if (part !== 'overview') redirect(brandTabHref(part) as Route)
  }
  return <BrandPartPage part="overview" edit={params.edit} />
}
