import { Suspense } from 'react'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { SupportBanner } from '@/features/support-visit/banner'
import { readSupportStatus } from '@/features/support-visit/status'

/**
 * The GROS screens (docs/design/BRAND.md): a signed-in workspace member
 * only, and no old AppShell around them (each page draws its own top bar).
 * While GROS support visits the store, a bar above every screen says so
 * (ADM-SUPPORT). It streams in on its own, so it never holds the page.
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
