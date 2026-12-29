import type { Metadata } from 'next'
import { z } from 'zod'
import { AdminPage } from '@/components/gros/admin-nav'
import { readCreditCosts, readPlans } from '@/features/admin-console/data'
import { PlansScreen } from '@/features/admin-console/plans-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { paymentsSetup } from '@/lib/providers/payments'

export const metadata: Metadata = { title: 'Plans and billing' }

/** Plans, and every store's plan and billing (ADM-PLANS, owner pick 10). */
export default async function AdminPlansPage({
  searchParams
}: {
  searchParams: Promise<{ edit?: string }>
}) {
  await requireRequestContext('admin')
  const edit = z.uuid().safeParse((await searchParams).edit)
  const [plans, costs, member] = await Promise.all([
    readPlans(),
    readCreditCosts(),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="plans" title="Plans and billing" member={member}>
      <PlansScreen
        plans={plans}
        costs={costs}
        editing={edit.success ? edit.data : null}
        payments={paymentsSetup(process.env).mode}
      />
    </AdminPage>
  )
}
