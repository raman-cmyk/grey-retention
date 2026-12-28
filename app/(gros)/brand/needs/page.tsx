import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

// The title is never shown: this address only sends people on.
export const metadata: Metadata = { title: 'Brand' }

/** What GROS needs lives on the one Brand page now (UI-BRAND-7). */
export default function NeedsPage() {
  redirect('/brand#needs')
}
