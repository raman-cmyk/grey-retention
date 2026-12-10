import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { agentEntry } from '@/features/admin-console/agents'
import { readAiUsage, readPrompt } from '@/features/admin-console/data'
import { PromptScreen } from '@/features/admin-console/prompts-screen'
import { tierModels } from '@/features/admin-console/tiers'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'

export const metadata: Metadata = { title: 'Agent instructions' }

/** One agent: instructions in use, edit, versions (ADM-PROMPTS). */
export default async function AdminAgentPage({
  params,
  searchParams
}: {
  params: Promise<{ agent: string }>
  searchParams: Promise<{ v?: string }>
}) {
  await requireRequestContext('admin')
  const entry = agentEntry((await params).agent)
  if (!entry) notFound()
  const v = Number((await searchParams).v)
  const [versions, usage, member] = await Promise.all([
    readPrompt(entry.locked ? '' : entry.key),
    readAiUsage(30),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="prompts" title={entry.label} member={member}>
      <PromptScreen
        entry={entry}
        versions={versions}
        tiers={tierModels()}
        use={usage?.byAgent.find((a) => a.agent === entry.key) ?? null}
        usageAvailable={usage?.accounting?.version === 1}
        shown={Number.isInteger(v) && v > 0 ? v : null}
      />
    </AdminPage>
  )
}
