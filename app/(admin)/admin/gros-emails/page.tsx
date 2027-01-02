import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { GrosEmailsScreen } from '@/features/gros-emails/screen'
import { clientEnvironment } from '@/lib/env/client'
import { emailSender } from '@/lib/providers/email'

export const metadata: Metadata = { title: 'Emails from GROS' }

/** EMAIL-SET-001: every email GROS itself sends, as people get it. */
export default async function AdminGrosEmailsPage({
  searchParams
}: {
  searchParams: Promise<{ email?: string | string[] }>
}) {
  await requireRequestContext('admin')
  const [{ email }, member] = await Promise.all([
    searchParams,
    adminAlsoMember()
  ])
  return (
    <AdminPage current="gros-emails" title="Emails from GROS" member={member}>
      <GrosEmailsScreen
        open={typeof email === 'string' ? email : ''}
        app={clientEnvironment.NEXT_PUBLIC_APP_URL}
        supabase={clientEnvironment.NEXT_PUBLIC_SUPABASE_URL}
        sends={emailSender() !== null}
      />
    </AdminPage>
  )
}
