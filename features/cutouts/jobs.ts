import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { readPhotoLibrary } from '@/features/brand/onboarding/photo-library'
import {
  emailPhotoUrl,
  photoKey
} from '@/features/brand/onboarding/site/photos'
import { cutoutBucket, cutouts } from './store'

/**
 * IMG-CUT-001: the cut-out job. The app queues one `image.cutout` job per
 * product photo of a real store (`queueMissingCutouts`: the catalog's own
 * product pictures and the product photos the Site reader kept, never a
 * sample's); a worker outside the app (a scheduled GitHub Actions job, as
 * the inbox screenshots) asks for the photos waiting (`cutoutJobs`),
 * removes each background with an open model on its own machine
 * (scripts/product-cutouts.mjs), uploads the PNG through its signed link
 * and reports (`finishCutout`). No paid service; the original photo is
 * never changed.
 */

type Db = SupabaseClient<Database>

export const cutoutLimits = {
  /** Photos handed out per call: the worker asks again for the next. */
  perCall: 1,
  /** Claims a call makes at most to find one photo it can hand out. */
  claims: 5,
  /** Workspaces looked at per queueing pass, most recently synced first. */
  workspaces: 30,
  /** Photos queued per pass at most, over all workspaces. */
  queuedPerPass: 120,
  /** Time a queueing pass may take (the route has 60 s). */
  passMs: 35_000,
  maxSide: 1600,
  maxBytes: 8 * 1024 * 1024
}

/** One photo to cut out: where it is, and where the cut-out goes. */
export type CutoutJob = {
  job: string
  lease: string
  /** The store's own photo (https, a JPEG or PNG on a public host). */
  photo: string
  /** A signed upload link for cut/<cutout>.png (this one path). */
  upload: string
}

type Lease = { id: string; lease_token: string; subject_key: string }

const code = (error: unknown) =>
  String((error as { code?: unknown })?.code ?? 'unknown')

/** How many cut-outs are due now (claims nothing). */
export async function cutoutsWaiting(db: Db) {
  const { count, error } = await db
    .from('platform_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'image.cutout')
    .in('status', ['queued', 'retry_wait'])
    .lte('available_at', new Date().toISOString())
  if (error) throw error
  return count ?? 0
}

/**
 * Queues a cut-out for every product photo that has none yet, in the
 * workspaces whose real Klaviyo catalog was read (a sample catalog's
 * pictures are never cut out). One workspace failing never stops the
 * others; returns how many were queued.
 */
export async function queueMissingCutouts(db: Db): Promise<number> {
  const live = await db
    .from('catalog_status')
    .select('tenant_id')
    .eq('live', true)
    .order('updated_at', { ascending: false })
    .limit(cutoutLimits.workspaces)
  if (live.error) throw live.error
  let queued = 0
  const until = Date.now() + cutoutLimits.passMs
  for (const { tenant_id: tenant } of live.data ?? []) {
    if (queued >= cutoutLimits.queuedPerPass || Date.now() > until) break
    try {
      const [library, have] = await Promise.all([
        readPhotoLibrary(db, tenant),
        cutouts(db)
          .from('product_cutouts')
          .select('source_key')
          .eq('tenant_id', tenant)
          .limit(1000)
      ])
      if (have.error) throw have.error
      const known = new Set((have.data ?? []).map((r) => r.source_key))
      for (const photo of library) {
        if (queued >= cutoutLimits.queuedPerPass || Date.now() > until) break
        if (photo.kind !== 'product' || !emailPhotoUrl(photo.url)) continue
        const key = photoKey(photo.url)
        if (known.has(key)) continue
        known.add(key)
        const asked = await cutouts(db).rpc('queue_product_cutout', {
          t: tenant,
          source_url: photo.url,
          source_key: key,
          product: photo.productId
        })
        if (asked.error) throw asked.error
        // null: the workspace has as many cut-outs as it may.
        if (asked.data === null) break
        queued++
      }
    } catch (error) {
      logger.warn('Cut-outs not queued for a workspace', { code: code(error) })
    }
  }
  return queued
}

async function fail(db: Db, job: string, lease: string, failure: string) {
  const failed = await cutouts(db).rpc('fail_product_cutout', {
    job,
    lease,
    failure
  })
  if (failed.error)
    logger.warn('Cut-out failure not recorded', {
      code: failed.error.code ?? 'unknown',
      failure
    })
  return failed.error
}

/** Claims up to `perCall` cut-out jobs and signs where each one uploads. */
export async function cutoutJobs(db: Db): Promise<CutoutJob[]> {
  const jobs: CutoutJob[] = []
  for (
    let i = 0;
    i < cutoutLimits.claims && jobs.length < cutoutLimits.perCall;
    i++
  ) {
    const claimed = await db.rpc('claim_platform_job', {
      kinds: ['image.cutout']
    })
    if (claimed.error) throw claimed.error
    const job = (claimed.data as unknown as Lease[] | null)?.[0]
    if (!job) break
    const row = await cutouts(db)
      .from('product_cutouts')
      .select('id,source_url,state')
      .eq('id', job.subject_key)
      .maybeSingle()
    // A read that failed is tried again later, never failed for good.
    if (row.error) {
      await fail(db, job.id, job.lease_token, 'failed')
      continue
    }
    // Checked again before it is handed out: an address that no longer
    // passes is failed, never downloaded.
    if (!row.data || !emailPhotoUrl(row.data.source_url)) {
      await fail(db, job.id, job.lease_token, 'not_a_photo')
      continue
    }
    const upload = await db.storage
      .from(cutoutBucket)
      .createSignedUploadUrl(`cut/${row.data.id}.png`, { upsert: true })
    if (upload.error || !upload.data) {
      await fail(db, job.id, job.lease_token, 'upload_failed')
      continue
    }
    jobs.push({
      job: job.id,
      lease: job.lease_token,
      photo: row.data.source_url,
      upload: upload.data.signedUrl
    })
  }
  return jobs
}

export const cutoutFailures = [
  'fetch_failed',
  'not_a_photo',
  'too_large',
  'no_subject',
  'failed',
  'upload_failed'
] as const

export const cutoutResult = z.union([
  z
    .object({
      job: z.uuid(),
      lease: z.uuid(),
      width: z.number().int().min(16).max(cutoutLimits.maxSide),
      height: z.number().int().min(16).max(cutoutLimits.maxSide),
      bytes: z.number().int().min(1).max(cutoutLimits.maxBytes)
    })
    .strict(),
  z
    .object({
      job: z.uuid(),
      lease: z.uuid(),
      failure: z.enum(cutoutFailures)
    })
    .strict()
])

/**
 * Records one cut-out the worker uploaded (or why it could not), and
 * finishes the job. A report that does not match the stored picture fails
 * the cut-out's attempt; a retry overwrites the same picture, never two.
 */
export async function finishCutout(
  db: Db,
  result: z.infer<typeof cutoutResult>
): Promise<{ ok: true; made: boolean } | { ok: false; code: string }> {
  if ('failure' in result) {
    const error = await fail(db, result.job, result.lease, result.failure)
    return error
      ? { ok: false, code: error.code ?? 'error' }
      : { ok: true, made: false }
  }
  const recorded = await cutouts(db).rpc('record_product_cutout', {
    job: result.job,
    lease: result.lease,
    width: result.width,
    height: result.height,
    bytes: result.bytes
  })
  if (!recorded.error) return { ok: true, made: true }
  // The stored picture is missing or is not the one reported.
  if (recorded.error.code === '23514') {
    await fail(db, result.job, result.lease, 'upload_failed')
    return { ok: true, made: false }
  }
  return { ok: false, code: recorded.error.code ?? 'error' }
}
