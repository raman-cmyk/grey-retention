import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readTeam } from '@/features/admin-console/data'
import { TeamScreen } from '@/features/admin-console/team-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'

export const metadata: Metadata = { title: 'Admin team' }

/** The admin team (ADM-CONSOLE item 1). */
export default async function AdminTeamPage() {
  const [team, member] = await Promise.all([readTeam(), adminAlsoMember()])
  return (
    <AdminPage current="team" title="Admin team" member={member}>
      <TeamScreen team={team} />
    </AdminPage>
  )
}
