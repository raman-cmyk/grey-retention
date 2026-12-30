import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Industry } from '@/features/intelligence/taxonomy'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import {
  cardSchema,
  promptLibrary,
  promptsFor,
  type AutopilotPrompts,
  type LibraryPrompt,
  type PromptCard,
  type SavedPrompt
} from './library'

type Db = SupabaseClient<Database>

/** Every prompt with what super admins saved. Throws when unreadable. */
export async function readPromptLibrary(db: Db): Promise<LibraryPrompt[]> {
  const { data, error } = await untyped(db)
    .from('autopilot_prompts')
    .select('key,card,revision')
  if (error) throw error
  return promptLibrary((data ?? []) as unknown as SavedPrompt[])
}

export type PromptVersion = {
  revision: number
  card: PromptCard
  savedAt: string
}
/** The texts one prompt had, newest first. Throws when unreadable. */
export async function readPromptVersions(
  db: Db,
  key: string
): Promise<PromptVersion[]> {
  const { data, error } = await untyped(db)
    .from('autopilot_prompt_versions')
    .select('revision,card,saved_at')
    .eq('key', key)
    .order('revision', { ascending: false })
    .limit(20)
  if (error) throw error
  return (data ?? []).flatMap((row) => {
    const card = cardSchema.safeParse(row.card)
    return card.success
      ? [
          {
            revision: Number(row.revision),
            card: card.data,
            savedAt: String(row.saved_at)
          }
        ]
      : []
  })
}

/**
 * What Autopilot's planner reads for one store. `industry` and `words` are
 * the `key` and `words` that `industryFrom` gives (features/onboarding/strategy-data.ts). Needs the
 * server's own client: a store never reads GROS's prompts. Without a database
 * it gives GROS's originals; a failed read throws, so no plan is ever made on
 * other prompts than the ones the admin wrote.
 */
export async function readAutopilotPrompts(
  service: Db | null,
  store: { industry: Industry; words: string }
): Promise<AutopilotPrompts & { version: string }> {
  const prompts = promptsFor(
    service ? await readPromptLibrary(service) : promptLibrary(),
    store
  )
  return {
    ...prompts,
    version: createHash('sha256')
      .update(prompts.text)
      .digest('hex')
      .slice(0, 12)
  }
}
