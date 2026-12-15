import 'server-only'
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
  rankPopupPhotos,
  type PhotoCandidate
} from './photo-pick'
import { cleanPhoto } from './photo-check'
import type { CompiledTemplate } from './compile'
import { untyped } from './data'

/**
 * POP-IMG-101: checks on the spot. When the owner chooses a popup style or
 * opens its Ready screen, the popup's top candidate photos (at most 8) are
 * checked right then, side by side, inside about ten seconds: each fetch
 * once (2.5 s), each model call at most 7 s. They use the same leases,
 * tries and stored answers as the scheduled sweep (`claim_named_photo_checks`
 * then `finish_photo_check`); a model out of budget, rate limited or down
 * gives the photo back without using its try. Without a vision model in
 * production nothing is checked (the popup uses its safe fallback). The
 * caller has already checked that the person may change this workspace's
 * popups; the server's own client does the work.
 */

export const nowLimits = {
  photos: 8,
  callMs: 7_000,
  fetchMs: 2_500,
  /** Ranking: at most this many thumbnails, this small. */
  rankPhotos: 5,
  thumbWidth: 256,
  rankMs: 6_000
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

/**
 * Checks these photos of the workspace now (those due only). Returns the
 * answers it stored. Never throws.
 */
export async function checkPhotosNow(
  tenantId: string,
  urls: readonly string[],
  options: {
    env?: NodeJS.ProcessEnv
    /** For tests: the server client and the checker. */
    db?: Parameters<typeof checkClaimedPhoto>[0]
    checker?: Checker
  } = {}
): Promise<Map<string, PhotoCheck>> {
  const found = new Map<string, PhotoCheck>()
  const wanted = [...new Set(urls)].slice(0, nowLimits.photos)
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
    const outcomes = await Promise.all(
      rows.map((row) => checkClaimedPhoto(db, chosen.check, row))
    )
    rows.forEach((row, i) => {
      const o = outcomes[i]!
      if (o.state === 'checked') found.set(row.url, o.check)
    })
    return found
  } catch (error) {
    logger.warn('popups.photo_now_failed', {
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
  options: { env?: NodeJS.ProcessEnv; fetcher?: ImageFetcher } = {}
): Promise<string[] | null> {
  const env = options.env ?? process.env
  const top = urls.slice(0, nowLimits.rankPhotos)
  if (top.length < 2) return null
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
          timeoutMs: nowLimits.fetchMs,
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
            env: cappedAiEnv(call.purpose, env, nowLimits.rankMs)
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
  options: { rank?: boolean } = {}
): Promise<{ photos: P[]; preferred: string[] | null }> {
  const slot = imageSlotOf(template)
  const answers = await checkPhotosNow(tenantId, photosToCheckNow(photos, slot))
  const merged = photos.map((p) =>
    answers.has(p.url) ? { ...p, check: answers.get(p.url)! } : p
  )
  if (options.rank === false) return { photos: merged, preferred: null }
  const clean = rankPopupPhotos(merged, slot, { used: ctx.used })
    .filter((p) => !!p.check && cleanPhoto(p.check))
    .map((p) => p.url)
  const product =
    merged.find((p) => p.source === 'catalog' && p.alt)?.alt ?? null
  const preferred = await rankPhotosWithAi(tenantId, clean, {
    slot: slot.phoneStrip
      ? 'a tall picture beside the sign-up form on a computer (about 320 × 460), shown as a short wide strip on phones'
      : 'a square picture inside the popup design',
    brandName: ctx.brandName,
    colors: ctx.colors,
    product
  })
  return { photos: merged, preferred }
}
