import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { needsPage } from '@/features/needs/page-read'
import { NeedsScreen } from '@/features/needs/screen'

export const metadata: Metadata = { title: 'What GROS needs' }
// Always this person's own workspace, never made at build time.
export const dynamic = 'force-dynamic'
// Check now looks at every need again.
export const maxDuration = 60

/** What GROS needs (ONB-203), under Brand. */
export default async function NeedsPage() {
  const context = await requireRequestContext('client')
  return (
    <NeedsScreen
      needs={await needsPage(context.tenantId)}
      role={context.tenantRole ?? 'staff'}
    />
  )
}
