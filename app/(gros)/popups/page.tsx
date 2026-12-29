import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  PopupsConnect,
  PopupsDisconnected,
  PopupsScreen
} from '@/features/popups/gallery'
import { popupsPage, popupsPageStyles } from '@/features/popups/page-model'

export const metadata: Metadata = { title: 'Popups' }

const connectHref = '/connections'

/** POP-001, POP-UX-201: make a popup, and the brand's popups. */
export default async function PopupsPage() {
  const context = await requireRequestContext('client')
  const view = await popupsPage(context, popupsPageStyles)
  return (
    <AppPage current="popups" title="Popups" surface="white">
      {view.klaviyo === 'connect' ? (
        <PopupsConnect connectHref={connectHref} />
      ) : view.klaviyo === 'broken' ? (
        <PopupsDisconnected
          popups={view.rows}
          waiting={view.waiting}
          canEdit={view.canEdit}
          connectHref={connectHref}
        />
      ) : (
        <PopupsScreen
          popups={view.rows}
          gallery={view.gallery}
          canEdit={view.canEdit}
          askOffer={view.askOffer}
        />
      )}
    </AppPage>
  )
}
