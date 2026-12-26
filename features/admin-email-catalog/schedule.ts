import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'

type ScheduleDatabase = Database & {
  public: {
    Functions: {
      ensure_catalog_label_schedule: {
        Args: Record<string, never>
        Returns: boolean
      }
      consume_catalog_label_token: {
        Args: { token: string }
        Returns: boolean
      }
    }
  }
}

const calls = (db: SupabaseClient<Database>) =>
  db as unknown as SupabaseClient<ScheduleDatabase>

/** Production alone arms the minute timer that keeps labelling uploads. */
export async function ensureCatalogSchedule(
  db: SupabaseClient<Database>,
  env: Record<string, string | undefined> = process.env
): Promise<boolean> {
  if (env.VERCEL_ENV !== 'production') return false
  try {
    const { data, error } = await calls(db).rpc(
      'ensure_catalog_label_schedule',
      {}
    )
    if (error || data !== true) throw Error('schedule_unavailable')
    return true
  } catch {
    logger.warn('Email library timer setup unavailable', {
      code: 'catalog_schedule_unavailable'
    })
    return false
  }
}

/** The timer's one-use token starts only an email library label run. */
export async function consumeCatalogToken(
  db: SupabaseClient<Database>,
  authorization: string | null
): Promise<boolean> {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization ?? '')?.[1]
  if (!token) return false
  try {
    const { data, error } = await calls(db).rpc('consume_catalog_label_token', {
      token
    })
    return !error && data === true
  } catch {
    return false
  }
}
