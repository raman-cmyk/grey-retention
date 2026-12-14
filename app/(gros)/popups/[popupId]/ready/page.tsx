import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { ReadyScreen } from '@/features/popups/ready-screen'
import { readyPage } from '@/features/popups/ready-model'

export const metadata: Metadata = { title: 'Ready to go live' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-AUTO-101: a popup set up by GROS, previewed and ready to go live. */
export default async function PopupReadyPage({
  params
}: {
  params: Promise<{ popupId: string }>
}) {
  const context = await requireRequestContext('client')
  const { popupId } = await params
  if (!uuid.test(popupId)) notFound()
  const view = await readyPage(context, popupId)
  if (!view) notFound()
  return (
    <AppPage current="popups" title={view.popup.name} hideHeading>
      <ReadyScreen
        key={`${view.popup.id}-${view.popup.revision}`}
        view={view}
      />
    </AppPage>
  )
}
