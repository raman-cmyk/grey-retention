import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readStores, readUsers } from '@/features/admin-console/data'
import { UsersScreen, userFilters } from '@/features/admin-console/users-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'

export const metadata: Metadata = { title: 'Users' }

/** Everyone with a GROS account (ADM-CONSOLE item 3). */
export default async function AdminUsersPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string | string[]; show?: string | string[] }>
}) {
  const ctx = await requireRequestContext('admin')
  const { q, show } = await searchParams
  const search = (typeof q === 'string' ? q : '').trim().slice(0, 200)
  const [users, stores, member] = await Promise.all([
    readUsers(search),
    readStores(),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="users" title="Users" member={member}>
      <UsersScreen
        users={users}
        stores={stores}
        search={search}
        show={userFilters.find((f) => f.key === show)?.key}
        isSuper={ctx.adminRole === 'super_admin'}
        me={ctx.userId}
      />
    </AdminPage>
  )
}
