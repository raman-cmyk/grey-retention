import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { agentEntries, agentStages } from '@/features/admin-console/agents'
import { readAiUsage, readPrompts } from '@/features/admin-console/data'
import { PromptsScreen } from '@/features/admin-console/prompts-screen'
import { tierModels } from '@/features/admin-console/tiers'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'

export const metadata: Metadata = { title: 'Prompt library' }

/** Every GROS agent, its tier and instructions (ADM-PROMPTS, owner pick 11). */
export default async function AdminPromptsPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string | string[]; stage?: string | string[] }>
}) {
  const params = await searchParams
  const query =
    typeof params.q === 'string' ? params.q.trim().slice(0, 120) : ''
  const stage =
    typeof params.stage === 'string' &&
    agentStages.includes(params.stage as (typeof agentStages)[number])
      ? params.stage
      : ''
  await requireRequestContext('admin')
  const [prompts, usage, member] = await Promise.all([
    readPrompts(),
    readAiUsage(30),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="prompts" title="Prompt library" member={member}>
      <PromptsScreen
        tiers={tierModels()}
        entries={agentEntries}
        stages={agentStages}
        prompts={prompts}
        usage={usage}
        query={query}
        stage={stage}
      />
    </AdminPage>
  )
}
