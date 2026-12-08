import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readTemplate } from '@/features/popups/data'
import { TemplateEditor } from '@/features/popups/template-editor'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Popup template' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-001: one template: its versions, status, source, mapping and preview. */
export default async function PopupTemplatePage({
  params
}: {
  params: Promise<{ templateId: string }>
}) {
  await requireRequestContext('admin')
  const { templateId } = await params
  if (!uuid.test(templateId)) notFound()
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const found = await readTemplate(db, templateId)
  if (!found) notFound()
  const { template, versions } = found
  return (
    <AdminPage current="popups" title={template.title} hideHeading={false}>
      <TemplateEditor
        key={`${template.id}-${template.latestVersion}`}
        template={{
          id: template.id,
          title: template.title,
          description: template.description,
          category: template.category,
          tags: template.tags,
          coverUrl: template.coverUrl,
          status: template.status,
          publishedVersion: template.publishedVersion,
          versions: versions.map((v) => ({
            version: v.version,
            createdAt: v.createdAt,
            note: v.note,
            errors: v.issues.filter((i) => i.severity === 'error').length,
            html: v.sourceHtml,
            css: v.sourceCss,
            schema: v.schema
          }))
        }}
      />
    </AdminPage>
  )
}
