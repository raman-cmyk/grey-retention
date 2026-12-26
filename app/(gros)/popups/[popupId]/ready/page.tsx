import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { ReadyScreen } from '@/features/popups/ready-screen'
import { readyPage } from '@/features/popups/ready-model'
import { StudioPage } from '@/features/popups/studio-page'

export const metadata: Metadata = { title: 'Check before going live' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-AUTO-101, POP-UX-201: step 3, GROS checks and the popup goes live. */
export default async function PopupReadyPage({
  params,
  searchParams
}: {
  params: Promise<{ popupId: string }>
  searchParams: Promise<{ line?: string }>
}) {
  const context = await requireRequestContext('client')
  const [{ popupId }, { line }] = await Promise.all([params, searchParams])
  if (!uuid.test(popupId)) notFound()
  const view = await readyPage(context, popupId)
  if (!view) notFound()
  return (
    <StudioPage>
      <ReadyScreen key={view.popup.id} view={view} line={line === '1'} />
    </StudioPage>
  )
}
