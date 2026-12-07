import type { Metadata } from 'next'
import { brandPage } from '@/features/brand/profile/page-model'
import { BrandScreen } from '@/features/brand/profile/screen'
import { brandTab } from '@/features/brand/profile/tabs'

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
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const [view, params] = await Promise.all([brandPage(), searchParams])
  return <BrandScreen view={view} tab={brandTab(params.tab)} />
}
