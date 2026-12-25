import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'

type ScheduleDatabase = Database & {
  public: {
    Functions: {
      ensure_inbox_collection_schedule: {
        Args: Record<string, never>
        Returns: boolean
      }
      consume_inbox_collection_token: {
        Args: { token: string }
        Returns: boolean
      }
    }
  }
}

/** Production alone arms the fixed inbox timer. Each tick authenticates with
 * a short-lived, single-use token. Intake can still run if
 * scheduler setup needs repair; the existing GitHub trigger is a fallback. */
export async function ensureInboxSchedule(
  db: SupabaseClient<Database>,
  env: Record<string, string | undefined> = process.env
): Promise<boolean> {
  if (env.VERCEL_ENV !== 'production') return false
  try {
    const { data, error } = await (
      db as unknown as SupabaseClient<ScheduleDatabase>
    ).rpc('ensure_inbox_collection_schedule', {})
    if (error || data !== true) throw Error('schedule_unavailable')
    return true
  } catch {
    logger.warn('Inbox timer setup unavailable', {
      code: 'inbox_schedule_unavailable'
    })
    return false
  }
}

/** The token grants only this count-only intake call, expires in two minutes,
 * and is atomically consumed before any Gmail connection is opened. */
export async function consumeInboxScheduleToken(
  db: SupabaseClient<Database>,
  token: string
): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(token)) return false
  try {
    const { data, error } = await (
      db as unknown as SupabaseClient<ScheduleDatabase>
    ).rpc('consume_inbox_collection_token', { token })
    return !error && data === true
  } catch {
    return false
  }
}
