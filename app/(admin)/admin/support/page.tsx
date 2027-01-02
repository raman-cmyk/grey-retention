import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { SupportPanel } from '@/features/operations/support-panel'

export const metadata: Metadata = { title: 'Support' }

/** ADM-MENU-001: what stores asked GROS support, and the answers. */
export default async function AdminSupportPage({
  searchParams
}: {
  searchParams: Promise<{ show?: string | string[] }>
}) {
  const { show } = await searchParams
  const member = await adminAlsoMember()
  return (
    <AdminPage current="support" title="Support" member={member}>
      <SupportPanel closed={show === 'closed'} />
    </AdminPage>
  )
}
