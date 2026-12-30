import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

export type AutopilotPrompts = {
  /** What the planner is told for this industry, general part first. */
  text: string
  version: string
  industry: { key: string; name: string }
  strategies: { key: string; name: string; when: string }[]
}

/**
 * AUTOPILOT-001: the place where Autopilot asks for its prompts. The admin's
 * Autopilot prompter (AUTO-PROMPT-001) replaces this body; until then there
 * are none and the planner works from its own instructions. Throws when a read
 * fails.
 */
export async function readAutopilotPrompts(
  _service: SupabaseClient<Database>,
  industry: { industry: string; words: string }
): Promise<AutopilotPrompts> {
  return {
    text: '',
    version: 'none',
    industry: { key: industry.industry, name: industry.words },
    strategies: []
  }
}
