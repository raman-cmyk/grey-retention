import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { popupTestsPage } from '@/features/popups/page-model'
import { StudioPage } from '@/features/popups/studio-page'
import { TestsScreen } from '@/features/popups/tests-screen'

export const metadata: Metadata = { title: 'What GROS tested' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-UX-201: a popup's tests, the one running now and what was learned. */
export default async function PopupTestsPage({
  params
}: {
  params: Promise<{ popupId: string }>
}) {
  const context = await requireRequestContext('client')
  const { popupId } = await params
  if (!uuid.test(popupId)) notFound()
  const view = await popupTestsPage(context, popupId)
  if (!view) notFound()
  return (
    <StudioPage>
      <TestsScreen {...view} />
    </StudioPage>
  )
}
