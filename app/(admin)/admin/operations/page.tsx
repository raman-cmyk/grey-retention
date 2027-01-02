import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import {
  LiveSwitchesPanel,
  JobsPanel,
  RetirementWatchPanel
} from '@/features/operations/panels'
import { FallbackLogPanel } from '@/features/fallback/panel'

export const metadata: Metadata = { title: 'Operations' }

/**
 * Operations (UI-ADM): the go-live switches, what failed or runs now, the
 * models that shut down and the fallback log. Support has its own page, and
 * plans are on Plans and billing (ADM-MENU-001).
 */
export default async function Page() {
  return (
    <AdminPage
      current="operations"
      title="Operations"
      member={await adminAlsoMember()}
    >
      <LiveSwitchesPanel />
      <JobsPanel />
      <RetirementWatchPanel />
      <FallbackLogPanel />
    </AdminPage>
  )
}
