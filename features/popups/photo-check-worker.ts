import 'server-only'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent, type AiCall, type RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, aiTakesPictures, cappedAiEnv } from '@/features/ai/setup'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import type { AiImage } from '@/lib/providers/contracts'
import { logger } from '@/lib/logger'
import { untyped } from './data'
import {
  photoCheckAgent,
  samplePhotoCheck,
  samplesAllowed,
  type PhotoCheck,
  type PhotoLook
} from './photo-check'
import { imageSize } from '@/features/photo-tags/dimensions'
import type { DesignReasoning } from '@/features/ai/design-models'

/**
 * POP-FIX-105: drains the one-time photo checks (`brand_photo_checks`).
 *
 * - A photo is claimed only when its check starts at once (a claim is a
 *   try), and only while a whole check still fits before the deadline, so no
 *   claimed photo waits unstarted until its lease runs out.
 * - Up to `concurrency` checks run side by side; the database hands photos
 *   out round-robin across workspaces, the photos a popup looks at first.
 * - Each claimed photo is leased; its check is stored once
 *   (`finish_photo_check`) or its try is given back (`fail_photo_check`), so a
 *   crash or a second sweep never checks a finished photo again.
 *
 * The vision model is Gemini's cheapest tier (`label`, Flash-Lite), each call
 * capped at `callMs`, through the versioned agent runtime and the metered
 * budget ledger. The sample rule answers only on fake providers outside
 * production; a production server with no vision model checks nothing and
 * its photos wait (unused) until the model is set up.
 */

type Db = SupabaseClient<Database>

const photoCheckFetcher = createImageFetcher({
  accept: 'image/webp,image/png,image/jpeg'
})

export const photoCheckStep = {
  /** Checks running side by side. */
  concurrency: 4,
  /** One model call at most (the setup's own timeout, capped). */
  callMs: 10_000,
  /** The picture sent to the model. */
  maxBytes: 4_000_000,
  fetchTimeoutMs: 4_000,
  /**
   * The longest one check can take: two picture fetches (the smaller copy,
   * then the original), the model call and its database calls. A photo is
   * claimed only while this much time is left.
   */
  worstMs: 20_000,
  /** The width asked of image CDNs that resize on request. */
  pictureWidth: 768
}

export type PhotoCheckRun =
  | {
      checked: number
      failed: number
      /** Given back without using a try (out of AI budget, rate limited, down). */
      deferred: number
      mode: 'sample' | 'model'
      /** PHOTO-TAG-002: older checks given their design details. */
      detailed?: number
    }
  | { state: 'skipped'; reason: 'no_vision_model' }
  | { state: 'failed'; code: string }

export type CheckerMode = 'sample' | 'model'

/** How one photo is checked: the sample rule or the vision agent. */
export type PhotoChecker = (photo: {
  tenantId: string
  url: string
}) => Promise<
  | {
      ok: true
      /** PHOTO-TAG-002: a model look also carries the design details. */
      check: PhotoCheck | (PhotoLook & { width?: number; height?: number })
      by: 'model' | 'sample'
      model?: string
    }
  | { ok: false; code: string; wait?: PhotoWait }
>

/**
 * A failure that is not the photo's fault: the claim goes back without
 * using its try and waits; this run stops asking for the workspace (out of
 * AI budget) or for everyone (rate limited, provider or ledger down).
 */
export type PhotoWait = { scope: 'tenant' | 'all'; delaySeconds: number }

/** When the platform's or workspace's AI budget is spent. */
export const budgetWaitSeconds = 3_600
/** The shortest wait after a rate limit or an outage. */
export const outageWaitSeconds = 300

export function photoWaitFor(result: {
  code: string
  retryAfterSeconds?: number
}): PhotoWait | null {
  if (result.code === 'cap_reached')
    return { scope: 'tenant', delaySeconds: budgetWaitSeconds }
  if (result.code === 'rate_limited')
    return {
      scope: 'all',
      delaySeconds: Math.min(
        86_400,
        Math.max(outageWaitSeconds, Math.ceil(result.retryAfterSeconds ?? 0))
      )
    }
  if (result.code === 'unavailable' || result.code === 'ledger_unavailable')
    return { scope: 'all', delaySeconds: outageWaitSeconds }
  return null
}

type Claimed = { tenant_id: string; url: string; lease_token: string }

/** The library's own kind and words for a photo, for the sample rule. */
async function photoFacts(db: Db, tenantId: string, url: string) {
  const site = await db
    .from('brand_photos')
    .select('kind,alt')
    .eq('tenant_id', tenantId)
    .eq('url', url)
    .limit(1)
    .maybeSingle()
  if (site.data)
    return {
      kind:
        site.data.kind === 'product'
          ? ('product' as const)
          : ('lifestyle' as const),
      alt: site.data.alt
    }
  const product = await db
    .from('products')
    .select('title')
    .eq('tenant_id', tenantId)
    .eq('image_url', url)
    .limit(1)
    .maybeSingle()
  return { kind: 'product' as const, alt: product.data?.title ?? null }
}

export function sampleChecker(db: Db): PhotoChecker {
  return async ({ tenantId, url }) => {
    const facts = await photoFacts(db, tenantId, url)
    return {
      ok: true,
      check: samplePhotoCheck({ url, ...facts }),
      by: 'sample'
    }
  }
}

/**
 * A smaller copy of the picture, from image CDNs that resize on request
 * (Shopify's `width`). The model needs no more than this to see words and
 * badges; fewer bytes are faster to fetch and send, and cost less. Any other
 * address is sent as it is (the project has no image library to resize).
 */
export function smallerPictureUrl(
  url: string,
  width = photoCheckStep.pictureWidth
): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return url
  }
  const shopify =
    parsed.hostname === 'cdn.shopify.com' ||
    parsed.pathname.startsWith('/cdn/shop/')
  if (!shopify || parsed.protocol !== 'https:') return url
  const asked = Number(parsed.searchParams.get('width'))
  if (Number.isFinite(asked) && asked > 0 && asked <= width) return url
  parsed.searchParams.set('width', String(width))
  return parsed.toString()
}

/**
 * An AVIF, also one whose file says the general HEIF brand first (`mif1`)
 * and AVIF only among the brands it is compatible with. A HEIC photo can say
 * `mif1` too: the image library has no HEVC decoder and refuses it, so it
 * still fails cleanly, as an AVIF sequence (`avis`) does.
 */
function maybeAvif(bytes: Buffer) {
  if (bytes.length < 16 || bytes.toString('latin1', 4, 8) !== 'ftyp')
    return false
  const end = Math.min(bytes.readUInt32BE(0), bytes.length, 256)
  const brands = [bytes.toString('latin1', 8, 12)]
  for (let at = 16; at + 4 <= end; at += 4)
    brands.push(bytes.toString('latin1', at, at + 4))
  return brands.includes('avif') || brands.includes('mif1')
}

/** Reads the picture (public https only, size and time capped) for the model. */
export async function pictureFor(
  fetcher: ImageFetcher,
  url: string,
  options: {
    timeoutMs?: number
    width?: number
    /** Try the original when the smaller copy fails (the sweep does). */
    original?: boolean
  } = {}
): Promise<AiImage | { failure: string }> {
  const limits = {
    maxBytes: photoCheckStep.maxBytes,
    timeoutMs: options.timeoutMs ?? photoCheckStep.fetchTimeoutMs
  }
  const small = smallerPictureUrl(url, options.width)
  let got = await fetcher.fetch(small, limits)
  // The CDN's smaller copy failed: the original, once.
  if (!got.ok && small !== url && options.original !== false)
    got = await fetcher.fetch(url, limits)
  if (!got.ok) return { failure: `fetch_${got.failure}` }
  const type = sniffImage(got.bytes)?.contentType
  if (type === 'image/jpeg' || type === 'image/png' || type === 'image/webp')
    return {
      mediaType: type,
      base64: Buffer.from(got.bytes).toString('base64')
    }

  // An explicit AVIF URL can serve AVIF even with a narrower Accept header,
  // and a CDN keeps an old GIF as it is: a still WebP of either is sent.
  const bytes = Buffer.from(got.bytes)
  if (type === 'image/gif' || maybeAvif(bytes)) {
    const width = options.width ?? photoCheckStep.pictureWidth
    const converted = await sharp(bytes, { limitInputPixels: 32_000_000 })
      .autoOrient()
      .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 92 })
      .toBuffer()
      .catch(() => null)
    if (converted)
      return { mediaType: 'image/webp', base64: converted.toString('base64') }
  }
  return { failure: 'unsupported_image' }
}

export function modelChecker(ctx: {
  ai: AiCall
  memory: MemoryStore
  log: RunLog
  fetcher: ImageFetcher
  /** PHOTO-TAG-002: the admin's thinking level for the photo tagger. */
  reasoning?: DesignReasoning
  /** POP-IMG-101: a check on the spot fetches once, with a shorter wait. */
  picture?: { timeoutMs?: number; original?: boolean }
}): PhotoChecker {
  return async ({ tenantId, url }) => {
    const image = await pictureFor(ctx.fetcher, url, ctx.picture)
    if ('failure' in image) return { ok: false, code: image.failure }
    const buffer = Buffer.from(image.base64, 'base64')
    const stats = await sharp(buffer, { limitInputPixels: 32_000_000 })
      .stats()
      .catch(() => null)
    if (
      stats?.channels.every(({ min, max }) => max - min <= 2) ||
      stats?.channels[3]?.max === 0
    )
      return {
        ok: true,
        by: 'model',
        check: {
          ...samplePhotoCheck({ url: '', kind: 'product' }),
          kind: 'other',
          people: false,
          plainBackground: true,
          cropSafe: false,
          about: 'Blank or uniform image',
          uniform: true,
          promotionalWords: [],
          visualLabel: {
            view: 'other',
            packaging: 'absent',
            packagingText: [],
            otherProducts: false
          }
        }
      }
    let model: string | undefined
    const ai: AiCall = async (request) => {
      const result = await ctx.ai(
        ctx.reasoning
          ? {
              ...request,
              request: { ...request.request, reasoningEffort: ctx.reasoning }
            }
          : request
      )
      if (result.ok) model = result.model
      return result
    }
    const result = await runAgent(
      photoCheckAgent,
      { image },
      {
        tenantId,
        industry: null,
        callerKey: 'popup:photo-check',
        memory: ctx.memory,
        log: ctx.log,
        ai
      }
    )
    if (!result.ok) {
      const wait = photoWaitFor(result)
      if (wait)
        return { ok: false, code: `ai_${result.code}`.slice(0, 40), wait }
      // The photo's own problem (unreadable answer, refused picture): a try.
      return { ok: false, code: 'model_failed' }
    }
    if (result.provider === 'fake')
      return { ok: false, code: 'model_unavailable' }
    // The picture's own size, read from its file, for the email designer.
    const size = imageSize(Buffer.from(image.base64, 'base64'))
    return {
      ok: true,
      check: { ...result.output, ...(size ?? {}) },
      by: 'model',
      model
    }
  }
}

/**
 * Which checker runs here:
 * - `model` when Gemini is set up and takes pictures;
 * - `sample` only on fake providers outside production
 *   (`AI_DEFAULT_PROVIDER=fake`, or a development or test server with no AI
 *   key, as in CI's browser tests), never when `NODE_ENV` or `VERCEL_ENV` is
 *   production;
 * - otherwise none: photos stay pending and unused until a model is set up.
 */
export function photoChecker(
  db: Db,
  env: NodeJS.ProcessEnv = process.env,
  reasoning?: DesignReasoning,
  /** POP-IMG-101: tighter limits for a check on the spot. */
  limits: {
    callMs?: number
    picture?: { timeoutMs?: number; original?: boolean }
  } = {}
): { check: PhotoChecker; mode: CheckerMode } | null {
  const setup = aiSetup('label', env)
  if (
    setup.ready &&
    setup.provider !== 'fake' &&
    aiTakesPictures('label', env)
  ) {
    const capped = cappedAiEnv(
      'label',
      env,
      limits.callMs ?? photoCheckStep.callMs
    )
    const ledger = new SupabaseBudgetLedger(db)
    return {
      check: modelChecker({
        ai: (call) => runAi(call, { ledger, env: capped }),
        memory: new SupabaseMemoryStore(db),
        log: new SupabaseRunLog(db),
        fetcher: photoCheckFetcher,
        reasoning,
        picture: limits.picture
      }),
      mode: 'model'
    }
  }
  const fake =
    setup.provider === 'fake' &&
    (setup.reason === 'fake_selected' || setup.reason === 'missing_key') &&
    samplesAllowed(env)
  return fake ? { check: sampleChecker(db), mode: 'sample' } : null
}

export type ClaimedPhoto = Claimed

/**
 * Checks one claimed photo and stores the answer once (`finish_photo_check`),
 * gives its try back with the reason (`fail_photo_check`), or, when the
 * model is out of budget, rate limited or down, releases it without using
 * the try (`release_photo_check`). Never throws. Shared by the sweep and
 * POP-IMG-101's check on the spot.
 */
export async function checkClaimedPhoto(
  db: Db,
  check: PhotoChecker,
  row: Claimed
): Promise<
  | { state: 'checked'; check: PhotoCheck }
  | { state: 'failed' }
  | { state: 'wait'; wait: PhotoWait }
> {
  const give = async (code: string) => {
    const back = await untyped(db).rpc('fail_photo_check', {
      t: row.tenant_id,
      address: row.url,
      lease: row.lease_token,
      code
    })
    // The lease then runs out and the photo is taken again later.
    if (back.error)
      logger.warn('popups.photo_check_try_not_returned', {
        code: back.error.code ?? 'fail_failed'
      })
    return { state: 'failed' as const }
  }
  try {
    const answer = await check({ tenantId: row.tenant_id, url: row.url })
    if (!answer.ok) {
      if (!answer.wait) return await give(answer.code)
      const back = await untyped(db).rpc('release_photo_check', {
        t: row.tenant_id,
        address: row.url,
        lease: row.lease_token,
        delay_seconds: answer.wait.delaySeconds,
        code: answer.code
      })
      if (back.error)
        logger.warn('popups.photo_check_not_released', {
          code: back.error.code ?? 'release_failed'
        })
      return { state: 'wait', wait: answer.wait }
    }
    const stored = await untyped(db).rpc('finish_photo_check', {
      t: row.tenant_id,
      address: row.url,
      lease: row.lease_token,
      result: {
        ...answer.check,
        checkedBy: answer.by,
        ...(answer.model ? { model: answer.model.slice(0, 80) } : {})
      }
    })
    if (stored.error) return await give('store_failed')
    return { state: 'checked', check: answer.check }
  } catch {
    return await give('check_failed').catch(() => ({
      state: 'failed' as const
    }))
  }
}

/**
 * Checks due photos until the deadline (no photo is claimed unless a whole
 * check fits before it) or until `maxPhotos`. Never throws: problems are
 * logged and the try is given back.
 */
export async function runPhotoChecks(
  db: Db,
  options: {
    /** Absolute time (ms) by which every started check has finished. */
    deadline: number
    checker?: { check: PhotoChecker; mode: CheckerMode } | null
    now?: () => number
    concurrency?: number
    maxPhotos?: number
    worstMs?: number
    /**
     * PHOTO-TAG-002: after the due checks, use the time left to give older
     * checks (popup answers only) their design details. Model mode only.
     */
    details?: boolean
  }
): Promise<PhotoCheckRun> {
  const now = options.now ?? Date.now
  const chosen =
    options.checker === undefined ? photoChecker(db) : options.checker
  if (!chosen) return { state: 'skipped', reason: 'no_vision_model' }
  const { check, mode } = chosen
  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? photoCheckStep.concurrency, 50)
  )
  const maxPhotos = options.maxPhotos ?? Number.POSITIVE_INFINITY
  const worstMs = options.worstMs ?? photoCheckStep.worstMs
  let checked = 0,
    failed = 0,
    deferred = 0,
    claimedTotal = 0,
    drained = false,
    stopped = false,
    claimError: string | null = null
  const running = new Set<Promise<void>>()
  // Workspaces out of AI budget in this run: not claimed again until it ends.
  const skip = new Set<string>()

  const one = async (row: Claimed) => {
    const outcome = await checkClaimedPhoto(db, check, row)
    if (outcome.state === 'checked') checked++
    else if (outcome.state === 'failed') failed++
    else {
      deferred++
      if (outcome.wait.scope === 'all') stopped = true
      else skip.add(row.tenant_id)
    }
  }

  for (;;) {
    const free = concurrency - running.size
    const want = Math.min(free, maxPhotos - claimedTotal)
    if (
      !drained &&
      !stopped &&
      want > 0 &&
      now() + worstMs <= options.deadline
    ) {
      const claimed = await untyped(db).rpc('claim_photo_checks', {
        max_rows: Math.min(want, 50),
        // A real model checks again what the sample rule answered.
        recheck_samples: mode === 'model',
        skip_tenants: [...skip]
      })
      if (claimed.error) {
        claimError = claimed.error.code ?? 'claim_failed'
        logger.warn('popups.photo_checks_unavailable', { code: claimError })
        drained = true
      } else {
        const rows = (claimed.data ?? []) as Claimed[]
        if (rows.length < want) drained = true
        claimedTotal += rows.length
        for (const row of rows) {
          const task: Promise<void> = one(row).finally(() =>
            running.delete(task)
          )
          running.add(task)
        }
        if (rows.length) continue
      }
    }
    if (!running.size) break
    await Promise.race(running)
  }
  if (claimError && claimedTotal === 0)
    return { state: 'failed', code: 'claim_failed' }
  if (!options.details || mode !== 'model' || stopped)
    return { checked, failed, deferred, mode }
  const more = await drainDetails(db, check, {
    deadline: options.deadline,
    now,
    concurrency,
    worstMs,
    skip
  })
  return {
    checked,
    failed: failed + more.failed,
    deferred: deferred + more.deferred,
    mode,
    detailed: more.detailed
  }
}

/**
 * PHOTO-TAG-002: the second look for photos checked before the design
 * details existed. Their popup answers stay in use meanwhile; a look that
 * cannot finish gives its try back (budget, outage) or uses it (three).
 */
async function drainDetails(
  db: Db,
  check: PhotoChecker,
  o: {
    deadline: number
    now: () => number
    concurrency: number
    worstMs: number
    skip: Set<string>
  }
) {
  let detailed = 0,
    failed = 0,
    deferred = 0,
    drained = false,
    stopped = false
  const running = new Set<Promise<void>>()
  const end = async (row: Claimed, used: boolean) => {
    const back = await untyped(db).rpc('end_photo_detail', {
      t: row.tenant_id,
      address: row.url,
      lease: row.lease_token,
      used
    })
    if (back.error)
      logger.warn('photos.detail_not_ended', {
        code: back.error.code ?? 'end_failed'
      })
  }
  const one = async (row: Claimed) => {
    try {
      const answer = await check({ tenantId: row.tenant_id, url: row.url })
      if (!answer.ok) {
        if (answer.wait) {
          deferred++
          if (answer.wait.scope === 'all') stopped = true
          else o.skip.add(row.tenant_id)
          return await end(row, false)
        }
        failed++
        return await end(row, true)
      }
      const stored = await untyped(db).rpc('finish_photo_detail', {
        t: row.tenant_id,
        address: row.url,
        lease: row.lease_token,
        result: {
          ...answer.check,
          checkedBy: answer.by,
          ...(answer.model ? { model: answer.model.slice(0, 80) } : {})
        }
      })
      if (stored.error) {
        failed++
        await end(row, true)
      } else detailed++
    } catch {
      failed++
      await end(row, true).catch(() => undefined)
    }
  }
  for (;;) {
    const want = o.concurrency - running.size
    if (!drained && !stopped && want > 0 && o.now() + o.worstMs <= o.deadline) {
      const claimed = await untyped(db).rpc('claim_photo_details', {
        max_rows: Math.min(want, 50),
        skip_tenants: [...o.skip]
      })
      if (claimed.error) {
        logger.warn('photos.details_unavailable', {
          code: claimed.error.code ?? 'claim_failed'
        })
        drained = true
      } else {
        const rows = (claimed.data ?? []) as Claimed[]
        if (rows.length < want) drained = true
        for (const row of rows) {
          const task: Promise<void> = one(row).finally(() =>
            running.delete(task)
          )
          running.add(task)
        }
        if (rows.length) continue
      }
    }
    if (!running.size) break
    await Promise.race(running)
  }
  return { detailed, failed, deferred }
}
