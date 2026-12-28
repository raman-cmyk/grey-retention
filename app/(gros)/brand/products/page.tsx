import type { Metadata } from 'next'
import { BrandPartPage } from '@/features/brand-profile/part-page'

// UI-BRAND-2: a Brand book rewrite can run after the owner's click here.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Brand' }

/** Brand, the Products part (UI-BRAND-8): the menu stays, this part beside it. */
export default async function BrandProductsPage({
  searchParams
}: {
  searchParams: Promise<{ edit?: string | string[] }>
}) {
  return <BrandPartPage part="products" edit={(await searchParams).edit} />
}
