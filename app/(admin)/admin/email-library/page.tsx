import type { Metadata } from 'next'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { industries } from '@/features/intelligence/taxonomy'
import { catalogEmailTypes } from '@/features/admin-email-catalog/contracts'
import { readCatalog } from '@/features/admin-email-catalog/data'
import { figmaConfigured } from '@/features/admin-email-catalog/figma'
import { CatalogScreen } from '@/features/admin-email-catalog/screen'

export const metadata: Metadata = { title: 'Email library' }
export const dynamic = 'force-dynamic'

export default async function EmailLibraryPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const auth = await requireRequestContext('admin')
  const raw = await searchParams
  const filters = {
    q: typeof raw.q === 'string' ? raw.q.trim().slice(0, 120) : '',
    niche: z.enum(industries).safeParse(raw.niche).data ?? null,
    type: z.enum(catalogEmailTypes).safeParse(raw.type).data ?? null,
    page: z.coerce.number().int().min(1).max(1000).safeParse(raw.page).data ?? 1
  }
  const db = createServiceClient()
  const [data, member] = await Promise.all([
    db ? readCatalog(db, filters).catch(() => null) : null,
    adminAlsoMember()
  ])
  return (
    <AdminPage current="email-library" title="Email library" member={member}>
      {data ? (
        <CatalogScreen
          data={data}
          filters={filters}
          canUpload={auth.adminRole === 'super_admin'}
          figmaReady={figmaConfigured()}
        />
      ) : (
        <ErrorState
          title="The email library did not open"
          reason="Reload to try again."
          action={<ButtonLink href="/admin/email-library" label="Reload" />}
        />
      )}
    </AdminPage>
  )
}
