import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { offerTestPage } from '@/features/popups/offer-test/read'
import { OfferTestScreen } from '@/features/popups/offer-test/screen'
import { StudioPage } from '@/features/popups/studio-page'

export const metadata: Metadata = { title: 'Test two offers' }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POP-OFFER-TEST-001: one popup's test of two offers. `?offer=` picks the second. */
export default async function OfferTestPage({
  params,
  searchParams
}: {
  params: Promise<{ popupId: string }>
  searchParams: Promise<{ offer?: string | string[] }>
}) {
  const context = await requireRequestContext('client')
  const [{ popupId }, { offer }] = await Promise.all([params, searchParams])
  if (!uuid.test(popupId)) notFound()
  const view = await offerTestPage(context, popupId)
  if (!view) notFound()
  return (
    <StudioPage>
      <OfferTestScreen
        view={view}
        chosen={typeof offer === 'string' ? offer : null}
      />
    </StudioPage>
  )
}
