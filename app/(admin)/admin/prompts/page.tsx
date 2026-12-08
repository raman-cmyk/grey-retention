import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { agentEntries, agentStages } from '@/features/admin-console/agents'
import { readAiUsage, readPrompts } from '@/features/admin-console/data'
import { PromptsScreen } from '@/features/admin-console/prompts-screen'
import { tierModels } from '@/features/admin-console/tiers'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'

export const metadata: Metadata = { title: 'Prompts and models' }

/** Every GROS agent, its tier and instructions (ADM-PROMPTS, owner pick 11). */
export default async function AdminPromptsPage() {
  await requireRequestContext('admin')
  const [prompts, usage, member] = await Promise.all([
    readPrompts(),
    readAiUsage(30),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="prompts" title="Prompts and models" member={member}>
      <PromptsScreen
        tiers={tierModels()}
        entries={agentEntries}
        stages={agentStages}
        prompts={prompts}
        usage={usage}
      />
    </AdminPage>
  )
}
