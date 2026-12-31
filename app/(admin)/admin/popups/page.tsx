import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { AdminPopupList } from '@/features/popups/admin-list'
import { adminPictures } from '@/features/popups/admin-pictures'
import { listTemplates } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Popups' }

/** POP-001: the popup template library (platform admins only). */
export default async function AdminPopupsPage() {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [templates, member] = await Promise.all([
    listTemplates(db).then((all) => adminPictures(db, all)),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="popups" title="Popups" member={member}>
      <AdminPopupList templates={templates} />
    </AdminPage>
  )
}
