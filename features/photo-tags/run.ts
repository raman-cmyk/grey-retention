import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { runAgent, type AiCall } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import {
  readDesignChoices,
  type DesignChoice
} from '@/features/ai/design-models'
import { stepProviderEnv } from '@/features/ai/step-env'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import { sniffImage } from '@/features/competitors/inbox/images'
import { listCatalog } from '@/features/brand/onboarding/catalog/read'
import { readPhotoLibrary } from '@/features/brand/onboarding/photo-library'
import {
  emailPhotoUrl,
  photoKey
} from '@/features/brand/onboarding/site/photos'
import type { AiImage } from '@/lib/providers/contracts'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { photoTaggerAgent } from './agent'
import { imageSize } from './dimensions'
import { readGallery } from './gallery'
import {
  claimPhotoTags,
  queuePhotoTags,
  readPhotoTags,
  recordPhotoTags,
  releasePhotoTags,
  type ClaimedPhoto,
  type PhotoResult,
  type QueuedPhoto
} from './store'
import type { TaggerAnswer } from './tags'

/**
 * PHOTO-TAG-001: the photo tagging run. A scheduled GitHub Actions job
 * calls it every 15 minutes, so a brand's photos are tagged during
 * onboarding, right after its Klaviyo catalog and website are read, and
 * again whenever new photos appear. Two parts, in one 60-second request:
 *
 * 1. Find: for workspaces with a real Klaviyo catalog, every photo of the
 *    photo library plus every photo of each product's own gallery (read
 *    once, when the product is first seen) is queued.
 * 2. Tag: a few photos of one workspace at a time are claimed, downloaded
 *    (size-capped, Shopify photos asked for at 1,000 px) and labelled by
 *    the Photo tagger on that workspace's own AI allowance. A workspace
 *    whose allowance is used up is put back and skipped until later.
 *
 * With no live model set up (the fake, the default), photos are found but
 * none is tagged or charged.
 */

type Db = SupabaseClient<Database>

export const tagRunLimits = {
  /** No new step starts after this much time (the route allows 60 s). */
  budgetMs: 45_000,
  /** The find part's share. */
  findMs: 14_000,
  /** Workspaces looked at per find pass, most recently synced first. */
  workspaces: 20,
  /** Product galleries read per find pass, over all workspaces. */
  galleries: 24,
  /** Photos per model call. */
  batch: 6,
  /** Largest photo sent (base64 stays under the AI port's 4 MB). */
  maxBytes: 2_900_000,
  callTimeoutMs: 20_000
}

const photoFetcher = createImageFetcher({
  accept: 'image/jpeg,image/png,image/webp',
  protocols: ['https:'],
  ports: ['443']
})

/** Shopify's CDN gives any width asked for: 1,000 px is plenty to tag. */
export function taggingAddress(url: string) {
  try {
    const u = new URL(url)
    if (u.hostname === 'cdn.shopify.com' || u.pathname.includes('/cdn/shop/')) {
      u.searchParams.set('width', '1000')
      return u.toString()
    }
  } catch {
    // An address that does not parse is fetched as it is and fails there.
  }
  return url
}

export type TagRun =
  | {
      state: 'done'
      live: boolean
      queued: number
      tagged: number
      failed: number
      deferred: number
    }
  | { state: 'failed'; code: string }

/** Every photo of one workspace to queue (gallery reads bounded by `gallery`). */
export async function photosToQueue(
  db: Db,
  tenantId: string,
  gallery: { left: number; until: number; read?: typeof readGallery }
): Promise<QueuedPhoto[]> {
  const [library, catalog, known] = await Promise.all([
    readPhotoLibrary(db, tenantId),
    listCatalog(db, tenantId, { synthetic: false }),
    readPhotoTags(db, tenantId)
  ])
  const have = new Set(known.map((r) => r.url_key))
  const out: QueuedPhoto[] = []
  const keys = new Set<string>()
  const add = (photo: Omit<QueuedPhoto, 'key'>) => {
    if (!emailPhotoUrl(photo.url)) return
    const key = photoKey(photo.url)
    if (keys.has(key) || have.has(key)) return
    keys.add(key)
    out.push({ ...photo, key })
  }
  // A product's gallery is read once: the first time its catalog photo is
  // seen. The catalog photo is queued in the same pass, after the gallery
  // was read, so a product whose gallery waits for a later pass (the pass's
  // gallery budget is shared) is left for that pass whole.
  for (const product of catalog) {
    if (product.hiddenReason || !product.image || !emailPhotoUrl(product.image))
      continue
    if (have.has(photoKey(product.image))) continue
    if (gallery.left <= 0 || Date.now() >= gallery.until) continue
    gallery.left--
    const photos = await (gallery.read ?? readGallery)(product.url).catch(
      () => []
    )
    // The catalog's own address first: the same photo in the gallery is
    // then the same row.
    add({ url: product.image, product: product.id, source: 'catalog' })
    photos.forEach((url, position) =>
      add({ url, product: product.id, source: 'gallery', position })
    )
  }
  // The website's photos. Catalog photos are queued above, with their
  // gallery.
  for (const photo of library)
    if (!photo.productId)
      add({
        url: photo.url,
        product: null,
        source: photo.source === 'catalog' ? 'catalog' : 'site'
      })
  return out
}

async function findPhotos(db: Db, until: number) {
  const live = await db
    .from('catalog_status')
    .select('tenant_id')
    .eq('live', true)
    .order('updated_at', { ascending: false })
    .limit(tagRunLimits.workspaces)
  if (live.error) throw live.error
  const gallery = { left: tagRunLimits.galleries, until }
  let queued = 0
  for (const { tenant_id: tenant } of live.data ?? []) {
    if (Date.now() > until) break
    try {
      const photos = await photosToQueue(db, tenant, gallery)
      if (photos.length) queued += await queuePhotoTags(db, tenant, photos)
    } catch (error) {
      logger.warn('Photos not queued for a workspace', {
        code: (error as { code?: string }).code ?? 'photo_queue_error'
      })
    }
  }
  return queued
}

type Picture =
  | { ok: true; image: AiImage; width: number | null; height: number | null }
  | { ok: false; failure: 'fetch_failed' | 'not_a_photo' | 'too_large' }

export async function downloadPhoto(
  url: string,
  fetcher: ImageFetcher = photoFetcher
): Promise<Picture> {
  const got = await fetcher.fetch(taggingAddress(url), {
    maxBytes: tagRunLimits.maxBytes,
    timeoutMs: 6_000
  })
  if (!got.ok)
    return {
      ok: false,
      failure: got.failure === 'too_large' ? 'too_large' : 'fetch_failed'
    }
  const type = sniffImage(got.bytes)
  if (
    !type ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(type.contentType)
  )
    return { ok: false, failure: 'not_a_photo' }
  const size = imageSize(got.bytes)
  return {
    ok: true,
    image: {
      mediaType: type.contentType as AiImage['mediaType'],
      base64: Buffer.from(got.bytes).toString('base64')
    },
    width: size?.width ?? null,
    height: size?.height ?? null
  }
}

/** The answers of one call as rows to record. Pure, for tests. */
export function tagResults(
  claimed: readonly { id: string; picture: Picture }[],
  sent: readonly { id: string; index: number }[],
  answer: TaggerAnswer | null,
  model: string
): PhotoResult[] {
  const results: PhotoResult[] = []
  for (const c of claimed)
    if (!c.picture.ok) results.push({ id: c.id, failure: c.picture.failure })
  for (const s of sent) {
    const tag = answer?.photos.find((p) => p.index === s.index)
    const picture = claimed.find((c) => c.id === s.id)!.picture
    if (!tag || !picture.ok) {
      results.push({ id: s.id, failure: 'model_failed' })
      continue
    }
    results.push({
      id: s.id,
      kind: tag.kind,
      text: tag.text,
      people: tag.people,
      plain: tag.plain_background,
      crop_safe: tag.crop_safe,
      width: picture.width,
      height: picture.height,
      about: tag.about,
      model
    })
  }
  return results
}

type TagDeps = {
  ai: AiCall
  memory: SupabaseMemoryStore
  log: SupabaseRunLog
  model: string
  fetcher?: ImageFetcher
}

/** Tags one claim. Returns what happened to it. */
async function tagClaim(
  db: Db,
  batch: readonly ClaimedPhoto[],
  deps: TagDeps
): Promise<'tagged' | 'deferred' | 'failed'> {
  const claim = batch[0]!.claim
  const tenant = batch[0]!.tenant_id
  const claimed = await Promise.all(
    batch.map(async (photo) => ({
      id: photo.id,
      photo,
      picture: await downloadPhoto(photo.url, deps.fetcher)
    }))
  )
  const ready = claimed.filter((c) => c.picture.ok)
  const sent = ready.map((c, index) => ({ id: c.id, index }))
  let answer: TaggerAnswer | null = null
  if (ready.length) {
    const result = await runAgent(
      photoTaggerAgent,
      {
        photos: ready.map((c, index) => ({
          index,
          source: c.photo.source,
          product: c.photo.product_id
        })),
        images: ready.map((c) => (c.picture as { image: AiImage }).image)
      },
      {
        tenantId: tenant,
        industry: null,
        callerKey: `photos:${claim}`,
        memory: deps.memory,
        log: deps.log,
        ai: deps.ai,
        purpose: 'label'
      }
    )
    if (!result.ok) {
      // The allowance is used up, or the model is busy before any billable
      // work: put the photos back without using a try, and leave this
      // workspace for a later run.
      if (
        ['cap_reached', 'rate_limited', 'unavailable'].includes(result.code) &&
        result.billing === 'none'
      ) {
        await releasePhotoTags(db, claim)
        return 'deferred'
      }
      if (result.code === 'cap_reached') {
        await releasePhotoTags(db, claim)
        return 'deferred'
      }
      // An unknown or failed answer is never asked again (it may have been
      // charged): the photos are recorded as failed.
      await recordPhotoTags(
        db,
        claim,
        tagResults(claimed, sent, null, deps.model)
      )
      return 'failed'
    }
    answer = result.output
  }
  await recordPhotoTags(
    db,
    claim,
    tagResults(claimed, sent, answer, deps.model)
  )
  return 'tagged'
}

/**
 * The run. It never throws: a failure is answered as `failed`, and queued
 * photos stay queued.
 */
export async function runPhotoTagging(
  db: Db,
  options: {
    env?: NodeJS.ProcessEnv
    budgetMs?: number
    fetcher?: ImageFetcher
  } = {}
): Promise<TagRun> {
  const started = Date.now()
  const deadline = started + (options.budgetMs ?? tagRunLimits.budgetMs)
  try {
    const queued = await findPhotos(
      db,
      Math.min(deadline, started + tagRunLimits.findMs)
    ).catch((error) => {
      logger.warn('Photo find pass failed', {
        code: (error as { code?: string }).code ?? 'photo_find_error'
      })
      return 0
    })
    const base = options.env ?? process.env
    const choice: DesignChoice = (await readDesignChoices(db, base))
      .photo_tagger
    const env = cappedAiEnv(
      'label',
      stepProviderEnv('label', choice, base),
      tagRunLimits.callTimeoutMs
    )
    const setup = aiSetup('label', env)
    if (!setup.ready || setup.provider !== 'gemini')
      return {
        state: 'done',
        live: false,
        queued,
        tagged: 0,
        failed: 0,
        deferred: 0
      }
    const ledger = new SupabaseBudgetLedger(db)
    const deps: TagDeps = {
      ai: (call) =>
        runAi(
          {
            ...call,
            request: { ...call.request, reasoningEffort: choice.reasoning }
          },
          { ledger, env }
        ),
      memory: new SupabaseMemoryStore(db),
      log: new SupabaseRunLog(db),
      model: setup.model,
      fetcher: options.fetcher
    }
    let tagged = 0
    let failed = 0
    let deferred = 0
    const skipped = new Set<string>()
    while (Date.now() + tagRunLimits.callTimeoutMs + 8_000 < deadline) {
      // A workspace put back in this run is passed over, never blocking
      // the others.
      const batch = await claimPhotoTags(db, tagRunLimits.batch, null, [
        ...skipped
      ])
      if (!batch.length) break
      const outcome = await tagClaim(db, batch, deps)
      if (outcome === 'tagged') tagged += batch.length
      else if (outcome === 'failed') failed += batch.length
      else {
        deferred += batch.length
        skipped.add(batch[0]!.tenant_id)
      }
    }
    logger.info('Photo tagging run finished', {
      queued,
      tagged,
      failed,
      deferred
    })
    return { state: 'done', live: true, queued, tagged, failed, deferred }
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'photo_tag_run_error'
    logger.error('Photo tagging run failed', { code })
    return { state: 'failed', code }
  }
}
