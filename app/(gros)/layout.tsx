import { Suspense } from 'react'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { CreditsBar } from '@/features/credits/bar'
import { buyingFor } from '@/features/credits/buying'
import { readCredits } from '@/features/credits/data'
import { SupportBanner } from '@/features/support-visit/banner'
import { readSupportStatus } from '@/features/support-visit/status'

/**
 * The GROS screens (docs/design/BRAND.md): a signed-in workspace member
 * only, and no old AppShell around them (each page draws its own top bar).
 * While GROS support visits the store, a bar above every screen says so
 * (ADM-SUPPORT); another says when the store is out of credits
 * (GROS-CREDITS-001). They stream in on their own, so they never hold the
 * page.
 */
export default async function GrosLayout({
  children
}: {
  children: React.ReactNode
}) {
  await requireRequestContext('client')
  return (
    <>
      <Suspense fallback={null}>
        <SupportBar />
      </Suspense>
      <Suspense fallback={null}>
        <OutOfCredits />
      </Suspense>
      {children}
    </>
  )
}

async function SupportBar() {
  const ctx = await requireRequestContext('client')
  return (
    <SupportBanner
      status={await readSupportStatus(ctx.tenantId)}
      store={ctx.tenantId}
      storeName={ctx.tenantName}
      timezone={ctx.timezone}
      canEnd={ctx.tenantRole !== 'staff'}
    />
  )
}

async function OutOfCredits() {
  const ctx = await requireRequestContext('client')
  const credits = await readCredits(ctx)
  if (credits?.stop !== 'empty') return null
  return <CreditsBar credits={credits} buying={await buyingFor(ctx)} />
}
