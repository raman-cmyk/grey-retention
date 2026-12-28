import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import { readCatalog } from '@/features/admin-email-catalog/data'
import { parseFilters } from '@/features/admin-email-catalog/filters'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { AdminPackEditor } from '@/features/design-packs/admin-screens'
import { adminPacks, forPack } from '@/features/design-packs/data'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Design pack' }
const foundShown = 20

/** PACK-001: one design pack: its emails, and whether stores see it. */
export default async function AdminDesignPackPage({
  params,
  searchParams
}: {
  params: Promise<{ packId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const auth = await requireRequestContext('admin')
  const [{ packId }, { q }] = await Promise.all([params, searchParams])
  const db = createServiceClient()
  if (!db || !z.uuid().safeParse(packId).success) notFound()
  const canEdit = auth.adminRole === 'super_admin'
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : ''
  const [[pack], library, member] = await Promise.all([
    adminPacks(db, packId),
    query && canEdit
      ? readCatalog(db, parseFilters({ q: query })).catch(() => null)
      : null,
    adminAlsoMember()
  ])
  if (!pack) notFound()
  const found = library
    ? forPack(
        library.entries.map((entry) => entry.row),
        new Set(pack.emails.map((email) => email.id))
      ).slice(0, foundShown)
    : null
  return (
    <AdminPage current="design-packs" title={pack.name} member={member}>
      <AdminPackEditor
        pack={pack}
        canEdit={canEdit}
        query={query}
        found={found}
      />
    </AdminPage>
  )
}
