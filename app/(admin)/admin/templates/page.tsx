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

type AdminTemplateSearch = Record<string, string | string[] | undefined>

export async function generateMetadata({
  searchParams
}: {
  searchParams: Promise<AdminTemplateSearch>
}): Promise<Metadata> {
  const { view } = await searchParams
  return { title: view === 'email-library' ? 'Email library' : 'Templates' }
}

/**
 * The email block library (ADM-TEMPLATES, owner pick 12): see every shared
 * block, retire one for every store, or fix its labels.
 */
export default async function AdminTemplatesPage({
  searchParams
}: {
  searchParams: Promise<AdminTemplateSearch>
}) {
  await requireRequestContext('admin')
  const q = await searchParams
  if (q.view === 'email-library') {
    const { EmailLibraryPage } =
      await import('@/features/admin-email-catalog/page')
    return <EmailLibraryPage raw={q} />
  }
  const kind = z.enum(blockKinds).safeParse(q.kind)
  const state = z.enum(blockStates).safeParse(q.state)
  const page = z.coerce.number().int().min(1).max(1000).safeParse(q.page)
  const category = z.string().max(150).safeParse(q.category)
  const filter = {
    kind: kind.success ? kind.data : null,
    state: state.success ? state.data : ('in_use' as const),
    page: page.success ? page.data : 1,
    category: category.data ?? null,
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
