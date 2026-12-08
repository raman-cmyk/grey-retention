import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { SupabaseMemoryStore } from '@/features/agents/supabase-stores'
import type { PromptReference, PromptReader } from './resolve'
import { resolvePrompt } from './resolve'

/** Uses the same version-checked, one-minute cache as agent instructions. */
export async function configuredPrompt(
  reference: PromptReference,
  defaults: string,
  read?: PromptReader
) {
  if (!read) {
    const db = createServiceClient()
    if (db) {
      const memory = new SupabaseMemoryStore(db)
      read = (key) => memory.promptEdit(key)
    }
  }
  return resolvePrompt(reference, defaults, read)
}
