import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/**
 * A design step that waits for its pictures (a library, upload or scratch
 * copy drawn outside the app) cannot wait inside one claim: it saves its
 * work and waits (`waitForPictures`). The copy job runs it again once its
 * pictures are in; past its time, the sweep draws the email with coded
 * blocks (D16).
 */

type Db = SupabaseClient<Database>

/**
 * The database's limits (`wait_email_round`), repeated here: the database
 * refuses past them whatever these say.
 */
export const pictureWaits = {
  minSeconds: 60,
  maxSeconds: 3_600,
  /** Waits per design step. */
  perStep: 6
}

export type WaitResult =
  | { ok: true; waits: number }
  | {
      ok: false
      /**
       * `lease`: the claim is gone (it ran out or moved on); `step`: the
       * build is not on its design step (the claim is still held: fail
       * it); `too_many`: the step waited 6 times; `refused`: the work.
       */
      reason: 'lease' | 'step' | 'too_many' | 'refused'
    }

/**
 * Saves the design step's work and waits at most `seconds` for its
 * pictures, kept within the database's 1 minute to 1 hour. The claim ends
 * and its try is given back; the step's save count stays the database's
 * own. Errors other than a refusal throw, as does a time that is not a
 * number (a caller's bug, never read as refused work).
 */
export async function waitForPictures(
  db: Db,
  input: { build: string; lease: string; work: object; seconds: number }
): Promise<WaitResult> {
  if (!Number.isFinite(input.seconds))
    throw new Error('A wait needs a number of seconds')
  const seconds = Math.min(
    pictureWaits.maxSeconds,
    Math.max(pictureWaits.minSeconds, Math.round(input.seconds))
  )
  const { data, error } = await db.rpc('wait_email_round', {
    build: input.build,
    lease: input.lease,
    work: input.work as never,
    seconds
  })
  if (!error) return { ok: true, waits: data }
  if (error.code === 'PT409')
    return {
      ok: false,
      reason: error.details === 'not_design_step' ? 'step' : 'lease'
    }
  if (error.code === '22023')
    return {
      ok: false,
      reason: error.details === 'too_many_waits' ? 'too_many' : 'refused'
    }
  throw error
}
