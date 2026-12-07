import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readKlaviyoHealth } from '@/features/admin-console/data'
import { KlaviyoScreen } from '@/features/admin-console/ai-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { klaviyoSwitches } from '@/features/operations/live-switches'

export const metadata: Metadata = { title: 'Klaviyo health' }

/** Klaviyo key, history, drafts and failures per store (ADM-CONSOLE item 7). */
export default async function AdminKlaviyoPage() {
  await requireRequestContext('admin')
  const [stores, member] = await Promise.all([
    readKlaviyoHealth(),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="klaviyo" title="Klaviyo health" member={member}>
      <KlaviyoScreen stores={stores} switches={klaviyoSwitches()} />
    </AdminPage>
  )
}
