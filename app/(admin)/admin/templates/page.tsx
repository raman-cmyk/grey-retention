import type { Metadata } from 'next'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import {
  blockStates,
  readBlockLibrary
} from '@/features/admin-console/blocks-read'
import { BlocksScreen } from '@/features/admin-console/blocks-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { blockKinds } from '@/features/email/design-engine/blocks'

export const metadata: Metadata = { title: 'Templates' }

/**
 * The email block library (ADM-TEMPLATES, owner pick 12): see every shared
 * block, retire one for every store, or fix its labels.
 */
export default async function AdminTemplatesPage({
  searchParams
}: {
  searchParams: Promise<{
    kind?: string
    state?: string
    page?: string
    category?: string
    q?: string
  }>
}) {
  await requireRequestContext('admin')
  const q = await searchParams
  const kind = z.enum(blockKinds).safeParse(q.kind)
  const state = z.enum(blockStates).safeParse(q.state)
  const page = z.coerce.number().int().min(1).max(1000).safeParse(q.page)
  const filter = {
    kind: kind.success ? kind.data : null,
    state: state.success ? state.data : ('in_use' as const),
    page: page.success ? page.data : 1,
    category: z.string().max(150).safeParse(q.category).success
      ? (q.category ?? null)
      : null,
    search: typeof q.q === 'string' ? q.q.slice(0, 100).trim() : ''
  }
  const [library, member] = await Promise.all([
    readBlockLibrary(filter),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="templates" title="Templates" member={member}>
      <BlocksScreen library={library} filter={filter} />
    </AdminPage>
  )
}
