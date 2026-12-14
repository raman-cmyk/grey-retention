import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { readAiUsage } from '@/features/admin-console/data'
import { AiScreen } from '@/features/admin-console/ai-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { DesignModelsCard } from '@/features/admin-console/design-models-screen'
import { readDesignModelSettings } from '@/features/admin-console/design-models-data'

export const metadata: Metadata = { title: 'AI cost' }

const windows = [7, 30, 90] as const

/** AI spend per day, store, job, model and agent (ADM-CONSOLE item 6). */
export default async function AdminAiPage({
  searchParams
}: {
  searchParams: Promise<{ days?: string }>
}) {
  const ctx = await requireRequestContext('admin')
  const asked = Number((await searchParams).days)
  const days = windows.find((w) => w === asked) ?? 30
  const [usage, member, design] = await Promise.all([
    readAiUsage(days),
    adminAlsoMember(),
    readDesignModelSettings()
  ])
  return (
    <AdminPage current="ai" title="AI cost" member={member}>
      <DesignModelsCard
        settings={design}
        isSuper={ctx.adminRole === 'super_admin'}
      />
      <AiScreen
        usage={usage}
        isSuper={ctx.adminRole === 'super_admin'}
        days={days}
      />
    </AdminPage>
  )
}
