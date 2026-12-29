import type { Metadata } from 'next'
import { BrandPartPage } from '@/features/brand-profile/part-page'

export const metadata: Metadata = { title: 'Brand' }

/** Brand, the owner's own do's and don'ts (BRAND-RULES-001). */
export default function BrandRulesPage() {
  return <BrandPartPage part="rules" />
}
