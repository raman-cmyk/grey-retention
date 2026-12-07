import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BulkUpload } from '@/features/popups/bulk-upload'
import { nineCardCss, nineCardHtml } from '@/features/popups/samples/nine-card'
import { TemplateEditor } from '@/features/popups/template-editor'

export const metadata: Metadata = { title: 'New popup template' }

/** POP-001: add a template (paste or upload, check, preview, save) or many at once from a zip. */
export default async function NewPopupTemplatePage({
  searchParams
}: {
  searchParams: Promise<{ sample?: string }>
}) {
  await requireRequestContext('admin')
  const { sample } = await searchParams
  const nine = sample === 'nine-card'
  return (
    <AdminPage current="popups" title="New popup template">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
          <p className="type-body text-[var(--stone)]">
            {nine
              ? 'The nine-card example is in the editor below.'
              : 'Paste your HTML and CSS below, or start from the nine-card example.'}
          </p>
          {nine ? null : (
            <ButtonLink
              href="/admin/popups/new?sample=nine-card"
              label="Start from the nine-card example"
              kind="outline"
              size="row"
            />
          )}
        </div>
      </Card>
      <TemplateEditor
        key={nine ? 'nine' : 'blank'}
        template={null}
        sample={nine ? { html: nineCardHtml, css: nineCardCss } : undefined}
      />
      <BulkUpload />
    </AdminPage>
  )
}
