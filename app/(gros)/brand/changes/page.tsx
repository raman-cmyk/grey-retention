import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = { title: 'Brand' }

/**
 * Changes was a part of Brand for a short while (UI-BRAND-8); the owner
 * did not need it. Its address opens Brand.
 */
export default function BrandChangesPage() {
  redirect('/brand')
}
