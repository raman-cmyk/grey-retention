import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { FromScreen } from '@/features/popups/from-screen'
import { klaviyoGate } from '@/features/popups/klaviyo-gate'
import { StudioPage } from '@/features/popups/studio-page'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Seen one you like?' }
/** Reading the picture, writing the words and checking the brand's photos. */
export const maxDuration = 120

/** POP-FROM-001: a popup from a link or a picture. */
export default async function PopupFromPage() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  if (!db || (await klaviyoGate(db, context.tenantId)) !== 'open')
    redirect('/popups')
  return (
    <StudioPage>
      <FromScreen
        canEdit={
          context.tenantRole === 'owner' || context.tenantRole === 'admin'
        }
      />
    </StudioPage>
  )
}
