import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readStores } from '@/features/admin-console/data'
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
  const [stores, inbox, skillSince, member] = await Promise.all([
    readStores(),
    readWebsiteMessages(),
    skillUploadedAt(),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="new-clients" title="New clients" member={member}>
      <NewClientsScreen
        stores={stores}
        inbox={inbox}
        skillSince={skillSince}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
