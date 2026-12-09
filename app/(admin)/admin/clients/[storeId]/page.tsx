import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import {
  readPlans,
  readStore,
  readSupportVisits,
  readKlaviyoHealth
} from '@/features/admin-console/data'
import { StoreScreen } from '@/features/admin-console/stores-screen'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readStoreControls } from '@/features/admin-console/store-controls-data'
import { parseStoreSection } from '@/features/admin-console/store-controls-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'

export const metadata: Metadata = { title: 'Store' }

/** One store (ADM-CONSOLE item 2). */
export default async function AdminStorePage({
  params,
  searchParams
}: {
  params: Promise<{ storeId: string }>
  searchParams: Promise<{ created?: string; section?: string }>
}) {
  const context = await requireRequestContext('admin')
  const id = z.uuid().safeParse((await params).storeId)
  if (!id.success) notFound()
  const [store, visits, plans, member, query, controls, health] =
    await Promise.all([
      readStore(id.data),
      readSupportVisits(id.data),
      readPlans(),
      adminAlsoMember(),
      searchParams,
      readStoreControls(id.data),
      readKlaviyoHealth()
    ])
  return (
    <AdminPage
      current="clients"
      title={store?.name ?? 'Store'}
      member={member}
      hideHeading
    >
      <StoreScreen
        store={store}
        visits={visits}
        plans={plans}
        created={query.created === '1'}
        controls={controls}
        health={health?.find((row) => row.storeId === id.data) ?? null}
        section={parseStoreSection(query.section)}
        isSuper={context.adminRole === 'super_admin'}
        canOpen={
          store?.status === 'active' &&
          (!!store.members.some(
            (m) =>
              m.profileId === context.userId &&
              m.status === 'active' &&
              m.accountActive
          ) ||
            !!visits?.some((v) => v.mine && v.open))
        }
      />
    </AdminPage>
  )
}
