import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { PopupEditor } from '@/features/popups/editor'
import { popupEditorPage } from '@/features/popups/page-model'

export const metadata: Metadata = { title: 'Popup' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-001: one of the brand's popups: edit, preview, publish, install. */
export default async function PopupPage({
  params
}: {
  params: Promise<{ popupId: string }>
}) {
  const context = await requireRequestContext('client')
  const { popupId } = await params
  if (!uuid.test(popupId)) notFound()
  const view = await popupEditorPage(context, popupId)
  if (!view) notFound()
  return (
    <AppPage current="popups" title={view.popup.name} hideHeading={false}>
      <PopupEditor
        key={`${view.popup.id}-${view.popup.templateVersion}`}
        view={view}
      />
    </AppPage>
  )
}
