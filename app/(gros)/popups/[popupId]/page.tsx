import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { PopupEditor } from '@/features/popups/editor'
import { editorOpen } from '@/features/popups/editor-link'
import { popupEditorPage } from '@/features/popups/page-model'
import { StudioPage } from '@/features/popups/studio-page'

export const metadata: Metadata = { title: 'Popup' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-001: one of the brand's popups: edit, preview, publish, install. */
export default async function PopupPage({
  params,
  searchParams
}: {
  params: Promise<{ popupId: string }>
  /** `?part=offer&field=offer`: the part to open, and the field in it. */
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ popupId }, query] = await Promise.all([params, searchParams])
  if (!uuid.test(popupId)) notFound()
  const view = await popupEditorPage(context, popupId, editorOpen(query))
  if (!view) notFound()
  return (
    <StudioPage>
      <PopupEditor key={view.popup.id} view={view} />
    </StudioPage>
  )
}
