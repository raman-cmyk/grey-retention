import { NextResponse } from 'next/server'
import { cronAuthorized } from '@/features/cron/gate'
import { createServiceClient } from '@/lib/supabase/service'
import {
  photoChecker,
  runPhotoChecks
} from '@/features/popups/photo-check-worker'
import { revivePhotoChecks } from '@/features/popups/photo-reader'
import { readDesignChoices } from '@/features/ai/design-models'
import { stepProviderEnv } from '@/features/ai/step-env'
import { queueGalleries } from '@/features/photo-tags/galleries'

export const runtime = 'nodejs'
export const maxDuration = 120
/** Every started check ends by then, well inside `maxDuration`. */
const budgetMs = 100_000
/** PHOTO-TAG-002: the share given first to reading product galleries. */
const galleryMs = 12_000

/**
 * POP-FIX-105: the one-time brand photo checks, called by the scheduled jobs
 * workflow after the sweep (`Authorization: Bearer <CRON_SECRET>`). Four
 * checks side by side for up to 100 seconds, round-robin across workspaces;
 * safe to call twice at once (each photo is leased). Without a vision model
 * in production it checks nothing and says so.
 *
 * PHOTO-TAG-002: the one photo check for popups and emails. It first reads
 * new product galleries (12 seconds at most), runs on the model the admin
 * chose for the photo tagger, and uses time left over to give older checks
 * their design details.
 *
 * ONB-202: photos that ran out of tries on a problem since fixed are queued
 * again first, once per reader version (`photo-reader.ts`).
 */
export async function GET(request: Request) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503 }
    )
  const started = Date.now()
  const galleries = await queueGalleries(db, started + galleryMs)
  const choice = (await readDesignChoices(db)).photo_tagger
  const checker = photoChecker(
    db,
    stepProviderEnv('label', choice, process.env),
    choice.reasoning
  )
  // Only when a real model can look: otherwise the new tries would be lost.
  if (checker?.mode === 'model') await revivePhotoChecks(db)
  const photos = await runPhotoChecks(db, {
    deadline: started + budgetMs,
    checker,
    details: true
  }).catch(() => ({ state: 'failed' as const, code: 'photo_check_error' }))
  return NextResponse.json(
    { photos, galleries },
    {
      status: 'state' in photos && photos.state === 'failed' ? 500 : 200,
      headers: { 'cache-control': 'no-store' }
    }
  )
}
