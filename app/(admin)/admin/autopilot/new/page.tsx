import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { AutopilotPromptEditor } from '@/features/admin-console/autopilot-prompt-editor'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  industriesOf,
  ownKey,
  type PromptCard
} from '@/features/autopilot-prompts/library'
import { promptLimits } from '@/features/autopilot-prompts/limits'
import { readPromptLibrary } from '@/features/autopilot-prompts/read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'New Autopilot prompt' }

const empty: Record<string, PromptCard> = {
  industry: { kind: 'industry', name: '', text: '', off: false, words: [] },
  strategy: {
    kind: 'strategy',
    name: '',
    when: '',
    text: '',
    off: false,
    industries: null
  }
}

/**
 * AUTO-PROMPT-001: a new industry or strategy (`kind`), or a copy of another
 * prompt (`copy`).
 */
export default async function NewAutopilotPromptPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin') notFound()
  const { kind, copy } = await searchParams
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, member] = await Promise.all([
    readPromptLibrary(db),
    adminAlsoMember()
  ])
  const copied = library.find((p) => p.key === copy)?.card
  const card = copied
    ? {
        ...copied,
        off: false,
        name: `${copied.name} copy`.slice(0, promptLimits.name)
      }
    : kind === 'industry' || kind === 'strategy'
      ? empty[kind]
      : undefined
  if (!card) notFound()
  return (
    <AdminPage
      current="autopilot"
      title={card.kind === 'industry' ? 'New industry' : 'New strategy'}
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
        prompt={{
          key: ownKey(crypto.randomUUID()),
          card,
          revision: 0,
          changed: true,
          own: true
        }}
        industries={industriesOf(library).map((p) => ({
          key: p.key,
          name: p.card.name
        }))}
        isSuper
      />
    </AdminPage>
  )
}
