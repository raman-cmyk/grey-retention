import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { catalogPageHref } from './contracts'
import { parseFilters } from './filters'
import { countCatalog, readCatalog } from '@/features/admin-email-catalog/data'
import { figmaConfigured } from '@/features/admin-email-catalog/figma'
import { CatalogScreen } from '@/features/admin-email-catalog/screen'

export async function EmailLibraryPage({
  raw
}: {
  raw: Record<string, string | string[] | undefined>
}) {
  const auth = await requireRequestContext('admin')
  const filters = parseFilters(raw)
  const db = createServiceClient()
  const [data, counts, member] = await Promise.all([
    db ? readCatalog(db, filters).catch(() => null) : null,
    db ? countCatalog(db, filters) : null,
    adminAlsoMember()
  ])
  return (
    <AdminPage current="email-library" title="Email library" member={member}>
      {data ? (
        <CatalogScreen
          data={data}
          counts={counts}
          filters={filters}
          canUpload={auth.adminRole === 'super_admin'}
          figmaReady={figmaConfigured()}
        />
      ) : (
        <ErrorState
          title="The email library did not open"
          reason="Reload to try again."
          action={<ButtonLink href={catalogPageHref} label="Reload" />}
        />
      )}
    </AdminPage>
  )
}
