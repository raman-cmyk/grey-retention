import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { NewClientsScreen } from '@/features/new-clients/admin-screen'
import {
  readWebsiteMessages,
  skillUploadedAt
} from '@/features/new-clients/store'

export const metadata: Metadata = { title: 'New clients' }

/** ONB-CLIENT-001: website messages and the skill new clients download. */
export default async function AdminNewClientsPage() {
  const context = await requireRequestContext('admin')
  const [inbox, skillSince, member] = await Promise.all([
    readWebsiteMessages(),
    skillUploadedAt(),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="new-clients" title="New clients" member={member}>
      <NewClientsScreen
        inbox={inbox}
        skillSince={skillSince}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
