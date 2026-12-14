import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'

type Rpc = {
  rpc(
    fn: 'autopilot_tick',
    args: { max_workspaces: number }
  ): PromiseLike<{ data: unknown; error: { code?: string } | null }>
}

/**
 * The sweep's autopilot step (AUD-AUTO-001), with the service-role client:
 * the database starts the next 15 days for workspaces with "Run my emails"
 * on whose plan is about to end, and moves their waiting plans on with
 * GROS's offer choice. Never throws: a failure is logged and waits for the
 * next run.
 */
export async function runAutopilotTick(
  db: SupabaseClient<Database>,
  maxWorkspaces = 50
): Promise<{ moved: number }> {
  try {
    const { data, error } = await (db as unknown as Rpc).rpc('autopilot_tick', {
      max_workspaces: maxWorkspaces
    })
    if (error) {
      logger.error('Autopilot step could not run', {
        code: error.code ?? 'autopilot_error'
      })
      return { moved: 0 }
    }
    return { moved: typeof data === 'number' ? data : 0 }
  } catch (error) {
    logger.error('Autopilot step could not run', {
      code: (error as { code?: string }).code ?? 'autopilot_error'
    })
    return { moved: 0 }
  }
}
