import type { Metadata } from 'next'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import { readAuditLog, readStore } from '@/features/admin-console/data'
import { LogScreen } from '@/features/admin-console/users-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'

export const metadata: Metadata = { title: 'Admin log' }

/** Every admin action (ADM-CONSOLE item 4). */
export default async function AdminLogPage({
  searchParams
}: {
  searchParams: Promise<{ store?: string; before?: string }>
}) {
  const query = await searchParams
  const store = z.uuid().safeParse(query.store)
  const before = z.coerce.number().int().positive().safeParse(query.before)
  const storeId = store.success ? store.data : undefined
  const [rows, one, member] = await Promise.all([
    readAuditLog(storeId, before.success ? before.data : undefined),
    storeId ? readStore(storeId) : Promise.resolve(null),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="log" title="Admin log" member={member}>
      <LogScreen rows={rows} store={storeId} storeName={one?.name} />
    </AdminPage>
  )
}
