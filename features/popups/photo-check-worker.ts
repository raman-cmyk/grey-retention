import 'server-only'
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
import { aiSetup, aiTakesPictures } from '@/features/ai/setup'
import { liveImageFetcher } from '@/features/inbox/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import type { AiImage } from '@/lib/providers/contracts'
import { logger } from '@/lib/logger'
import { untyped } from './data'
import {
  photoCheckAgent,
  samplePhotoCheck,
  type PhotoCheck
} from './photo-check'

/**
 * POP-FIX-105: drains the one-time photo checks (`brand_photo_checks`), a few
 * per scheduled sweep. Each claimed photo is leased; its check is stored once
 * (`finish_photo_check`) or its try is given back (`fail_photo_check`), so a
 * crash or a second sweep never checks a finished photo again.
 *
 * With no vision model set up (the fake, the default in tests and Claude
 * sessions) the honest sample rule answers without reading the picture.
 * With Gemini set up, the cheapest tier (`label`, Flash-Lite) looks at it
 * through the versioned agent runtime and the metered budget ledger.
 */

type Db = SupabaseClient<Database>

export const photoCheckStep = {
  /** Photos claimed per sweep. */
  batch: 6,
  /** No new photo is started after this long. */
  budgetMs: 6_000,
  /** The picture sent to the model. */
  maxBytes: 4_000_000,
  fetchTimeoutMs: 4_000
}

export type PhotoCheckRun = {
  checked: number
  failed: number
  mode: 'sample' | 'model'
}

/** How one photo is checked: the sample rule or the vision agent. */
export type PhotoChecker = (photo: {
  tenantId: string
  url: string
}) => Promise<
  | { ok: true; check: PhotoCheck; by: 'model' | 'sample'; model?: string }
  | { ok: false; code: string }
>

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

/** Reads the picture (public https only, size and time capped) for the model. */
export async function pictureFor(
  fetcher: ImageFetcher,
  url: string
): Promise<AiImage | { failure: string }> {
  const got = await fetcher.fetch(url, {
    maxBytes: photoCheckStep.maxBytes,
    timeoutMs: photoCheckStep.fetchTimeoutMs
  })
  if (!got.ok) return { failure: `fetch_${got.failure}` }
  const type = sniffImage(got.bytes)
  if (
    !type ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(type.contentType)
  )
    return { failure: 'unsupported_image' }
  return {
    mediaType: type.contentType as AiImage['mediaType'],
    base64: Buffer.from(got.bytes).toString('base64')
  }
}

export function modelChecker(ctx: {
  ai: AiCall
  memory: MemoryStore
  log: RunLog
  fetcher: ImageFetcher
}): PhotoChecker {
  return async ({ tenantId, url }) => {
    const image = await pictureFor(ctx.fetcher, url)
    if ('failure' in image) return { ok: false, code: image.failure }
    let model: string | undefined
    const ai: AiCall = async (request) => {
      const result = await ctx.ai(request)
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
    if (!result.ok) return { ok: false, code: 'model_failed' }
    if (result.provider === 'fake')
      return { ok: false, code: 'model_unavailable' }
    return { ok: true, check: result.output, by: 'model', model }
  }
}

/** The live checker when Gemini can see pictures; otherwise the sample rule. */
export function photoChecker(
  db: Db,
  env: NodeJS.ProcessEnv = process.env
): { check: PhotoChecker; mode: 'sample' | 'model' } {
  if (
    aiSetup('label', env).provider === 'fake' ||
    !aiTakesPictures('label', env)
  )
    return { check: sampleChecker(db), mode: 'sample' }
  const ledger = new SupabaseBudgetLedger(db)
  return {
    check: modelChecker({
      ai: (call) => runAi(call, { ledger, env }),
      memory: new SupabaseMemoryStore(db),
      log: new SupabaseRunLog(db),
      fetcher: liveImageFetcher
    }),
    mode: 'model'
  }
}

/** One bounded pass over due photos. Never throws: problems are logged. */
export async function runPhotoChecks(
  db: Db,
  options: {
    checker?: { check: PhotoChecker; mode: 'sample' | 'model' }
    now?: () => number
    budgetMs?: number
    batch?: number
  } = {}
): Promise<PhotoCheckRun | { state: 'failed'; code: string }> {
  const now = options.now ?? Date.now
  const started = now()
  const { check, mode } = options.checker ?? photoChecker(db)
  const claimed = await untyped(db).rpc('claim_photo_checks', {
    max_rows: options.batch ?? photoCheckStep.batch
  })
  if (claimed.error) {
    logger.warn('popups.photo_checks_unavailable', {
      code: claimed.error.code ?? 'claim_failed'
    })
    return { state: 'failed', code: 'claim_failed' }
  }
  const rows = (claimed.data ?? []) as Claimed[]
  let checked = 0,
    failed = 0
  for (const row of rows) {
    const give = async (code: string) => {
      failed++
      await untyped(db).rpc('fail_photo_check', {
        t: row.tenant_id,
        address: row.url,
        lease: row.lease_token,
        code
      })
    }
    // Out of time: the lease simply expires (2 minutes) and a later sweep
    // takes the photo again.
    if (now() - started >= (options.budgetMs ?? photoCheckStep.budgetMs)) break
    try {
      const answer = await check({ tenantId: row.tenant_id, url: row.url })
      if (!answer.ok) {
        await give(answer.code)
        continue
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
      if (stored.error) await give('store_failed')
      else checked++
    } catch {
      await give('check_failed')
    }
  }
  return { checked, failed, mode }
}
