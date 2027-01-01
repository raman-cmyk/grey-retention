import 'server-only'
import { after } from 'next/server'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
import { routeMs, runSourceReadings } from './readers'

/** The setup page's own limit (`maxDuration`, app/(gros)/setup/page.tsx). */
export const setupPageMs = 300_000

/**
 * ONB-CLIENT-001: reads the store right after the owner saved his website,
 * connected Klaviyo or pressed Try again, in place of waiting for the next
 * scheduled run (every 15 minutes at best). It is that same run, on the same
 * queue: each read is claimed once, so the two never read one source twice,
 * and what does not fit here stays queued for the schedule. Only with live
 * readers (`SITE_READER_MODE=live`): sample readers keep to the schedule.
 */
export function readStoreSoon(env: NodeJS.ProcessEnv = process.env) {
  if (env.SITE_READER_MODE !== 'live') return
  after(() => readWaiting())
}

/** Runs the readers until nothing waits or no whole run fits any more. */
export async function readWaiting(
  db = createServiceClient(),
  {
    now = Date.now,
    run = runSourceReadings
  }: { now?: () => number; run?: typeof runSourceReadings } = {}
) {
  if (!db) return
  const started = now()
  try {
    while (now() - started + 2 * routeMs <= setupPageMs) {
      const done = await run(db)
      // Nothing was taken: the rest is being read, paused or for later. A
      // read that failed was taken, and the others still wait.
      if (done.state === 'failed' || done.reads + done.failed === 0) return
      const waiting = await db.rpc('source_readings_waiting')
      if (waiting.error || !waiting.data) return
    }
  } catch (error) {
    logger.warn('Store not read right away; the schedule reads it', {
      code: String((error as { code?: unknown })?.code ?? 'read_now_error')
    })
  }
}
