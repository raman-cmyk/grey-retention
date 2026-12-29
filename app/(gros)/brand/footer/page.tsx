import type { Metadata } from 'next'
import { BrandPartPage } from '@/features/brand-profile/part-page'

export const metadata: Metadata = { title: 'Brand' }

/** Brand, the Footer part: the email footer and the social profiles. */
export default async function BrandFooterPage({
  searchParams
}: {
  searchParams: Promise<{ edit?: string | string[] }>
}) {
  return <BrandPartPage part="footer" edit={(await searchParams).edit} />
}
