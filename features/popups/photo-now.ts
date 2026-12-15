import 'server-only'
import { after } from 'next/server'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { readDesignChoices } from '@/features/ai/design-models'
import { runAi } from '@/features/ai/run'
import { aiSetup, aiTakesPictures, cappedAiEnv } from '@/features/ai/setup'
import { stepProviderEnv } from '@/features/ai/step-env'
import { liveImageFetcher } from '@/features/inbox/image-fetch'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
import type { PhotoCheck } from './photo-check'
import {
  isSvg,
  shapeCopy,
  type PhotoShape,
  type ShapeAnswer
} from './photo-shape'
import { shapeFromBytes } from './photo-shape-server'
import { getServerEnvironment } from '@/lib/env/server'
import {
  checkClaimedPhoto,
  photoChecker,
  pictureFor,
  type ClaimedPhoto,
  type CheckerMode,
  type PhotoChecker
} from './photo-check-worker'
import { applyPhotoRank, popupPhotoRankAgent } from './photo-rank'
import {
  imageSlotOf,
  photosToCheckNow,
  photosToMeasure,
  rankPopupPhotos,
  type PhotoCandidate
} from './photo-pick'
import { cleanPhoto } from './photo-check'
import type { CompiledTemplate } from './compile'
import { untyped } from './data'

/**
 * POP-IMG-101: checks on the spot. When the owner chooses a popup style
 * ("Use this": checks and ranking together within about ten seconds) or
 * opens its Ready screen (at most five seconds, then it renders with the
 * fallback), the popup's top candidate photos (at most 8) are checked side
 * by side: each fetch once (2.5 s), each model call at most 5 s. Checks
 * still running at the deadline finish after the response. They use the
 * same leases and stored answers as the scheduled sweep
 * (`claim_named_photo_checks` then `finish_photo_check`), but never use a
 * photo's try: any failure gives the photo back with a short wait
 * (`quickChecker`), and only the sweep spends tries. A photo tried on the
 * spot is not tried again on the spot for five minutes. Without a vision
 * model in production nothing is checked (the popup uses its safe
 * fallback). The caller has already checked that the person may change
 * this workspace's popups; the server's own client does the work.
 */
export const nowLimits = {
  photos: 8,
  callMs: 5_000,
  fetchMs: 2_500,
  /** Ranking: at most this many thumbnails, this small. */
  rankPhotos: 5,
  thumbWidth: 256,
  thumbMs: 1_500,
  rankMs: 5_000,
  /** Ranking starts only with at least this much time left. */
  minRankMs: 3_500,
  /** "Use this": checks and ranking together. */
  chooseMs: 10_000,
  /** The Ready screen waits this long for checks, then renders. */
  readyMs: 5_000
}

type Checker = { check: PhotoChecker; mode: CheckerMode } | null

async function nowChecker(
  db: NonNullable<ReturnType<typeof createServiceClient>>,
  env: NodeJS.ProcessEnv
): Promise<Checker> {
  const choice = await readDesignChoices(db)
    .then((c) => c.photo_tagger)
    .catch(() => null)
  return photoChecker(
    db,
    choice ? stepProviderEnv('label', choice, env) : env,
    choice?.reasoning,
    {
      callMs: nowLimits.callMs,
      picture: { timeoutMs: nowLimits.fetchMs, original: false }
    }
  )
}

/** A photo tried on the spot is not tried again on the spot for this long. */
export const nowThrottleMs = 5 * 60_000
const tried = new Map<string, number>()

/** For tests: forget which photos were tried on the spot. */
export function forgetPhotoTries() {
  tried.clear()
}

/** How long a photo the quick check could not finish waits for the sweep. */
export const quickWaitSeconds = 120

/**
 * The quick check never uses a photo's try: any failure (a slow or broken
 * fetch, a slow model, an answer it could not use) gives the photo back
 * with a short wait, and the scheduled sweep (which may spend tries) checks
 * it properly.
 */
export function quickChecker(check: PhotoChecker): PhotoChecker {
  return async (photo) => {
    try {
      const answer = await check(photo)
      if (answer.ok || answer.wait) return answer
      return {
        ok: false,
        code: `quick_${answer.code}`
          .toLowerCase()
          .replace(/[^a-z_]/g, '_')
          .slice(0, 40),
        wait: { scope: 'tenant', delaySeconds: quickWaitSeconds }
      }
    } catch {
      return {
        ok: false,
        code: 'quick_check_failed',
        wait: { scope: 'tenant', delaySeconds: quickWaitSeconds }
      }
    }
  }
}

/** Keeps work going after the response when Next allows it (`after`). */
function finishLater(work: Promise<unknown>) {
  try {
    after(() => work)
  } catch {
    // Outside a request (tests, scripts): the work simply continues.
  }
}

/**
 * Checks these photos of the workspace now (those due only, and none tried
 * on the spot in the last five minutes). Waits at most `budgetMs`; checks
 * still running then finish after the response (their answers are stored
 * for the next look). Returns the answers it has by then. Never throws, and
 * never uses a photo's try.
 */
export async function checkPhotosNow(
  tenantId: string,
  urls: readonly string[],
  options: {
    env?: NodeJS.ProcessEnv
    /** The longest the caller waits (default 8 s). */
    budgetMs?: number
    /** For tests: the server client and the checker. */
    db?: Parameters<typeof checkClaimedPhoto>[0]
    checker?: Checker
    now?: () => number
  } = {}
): Promise<Map<string, PhotoCheck>> {
  const found = new Map<string, PhotoCheck>()
  const now = options.now ?? Date.now
  const started = now()
  const wanted = [...new Set(urls)]
    .filter(
      (u) => (tried.get(`${tenantId}:${u}`) ?? 0) < started - nowThrottleMs
    )
    .slice(0, nowLimits.photos)
  if (!wanted.length) return found
  try {
    const db = options.db ?? createServiceClient()
    if (!db) return found
    const chosen =
      options.checker !== undefined
        ? options.checker
        : await nowChecker(
            db as NonNullable<ReturnType<typeof createServiceClient>>,
            options.env ?? process.env
          )
    if (!chosen) return found
    if (tried.size > 5000) tried.clear()
    for (const u of wanted) tried.set(`${tenantId}:${u}`, started)
    const claimed = await untyped(db).rpc('claim_named_photo_checks', {
      t: tenantId,
      addresses: wanted
    })
    if (claimed.error) {
      logger.warn('popups.photo_now_unavailable', {
        code: claimed.error.code ?? 'claim_failed'
      })
      return found
    }
    const rows = (claimed.data ?? []) as ClaimedPhoto[]
    const check = quickChecker(chosen.check)
    const all = Promise.allSettled(
      rows.map(async (row) => {
        const o = await checkClaimedPhoto(db, check, row)
        if (o.state === 'checked') found.set(row.url, o.check)
      })
    )
    const left = Math.max(0, (options.budgetMs ?? 8_000) - (now() - started))
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = await Promise.race([
      all.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), left)
      })
    ])
    clearTimeout(timer)
    if (!done) finishLater(all)
    return new Map(found)
  } catch (error) {
    logger.warn('popups.photo_now_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return found
  }
}

/**
 * POP-IMG-102: without real adapters (tests, local runs, CI) nothing is
 * fetched: a picture named like an SVG, icon, logo or badge is an icon,
 * anything else a photo.
 */
export function sampleShape(url: string): ShapeAnswer {
  if (isSvg(url)) return { shape: 'icon', reason: 'svg' }
  let file = url
  try {
    file = decodeURIComponent(new URL(url).pathname)
  } catch {
    // Keep the raw address.
  }
  return /icon|logo|badge|sticker|shipping[-_ ]?protection|gift[-_ ]?card/i.test(
    file
  )
    ? { shape: 'icon', reason: 'sample_icon' }
    : { shape: 'photo', reason: 'sample_photo' }
}

/** The width asked of image CDNs for the shape look. */
export const shapeWidth = 512

/**
 * POP-IMG-102: measures these pictures' shapes now (a real photo or an
 * icon), without AI, from the 512-pixel copy (`shapeFromBytes`), side by
 * side within the budget, and stores the answers (`record_photo_shapes`).
 * A picture that cannot be fetched is left for later (tried again on the
 * spot after five minutes). Returns what it learned. Never throws.
 */
export async function measureShapesNow(
  tenantId: string,
  urls: readonly string[],
  options: {
    budgetMs?: number
    fetcher?: ImageFetcher | null
    db?: { rpc: (fn: string, args: object) => PromiseLike<{ error: unknown }> }
    now?: () => number
  } = {}
): Promise<Map<string, PhotoShape | null>> {
  const found = new Map<string, PhotoShape | null>()
  const now = options.now ?? Date.now
  const started = now()
  const wanted = [...new Set(urls)]
    .filter(
      (u) =>
        (tried.get(`shape:${tenantId}:${u}`) ?? 0) < started - nowThrottleMs
    )
    .slice(0, nowLimits.photos)
  if (!wanted.length) return found
  try {
    const db = options.db ?? createServiceClient()
    if (!db) return found
    const real = getServerEnvironment().ADAPTER_MODE === 'real'
    const fetcher =
      options.fetcher !== undefined
        ? options.fetcher
        : real
          ? liveImageFetcher
          : null
    for (const u of wanted) tried.set(`shape:${tenantId}:${u}`, started)
    const answers: (ShapeAnswer & { url: string })[] = []
    const all = Promise.allSettled(
      wanted.map(async (url) => {
        if (!fetcher) {
          answers.push({ url, ...sampleShape(url) })
          return
        }
        // The original (never a copy the store shrank), 512 pixels wide.
        const copy = shapeCopy(url, shapeWidth)
        const got = await fetcher.fetch(copy.url, {
          maxBytes: 4_000_000,
          timeoutMs: nowLimits.fetchMs
        })
        if (!got.ok) return
        answers.push({
          url,
          ...shapeFromBytes(copy.url, got.bytes, copy.resizedTo)
        })
      })
    )
    const left = Math.max(0, (options.budgetMs ?? 3_000) - (now() - started))
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      all,
      new Promise((resolve) => {
        timer = setTimeout(resolve, left)
      })
    ])
    clearTimeout(timer)
    const ready = answers.splice(0)
    if (ready.length) {
      const { error } = await untyped(db).rpc('record_photo_shapes', {
        t: tenantId,
        shapes: ready.map((a) => ({
          url: a.url,
          shape: a.shape,
          reason: a.reason,
          ...(a.width ? { width: a.width } : {}),
          ...(a.height ? { height: a.height } : {})
        }))
      })
      if (error)
        logger.warn('popups.photo_shapes_not_recorded', {
          code: (error as { code?: string }).code ?? 'record_failed'
        })
      for (const a of ready) found.set(a.url, a.shape)
    }
    return found
  } catch (error) {
    logger.warn('popups.photo_shapes_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return found
  }
}

/**
 * One cheap vision call that orders the clean candidates (thumbnails, at
 * most 5) for this popup's picture. Null without a real vision model, on
 * any failure, or with fewer than two photos: the deterministic order
 * stands. Metered through the budget ledger like every agent.
 */
export async function rankPhotosWithAi(
  tenantId: string,
  urls: readonly string[],
  ctx: {
    slot: string
    brandName: string
    colors: string[]
    product: string | null
  },
  options: {
    env?: NodeJS.ProcessEnv
    fetcher?: ImageFetcher
    /** The time left for the whole ranking (thumbnails and the call). */
    budgetMs?: number
  } = {}
): Promise<string[] | null> {
  const env = options.env ?? process.env
  const top = urls.slice(0, nowLimits.rankPhotos)
  const budget = options.budgetMs ?? nowLimits.rankMs + nowLimits.thumbMs
  // Not worth starting without time for the thumbnails and a short call.
  if (top.length < 2 || budget < nowLimits.minRankMs) return null
  const setup = aiSetup('label', env)
  if (
    !setup.ready ||
    setup.provider === 'fake' ||
    !aiTakesPictures('label', env)
  )
    return null
  const db = createServiceClient()
  if (!db) return null
  try {
    const fetcher = options.fetcher ?? liveImageFetcher
    const pictures = await Promise.all(
      top.map((u) =>
        pictureFor(fetcher, u, {
          timeoutMs: nowLimits.thumbMs,
          width: nowLimits.thumbWidth,
          original: false
        })
      )
    )
    const usable = top.filter((_, i) => !('failure' in pictures[i]!))
    const images = pictures.filter(
      (p): p is Exclude<typeof p, { failure: string }> => !('failure' in p)
    )
    if (images.length < 2) return null
    const ledger = new SupabaseBudgetLedger(db)
    const result = await runAgent(
      popupPhotoRankAgent,
      { images, ...ctx },
      {
        tenantId,
        industry: null,
        callerKey: 'popup:photo-rank',
        memory: new SupabaseMemoryStore(db),
        log: new SupabaseRunLog(db),
        ai: (call) =>
          runAi(call, {
            ledger,
            env: cappedAiEnv(
              call.purpose,
              env,
              Math.min(nowLimits.rankMs, budget - nowLimits.thumbMs)
            )
          })
      }
    )
    if (!result.ok || result.provider === 'fake') return null
    const ordered = applyPhotoRank(usable, result.output.order)
    return [...ordered, ...urls.filter((u) => !ordered.includes(u))]
  } catch (error) {
    logger.warn('popups.photo_rank_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return null
  }
}

/**
 * The brand's photos made fresh for a popup: its top unchecked candidates
 * checked now, then (when two or more are clean and a vision model is set
 * up) one ranking call. Returns the photos with the new answers and the
 * ranking's order (or null). Never throws.
 */
export async function freshPhotos<P extends PhotoCandidate>(
  tenantId: string,
  photos: readonly P[],
  template: CompiledTemplate,
  ctx: { brandName: string; colors: string[]; used?: ReadonlySet<string> },
  options: {
    rank?: boolean
    /** The whole step's time (checks, then ranking with what is left). */
    budgetMs?: number
    now?: () => number
  } = {}
): Promise<{ photos: P[]; preferred: string[] | null }> {
  const now = options.now ?? Date.now
  const deadline = now() + (options.budgetMs ?? nowLimits.chooseMs)
  const slot = imageSlotOf(template)
  // POP-IMG-102: real photo or icon, measured (no AI) beside the checks.
  const measuring = measureShapesNow(
    tenantId,
    photosToMeasure(photos, slot, 'server'),
    { budgetMs: Math.min(nowLimits.fetchMs + 500, deadline - now()) }
  )
  // The checks leave time for the ranking call when it may run.
  const answers = await checkPhotosNow(
    tenantId,
    photosToCheckNow(photos, slot),
    {
      budgetMs:
        deadline - now() - (options.rank === false ? 0 : nowLimits.minRankMs)
    }
  )
  const shapes = await measuring
  const merged = photos.map((p) => {
    const withCheck = answers.has(p.url)
      ? { ...p, check: answers.get(p.url)! }
      : p
    return shapes.has(p.url)
      ? { ...withCheck, shape: shapes.get(p.url)! }
      : withCheck
  })
  if (options.rank === false) return { photos: merged, preferred: null }
  const clean = rankPopupPhotos(merged, slot, { used: ctx.used })
    .filter((p) => !!p.check && cleanPhoto(p.check))
    .map((p) => p.url)
  const product =
    merged.find((p) => p.source === 'catalog' && p.alt)?.alt ?? null
  const left = deadline - now()
  if (left < nowLimits.minRankMs) return { photos: merged, preferred: null }
  const preferred = await rankPhotosWithAi(
    tenantId,
    clean,
    {
      slot: slot.phoneStrip
        ? 'a tall picture beside the sign-up form on a computer (about 320 × 460), shown as a short wide strip on phones'
        : 'a square picture inside the popup design',
      brandName: ctx.brandName,
      colors: ctx.colors,
      product
    },
    { budgetMs: left }
  )
  return { photos: merged, preferred }
}

/**
 * POP-IMG-102: photos get only the practice check (the fake AI provider,
 * local and test runs): no real model looks at them.
 */
export function practiceVision(env: NodeJS.ProcessEnv = process.env): boolean {
  const setup = aiSetup('label', env)
  return setup.ready && setup.provider === 'fake'
}

/** POP-IMG-102: a vision model is set up to check photos for words. */
export function visionReady(env: NodeJS.ProcessEnv = process.env): boolean {
  const setup = aiSetup('label', env)
  return (
    setup.ready && setup.provider !== 'fake' && aiTakesPictures('label', env)
  )
}
