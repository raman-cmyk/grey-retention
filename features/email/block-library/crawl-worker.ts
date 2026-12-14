import 'server-only'
import { z } from 'zod'
import { logger } from '@/lib/logger'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Browser } from '@playwright/test'
import type { Database } from '@/lib/supabase/database.types'
import { keepInboxImages } from '@/features/competitors/inbox/assets'
import {
  liveImageFetcher,
  sampleImageFetcher
} from '@/features/competitors/inbox/image-fetch'
import {
  blueprintJobs,
  finishBlueprint
} from '@/features/competitors/inbox/blueprints'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import {
  measureForStorage,
  ENGINE_VERSION
} from '@/features/email/design-engine/stored'
import { checkBlock } from '@/features/email/design-engine/blocks'
import { blockJobs, finishBlocks } from './jobs'
import { libraryCommand } from './crawl-data'

const claimSchema = z.object({ id: z.uuid(), token: z.uuid() })
const stepSchema = z.object({
  message: z.uuid(),
  stage: z.enum(['inbox.assets', 'inbox.blueprint', 'design.blocks'])
})

export async function libraryBrowser(): Promise<Browser> {
  const [{ default: binary }, { chromium }] = await Promise.all([
    import('@sparticuz/chromium'),
    import('playwright-core')
  ])
  return chromium.launch({
    executablePath: await binary.executablePath(),
    args: binary.args.filter((arg) => arg !== '--disable-web-security'),
    headless: true,
    timeout: 15000,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: '/tmp',
      LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH ?? '',
      FONTCONFIG_PATH: process.env.FONTCONFIG_PATH ?? '/tmp/fonts'
    }
  }) as unknown as Promise<Browser>
}

/** Runs only saved admin requests; no model, mailbox sync, send or draft push.
 * Every stage uses the existing durable jobs, renderer and likeness gate. */
export async function runLibraryCrawl(
  db: SupabaseClient<Database>,
  options: {
    browser?: () => Promise<Browser>
    deadline?: number
  } = {}
) {
  const until = options.deadline ?? Date.now() + 185000
  const claim = claimSchema
    .nullable()
    .parse(await libraryCommand(db, 'claim_library_crawl'))
  if (!claim) return { ran: false, processed: 0 }
  let browser: Browser | null = null
  let failure: string | null = null
  let phase = 'sources'
  let processed = 0
  const timer = setTimeout(
    () => {
      void browser?.close().catch(() => {})
    },
    Math.max(1, until - Date.now())
  )
  try {
    // An aggregate RPC avoids PostgREST's default 1,000-row result cap.
    const sources = z
      .array(
        z.object({
          inbox_message_id: z.uuid(),
          external_id: z.string(),
          synthetic: z.boolean()
        })
      )
      .parse(
        await libraryCommand(db, 'library_crawl_allowed_sources', {
          run: claim.id,
          worker: claim.token
        })
      )
    const allowed = await observerAllowed(sources)
    let first = true
    while (Date.now() + 65000 < until) {
      const step = stepSchema.nullable().parse(
        await libraryCommand(db, 'library_crawl_step', {
          run: claim.id,
          worker: claim.token,
          ...(first
            ? { allowed: [...new Set(allowed.map((s) => s.inbox_message_id))] }
            : {})
        })
      )
      first = false
      if (!step) break
      phase = step.stage
      processed++
      if (step.stage === 'inbox.assets') {
        await keepInboxImages(
          db,
          { real: liveImageFetcher, sample: sampleImageFetcher },
          Math.min(until - 45000, Date.now() + 22000),
          step.message
        )
        continue
      }
      if (step.stage === 'inbox.blueprint') {
        const work = await blueprintJobs(db, ENGINE_VERSION, step.message)
        if (work.jobs.length)
          browser ??= await (options.browser ?? libraryBrowser)()
        for (const job of work.jobs) {
          try {
            const response = await fetch(job.html, {
              redirect: 'error',
              signal: AbortSignal.timeout(15000)
            })
            if (
              !response.ok ||
              Number(response.headers.get('content-length') ?? 0) > 2000000
            )
              throw Error('html')
            let html = await response.text()
            if (Buffer.byteLength(html) > 2000000) throw Error('html')
            for (const img of [...job.images].sort(
              (a, b) => b.ref.length - a.ref.length
            ))
              html = html.split(img.ref).join(img.url)
            const got = await measureForStorage(browser!, html, [
              ...new Set(job.images.map((i) => new URL(i.url).origin))
            ])
            const saved = await finishBlueprint(
              db,
              got.ok
                ? {
                    job: job.job,
                    lease: job.lease,
                    engine: ENGINE_VERSION,
                    blueprint: got.blueprint
                  }
                : got.retry
                  ? { job: job.job, lease: job.lease, retry: got.failure }
                  : {
                      job: job.job,
                      lease: job.lease,
                      engine: ENGINE_VERSION,
                      failure: got.failure
                    }
            )
            if (!saved.ok) throw Error('record')
          } catch {
            await finishBlueprint(db, {
              job: job.job,
              lease: job.lease,
              retry: 'html_unreadable'
            })
          }
        }
      } else {
        const work = await blockJobs(db, ENGINE_VERSION, step.message)
        for (const job of work.jobs) {
          const checks: {
            ordinal: number
            pass: boolean
            failure?: 'not_alike' | 'not_drawn'
          }[] = []
          let deferred = false
          try {
            for (const c of job.checks) {
              if (Date.now() + 35000 >= until) {
                deferred = true
                break
              }
              browser ??= await (options.browser ?? libraryBrowser)()
              const got = await checkBlock(browser, c.blueprint)
              if (Date.now() >= until) {
                deferred = true
                break
              }
              checks.push({
                ordinal: c.ordinal,
                pass: got.pass,
                ...(!got.pass ? { failure: got.failure } : {})
              })
            }
            await finishBlocks(
              db,
              deferred
                ? { job: job.job, lease: job.lease, release: 'run_budget' }
                : {
                    job: job.job,
                    lease: job.lease,
                    engine: ENGINE_VERSION,
                    checks
                  }
            )
          } catch {
            await finishBlocks(db, {
              job: job.job,
              lease: job.lease,
              retry: 'engine_error'
            })
          }
        }
      }
    }
    // Reconcile completion even when the time budget ends after the last item.
    await libraryCommand(db, 'library_crawl_step', {
      run: claim.id,
      worker: claim.token
    })
  } catch (error) {
    failure = 'crawl_interrupted'
    const code = (error as { code?: string }).code
    logger.warn('Library crawl interrupted', {
      phase,
      code:
        typeof code === 'string' && /^[a-z0-9_]{1,60}$/i.test(code)
          ? code
          : 'worker_error'
    })
  } finally {
    clearTimeout(timer)
    await browser?.close().catch(() => {})
    await libraryCommand(db, 'release_library_crawl', {
      run: claim.id,
      worker: claim.token,
      failure
    })
  }
  return { ran: true, error: failure, processed }
}
