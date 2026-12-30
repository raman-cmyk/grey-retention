import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { FlowTemplateEditor } from '@/features/admin-console/flow-template-editor'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readTemplateLibrary } from '@/features/journey/template-library-read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Flow template' }

/** FLOW-TEMPLATES-001: one template's editor. */
export default async function AdminFlowTemplatePage({
  params
}: {
  params: Promise<{ key: string }>
}) {
  const context = await requireRequestContext('admin')
  const { key } = await params
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, member] = await Promise.all([
    readTemplateLibrary(db),
    adminAlsoMember()
  ])
  const template = library.find((t) => t.key === key)
  if (!template) notFound()
  return (
    <AdminPage
      current="flow-templates"
      title={template.card.name}
      member={member}
      hideHeading={false}
    >
      <div>
        <ButtonLink
          href={'/admin/flow-templates' as Route}
          label="All templates"
          kind="outline"
        />
      </div>
      <FlowTemplateEditor
        template={template}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
