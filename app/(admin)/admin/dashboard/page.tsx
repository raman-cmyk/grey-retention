import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { DashboardScreen } from '@/features/admin-console/dashboard-screen'
import {
  readAiUsage,
  readAuditLog,
  readKlaviyoHealth,
  readOpenTickets,
  readPlans,
  readStores
} from '@/features/admin-console/data'
import { modelsInUseNow, retirementWatch } from '@/features/ai/retirement-watch'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { liveSwitches } from '@/features/operations/live-switches'

export const metadata: Metadata = { title: 'Dashboard' }

/** The admin Dashboard (ADM-DASH-001): the platform at a glance. */
export default async function AdminDashboardPage() {
  await requireRequestContext('admin')
  const [stores, klaviyo, plans, usage, openTickets, log, member] =
    await Promise.all([
      readStores(),
      readKlaviyoHealth(),
      readPlans(),
      readAiUsage(30),
      readOpenTickets(),
      readAuditLog(),
      adminAlsoMember()
    ])
  const now = new Date()
  return (
    <AdminPage current="dashboard" title="Dashboard" member={member}>
      <DashboardScreen
        data={{
          stores,
          klaviyo,
          plans,
          usage,
          openTickets,
          switches: liveSwitches(),
          retirement: retirementWatch(
            modelsInUseNow(),
            now.toISOString().slice(0, 10)
          )
        }}
        log={log}
        now={now}
      />
    </AdminPage>
  )
}
