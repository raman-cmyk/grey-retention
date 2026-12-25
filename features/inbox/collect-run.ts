import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { inboxConfig } from './config'
import { pollInbox } from './worker'

/** Frequent intake only: existing lease/deduplication, no AI or sending. */
export async function collectInbox(db: SupabaseClient<Database>) {
  const config = inboxConfig()
  if (!config.ready) return { state: 'failed', code: 'inbox_not_configured' }
  return pollInbox(db, config.transport, {
    limits: { budgetMs: 40_000, messagesPerPoll: 50 }
  })
}
