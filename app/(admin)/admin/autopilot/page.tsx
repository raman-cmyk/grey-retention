import type { Metadata, Route } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { agentEntry } from '@/features/admin-console/agents'
import { AutopilotPromptsScreen } from '@/features/admin-console/autopilot-prompts-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readPromptLibrary } from '@/features/autopilot-prompts/read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Autopilot' }

/** AUTO-PROMPT-001: what Autopilot is told, by industry and by strategy. */
export default async function AdminAutopilotPage() {
  const context = await requireRequestContext('admin')
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, member] = await Promise.all([
    readPromptLibrary(db),
    adminAlsoMember()
  ])
  const planner = 'autopilot-planner'
  return (
    <AdminPage current="autopilot" title="Autopilot" member={member}>
      <AutopilotPromptsScreen
        library={library}
        isSuper={context.adminRole === 'super_admin'}
        planner={
          agentEntry(planner) ? (`/admin/prompts/${planner}` as Route) : null
        }
      />
    </AdminPage>
  )
}
