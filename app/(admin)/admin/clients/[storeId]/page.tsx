import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import {
  readPlans,
  readStore,
  readSupportVisits
} from '@/features/admin-console/data'
import { StoreScreen } from '@/features/admin-console/stores-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'

export const metadata: Metadata = { title: 'Store' }

/** One store (ADM-CONSOLE item 2). */
export default async function AdminStorePage({
  params,
  searchParams
}: {
  params: Promise<{ storeId: string }>
  searchParams: Promise<{ created?: string }>
}) {
  const id = z.uuid().safeParse((await params).storeId)
  if (!id.success) notFound()
  const [store, visits, plans, member, query] = await Promise.all([
    readStore(id.data),
    readSupportVisits(id.data),
    readPlans(),
    adminAlsoMember(),
    searchParams
  ])
  return (
    <AdminPage
      current="clients"
      title={store?.name ?? 'Store'}
      member={member}
      hideHeading={!store}
    >
      <StoreScreen
        store={store}
        visits={visits}
        plans={plans}
        created={query.created === '1'}
      />
    </AdminPage>
  )
}
