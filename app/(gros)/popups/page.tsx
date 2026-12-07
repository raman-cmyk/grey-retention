import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { PopupsScreen } from '@/features/popups/gallery'
import { popupsPage } from '@/features/popups/page-model'

export const metadata: Metadata = { title: 'Popups' }

/** POP-001: the brand's popups and the style gallery. */
export default async function PopupsPage() {
  const context = await requireRequestContext('client')
  const view = await popupsPage(context)
  return (
    <AppPage current="popups" title="Popups">
      <PopupsScreen
        popups={view.rows}
        gallery={view.gallery}
        canEdit={view.canEdit}
        missing={view.missing}
      />
    </AppPage>
  )
}
