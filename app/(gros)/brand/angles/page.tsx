import type { Metadata } from 'next'
import { after } from 'next/server'
import { readAnglesFor } from '@/features/angles/live'
import { anglesPage } from '@/features/angles/page-model'
import { AnglesScreen } from '@/features/angles/screen'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { brandPage } from '@/features/brand-profile/page-model'
import { brandMenuView } from '@/features/brand-profile/screen'
import { needsPage } from '@/features/needs/page-read'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'

// ANGLE-001: past emails without an angle are read after the reply, under the
// reader's own lease. Their pictures take most of the time (ANGLE-009).
export const maxDuration = 300

export const metadata: Metadata = { title: 'Angles' }

/** Angles: the reasons to buy the owner approves for GROS. */
export default async function AnglesPage() {
  const context = await requireRequestContext('client')
  const role = context.tenantRole === 'admin' ? 'admin' : context.tenantRole
  const [view, brand, needs] = await Promise.all([
    anglesPage(),
    brandPage(),
    needsPage(context.tenantId).catch(() => null)
  ])
  if (view.state === 'ready' && view.emails) {
    const { tenantId } = view
    after(async () => {
      const db = createServiceClient()
      if (!db) return
      await readAnglesFor(db, tenantId).catch((error: unknown) => {
        logger.warn('Email angles not read after opening Angles', {
          code: String((error as { code?: unknown })?.code ?? 'angles_error')
        })
      })
    })
  }
  return (
    <AnglesScreen
      view={view}
      menu={brandMenuView(
        brand,
        needs,
        role === 'owner' || role === 'admin' ? role : 'staff'
      )}
    />
  )
}
