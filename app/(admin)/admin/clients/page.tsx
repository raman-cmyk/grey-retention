import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readStores } from '@/features/admin-console/data'
import { StoresScreen } from '@/features/admin-console/stores-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'

export const metadata: Metadata = { title: 'Stores' }

/** Every store (ADM-CONSOLE item 2). */
export default async function AdminStoresPage() {
  const ctx = await requireRequestContext('admin')
  const [stores, member] = await Promise.all([readStores(), adminAlsoMember()])
  return (
    <AdminPage current="clients" title="Stores" member={member}>
      <StoresScreen stores={stores} isSuper={ctx.adminRole === 'super_admin'} />
    </AdminPage>
  )
}
