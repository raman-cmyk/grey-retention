import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { popupsPage } from '@/features/popups/page-model'
import { PickScreen } from '@/features/popups/pick'
import { StudioPage } from '@/features/popups/studio-page'

export const metadata: Metadata = { title: 'Pick a popup' }

/** POP-UX-201: step 1 of 3, every design in the brand's look. */
export default async function NewPopupPage() {
  const context = await requireRequestContext('client')
  const view = await popupsPage(context)
  if (view.klaviyo !== 'open' || !view.gallery.length) redirect('/popups')
  return (
    <StudioPage>
      <PickScreen gallery={view.gallery} canEdit={view.canEdit} />
    </StudioPage>
  )
}
