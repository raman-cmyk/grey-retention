import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { InboundCaptureTransport } from '@/lib/providers/inbound-capture'
import { logger } from '@/lib/logger'
import { keepInboxImages, type AssetsRun } from './assets'
import { inboxConfig, type InboxConfig } from './config'
import { liveImageFetcher, sampleImageFetcher } from './image-fetch'
import { labelInboxEmails, type LabelRun } from './label'
import { makeInboxVariants, type VariantRun } from './variants'
import {
  confirmSubscriptions,
  liveLinkClicker,
  sampleLinkClicker,
  type ConfirmRun
} from './confirm'
import { inboxTagging } from '@/features/intelligence/live'
import { pollInbox, type InboxRun } from './worker'

/** The longest the sweep waits for the inbox before the workspace jobs. */
export const inboxStepMs = 18_000
/**
 * Sync now (Admin → Inbox) reads again while more emails are waiting, for
 * up to this long, and waits at most `syncNowStepMs` for the whole step:
 * well inside the page's 60-second limit.
 */
export const syncNowPollMs = 20_000
export const syncNowStepMs = 40_000

/**
 * Polls the inbox again while it says more is waiting and `until` has not
 * passed, adding up what the polls did. An answer other than done (busy,
 * paused, failed or thrown) ends it: that answer when nothing was read
 * yet, or else the sum so far with more still waiting.
 */
export async function pollWhileMore(
  db: SupabaseClient<Database>,
  transport: InboundCaptureTransport,
  until: number,
  poll: typeof pollInbox = pollInbox,
  now: () => number = Date.now
): Promise<InboxRun> {
  let total: Extract<InboxRun, { state: 'done' }> | null = null
  do {
    let run: InboxRun
    try {
      run = await poll(db, transport)
    } catch (error) {
      if (!total) throw error
      return { ...total, more: true }
    }
    if (run.state !== 'done') return total ? { ...total, more: true } : run
    total = total
      ? {
          state: 'done',
          recorded: total.recorded + run.recorded,
          duplicates: total.duplicates + run.duplicates,
          unassigned: total.unassigned + run.unassigned,
          skipped: total.skipped + run.skipped,
          more: run.more
        }
      : run
  } while (total.more && now() < until)
  return total
}
/** No new email's images are started after this long into the step. */
export const assetsUntilMs = 15_000

export type InboxStep =
  | {
      transport: 'fake' | 'gmail_imap'
      ready: true
      /** Real newsletters (Gmail) or sample ones (the fake inbox). */
      synthetic: boolean
      run: InboxRun
      /** Images kept for emails recorded now or earlier (INB-002). */
      assets: AssetsRun | { state: 'failed'; code: string } | null
      /** Emails tagged, with their sections and facts (INB-003, CI-001). */
      labels: LabelRun | { state: 'failed'; code: string } | null
      /**
       * Tagged sections placed in the block library (CI-002), with the
       * sample rules only; live, the tagging run does it (null here).
       */
      variants: VariantRun | { state: 'failed'; code: string } | null
      /** Subscription confirmations clicked or refused (INB-004). */
      confirms: ConfirmRun | { state: 'failed'; code: string } | null
    }
  | { transport: 'gmail_imap'; ready: false; reason: string }

type Steps = {
  poll?: typeof pollInbox
  assets?: (
    db: SupabaseClient<Database>,
    deadline: number
  ) => Promise<AssetsRun>
  label?: (db: SupabaseClient<Database>, deadline: number) => Promise<LabelRun>
  /** Null when the step leaves the library to the tagging run (live). */
  variants?: (
    db: SupabaseClient<Database>,
    deadline: number
  ) => Promise<VariantRun | null>
  confirm?: (
    db: SupabaseClient<Database>,
    deadline: number
  ) => Promise<ConfirmRun>
}

/**
 * The inbox part of the scheduled sweep: one poll of the configured
 * mailbox, then the images of new emails. It never throws and never takes
 * longer than `inboxStepMs`: work still running then finishes on its own,
 * and its lease keeps a second one from starting. A failure here never
 * stops the workspace jobs.
 */
export async function runInboxStep(
  db: SupabaseClient<Database>,
  config: InboxConfig = inboxConfig(),
  options: { timeoutMs?: number; assetsUntilMs?: number } & Steps = {}
): Promise<InboxStep> {
  if (!config.ready) {
    logger.warn('Inbox not configured', { transport: config.kind })
    return { transport: config.kind, ready: false, reason: config.reason }
  }
  const transport = config.transport
  const started = Date.now()
  const poll = options.poll ?? pollInbox
  const assets =
    options.assets ??
    ((d: SupabaseClient<Database>, deadline: number) =>
      keepInboxImages(
        d,
        { real: liveImageFetcher, sample: sampleImageFetcher },
        deadline
      ))
  const result: Extract<InboxStep, { ready: true }> = {
    transport: transport.kind,
    ready: true,
    synthetic: transport.synthetic,
    run: { state: 'failed', code: 'inbox_step_timeout' },
    assets: null,
    labels: null,
    variants: null,
    confirms: null
  }
  const confirm =
    options.confirm ??
    ((d: SupabaseClient<Database>, deadline: number) =>
      confirmSubscriptions(
        d,
        { real: liveLinkClicker, sample: sampleLinkClicker },
        deadline
      ))
  // How the agents are asked, set up once for both steps.
  let tagging: ReturnType<typeof inboxTagging> | undefined
  const agents = (d: SupabaseClient<Database>) => (tagging ??= inboxTagging(d))
  const label =
    options.label ??
    ((d: SupabaseClient<Database>, deadline: number) => {
      const { ask, pictures, batchMs } = agents(d)
      return labelInboxEmails(d, ask, deadline, { pictures, batchMs })
    })
  // With a live model the library is filled by the tagging run (CI-003),
  // whose calls are capped to fit its route; the sweep's share is too
  // short for a batch. The sample rules cost nothing, so they run here.
  const variants =
    options.variants ??
    ((d: SupabaseClient<Database>, deadline: number) => {
      const { ask, batchMs } = agents(d)
      return batchMs
        ? Promise.resolve(null)
        : makeInboxVariants(d, ask, deadline)
    })
  const work = async () => {
    try {
      result.run = await poll(db, transport)
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'inbox_step_error'
      result.run = { state: 'failed', code }
    }
    try {
      result.assets = await assets(
        db,
        started + (options.assetsUntilMs ?? assetsUntilMs)
      )
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'assets_step_error'
      result.assets = { state: 'failed', code }
    }
    // Tagging, then the library, share the images' deadline. Live,
    // tagging works a batch at a time and puts an email back when time
    // runs short (it continues in the tagging run or the next sweep).
    const shared = started + (options.assetsUntilMs ?? assetsUntilMs)
    try {
      result.labels = await label(db, shared)
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'labels_step_error'
      result.labels = { state: 'failed', code }
    }
    try {
      result.variants = await variants(db, shared)
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'variants_step_error'
      result.variants = { state: 'failed', code }
    }
    try {
      result.confirms = await confirm(db, shared)
      // Brands that have sent nothing a week after being added (one open
      // task per brand; cheap, so on every sweep).
      const pending = await db.rpc('check_pending_subscriptions')
      if (pending.error) throw pending.error
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'confirm_step_error'
      result.confirms = { state: 'failed', code }
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    work(),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, options.timeoutMs ?? inboxStepMs)
    })
  ])
  clearTimeout(timer)
  // A snapshot: work that is still running cannot change the answer.
  const step = { ...result }
  if (step.run.state === 'failed')
    logger.warn('Inbox poll failed', {
      transport: transport.kind,
      code: step.run.code
    })
  if (step.assets && 'state' in step.assets)
    logger.warn('Inbox images failed', { code: step.assets.code })
  return step
}
