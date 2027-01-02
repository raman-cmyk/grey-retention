import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = { title: 'Admin' }

/** /admin typed by hand opens the Dashboard. */
export default function AdminIndex() {
  redirect('/admin/dashboard')
}
