import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { nineCardCss, nineCardHtml } from '@/features/popups/samples/nine-card'
import { TemplateEditor } from '@/features/popups/template-editor'

export const metadata: Metadata = { title: 'New popup template' }

/** POP-001: add a template: paste or upload HTML and CSS, check, preview, save. */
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
      <TemplateEditor
        key={nine ? 'nine' : 'blank'}
        template={null}
        sample={nine ? { html: nineCardHtml, css: nineCardCss } : undefined}
        exampleHref="/admin/popups/new?sample=nine-card"
      />
    </AdminPage>
  )
}
