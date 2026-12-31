import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { AutopilotPromptEditor } from '@/features/admin-console/autopilot-prompt-editor'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { industriesOf } from '@/features/autopilot-prompts/library'
import {
  readPromptLibrary,
  readPromptVersions
} from '@/features/autopilot-prompts/read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Autopilot prompt' }

/** AUTO-PROMPT-001: one prompt's editor. */
export default async function AdminAutopilotPromptPage({
  params
}: {
  params: Promise<{ key: string }>
}) {
  const context = await requireRequestContext('admin')
  const { key } = await params
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, versions, member] = await Promise.all([
    readPromptLibrary(db),
    readPromptVersions(db, key),
    adminAlsoMember()
  ])
  const prompt = library.find((p) => p.key === key)
  if (!prompt) notFound()
  return (
    <AdminPage
      current="autopilot"
      title={prompt.card.name}
      member={member}
      hideHeading={false}
    >
      <div>
        <ButtonLink
          href={'/admin/autopilot' as Route}
          label="All prompts"
          kind="outline"
        />
      </div>
      <AutopilotPromptEditor
        prompt={prompt}
        versions={versions}
        industries={industriesOf(library).map((p) => ({
          key: p.key,
          name: p.card.name
        }))}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
