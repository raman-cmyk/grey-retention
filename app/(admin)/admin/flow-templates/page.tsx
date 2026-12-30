import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { FlowTemplatesScreen } from '@/features/admin-console/flow-templates-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readTemplateLibrary } from '@/features/journey/template-library-read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flow templates' }

/** FLOW-TEMPLATES-001: the flow templates every store sees. */
export default async function AdminFlowTemplatesPage() {
  const context = await requireRequestContext('admin')
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, member] = await Promise.all([
    readTemplateLibrary(db),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="flow-templates" title="Flow templates" member={member}>
      <FlowTemplatesScreen
        library={library}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
