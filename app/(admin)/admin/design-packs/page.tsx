import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { AdminPackList, packsHref } from '@/features/design-packs/admin-screens'
import { adminPacks } from '@/features/design-packs/data'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Design packs' }

/** PACK-001: the sets of emails store owners choose their look from. */
export default async function AdminDesignPacksPage() {
  const auth = await requireRequestContext('admin')
  const db = createServiceClient()
  const [packs, member] = await Promise.all([
    db ? adminPacks(db).catch(() => null) : null,
    adminAlsoMember()
  ])
  return (
    <AdminPage current="design-packs" title="Design packs" member={member}>
      {packs ? (
        <AdminPackList
          packs={packs}
          canEdit={auth.adminRole === 'super_admin'}
        />
      ) : (
        <ErrorState
          title="Design packs did not open"
          reason="Reload to try again."
          action={<ButtonLink href={packsHref} label="Reload" />}
        />
      )}
    </AdminPage>
  )
}
