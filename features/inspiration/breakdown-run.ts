import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import { readPages } from '@/lib/db/read-pages'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { homeUrl, siteFetcherFor } from '@/features/onboarding/site/fetch'
import { findLogos } from '@/features/onboarding/site/worker'
import { factsSchema } from '@/features/inbox/brand-summary'
import { emailFacts } from '@/features/inbox/facts'
import { observerAllowed } from '@/features/inbox/observer-access'
import {
  originalPreviews,
  type OriginalPreview
} from '@/features/inbox/original-previews'
import { sectionEmail } from '@/features/inbox/sections'
import { emailOffers, offerImageDescriptions } from './offers'
import {
  breakdownRequest,
  breakdownStats,
  checkedBreakdown,
  factsBreakdown,
  repeatDays,
  storedBreakdown,
  type Breakdown,
  type BreakdownEmail
} from './breakdown'

type Db = SupabaseClient<Database>

/**
 * INS-BRK-001: the scheduled run that keeps each followed competitor's
 * breakdown fresh. The GitHub Actions schedule calls it every hour (the
 * same `CRON_SECRET` and `SCHEDULED_JOBS_ENABLED` switch as the other
 * runs); one run writes at most `brandsPerRun` brands, oldest first, so it
 * fits the route's 60 seconds and the AI spend stays small.
 *
 * A brand is due when it has no breakdown yet, when its breakdown is a week
 * old, or when new emails arrived and the breakdown is two days old. A
 * breakdown written from the numbers only (no live AI, or the AI answer
 * failed) is tried again with the AI a day later. Brands are global: one
 * breakdown serves every workspace that follows the brand. The workflow
 * never runs two at once, and a repeated write only replaces the row, so
 * a run cut short is safe to repeat.
 */

export const brandsPerRun = 3
export const runBudgetMs = 45_000
/** No brand is started with less than this left. */
export const brandMs = 25_000
/** The longest one AI call may take. */
export const callTimeoutMs = 12_000
const dayMs = 86_400_000
export const staleAfterDays = 7
export const newEmailsAfterDays = 2
export const retryAiAfterDays = 1
export const logoEveryDays = 30
/** The most emails read for one brand (90 days). */
const emailLimit = 500
export const originalReadMs = 5_000

export async function reportOriginals(
  rows: Parameters<typeof originalPreviews>[0]
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      originalPreviews(rows).catch(() => new Map<string, OriginalPreview>()),
      new Promise<Map<string, OriginalPreview>>((resolve) => {
        timer = setTimeout(() => resolve(new Map()), originalReadMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

export type BreakdownRun =
  | {
      state: 'done'
      live: boolean
      due: number
      written: number
      ai: number
      skipped: number
    }
  | { state: 'failed'; code: string }

export type Candidate = {
  captureId: string
  domain: string
  /** The brand's own name as the platform keeps it, else its website: never a workspace's label. */
  name: string
  synthetic: boolean
  stored: {
    writtenAt: number
    latestEmailAt: number | null
    source: 'ai' | 'facts'
    logoCheckedAt: number | null
  } | null
  newestEmailAt: number | null
}

/** Whether a brand's breakdown is due now. Pure. */
export function isDue(
  c: Pick<Candidate, 'stored' | 'newestEmailAt'>,
  { now, live }: { now: number; live: boolean }
) {
  // No email left: a stored breakdown is taken away, nothing is written.
  if (c.newestEmailAt === null) return c.stored !== null
  if (!c.stored) return true
  const age = now - c.stored.writtenAt
  if (age >= staleAfterDays * dayMs) return true
  if (live && c.stored.source === 'facts' && age >= retryAiAfterDays * dayMs)
    return true
  return (
    (c.stored.latestEmailAt === null ||
      c.newestEmailAt > c.stored.latestEmailAt) &&
    age >= newEmailsAfterDays * dayMs
  )
}

/** The followed brands, with what is stored and their newest email. */
async function candidates(db: Db): Promise<Candidate[]> {
  const subs = await readPages((from, to) =>
    db
      .from('competitor_subscriptions')
      .select('capture_id')
      .eq('active', true)
      .order('capture_id')
      .range(from, to)
  )
  if (subs.error || !subs.data)
    throw Object.assign(Error(), { code: 'subscriptions_unread' })
  // A workspace's own label for a brand is its data: it never goes into a
  // breakdown every follower reads.
  return brandsById(db, [...new Set(subs.data.map((s) => s.capture_id))])
}

/** The brands with these capture ids, with what is stored for each. */
async function brandsById(db: Db, ids: string[]): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100)
    const [captures, stored] = await Promise.all([
      db
        .from('competitor_captures')
        .select('id,domain,synthetic,brand_name')
        .in('id', batch),
      db
        .from('competitor_breakdowns')
        .select(
          'capture_id,breakdown,written_at,latest_email_at,source,logo_checked_at'
        )
        .in('capture_id', batch)
    ])
    if (captures.error || stored.error)
      throw Object.assign(Error(), { code: 'brands_unread' })
    const byId = new Map(
      (stored.data ?? []).map((s) => [s.capture_id, s] as const)
    )
    for (const c of captures.data ?? []) {
      const s = byId.get(c.id)
      out.push({
        captureId: c.id,
        domain: c.domain,
        name: c.brand_name?.trim() || c.domain,
        synthetic: c.synthetic,
        stored:
          s && storedBreakdown(s.breakdown)
            ? {
                writtenAt: Date.parse(s.written_at),
                latestEmailAt: s.latest_email_at
                  ? Date.parse(s.latest_email_at)
                  : null,
                source: s.source === 'ai' ? 'ai' : 'facts',
                logoCheckedAt: s.logo_checked_at
                  ? Date.parse(s.logo_checked_at)
                  : null
              }
            : null,
        newestEmailAt: null
      })
    }
  }
  return out
}

async function newestEmail(db: Db, captureId: string) {
  const got = await db
    .from('competitor_emails')
    .select('id,received_at,external_id,inbox_message_id,synthetic')
    .eq('capture_id', captureId)
    .is('removed_at', null)
    .order('received_at', { ascending: false })
    .limit(emailLimit)
  if (got.error) throw Object.assign(Error(), { code: 'emails_unread' })
  const at = (await observerAllowed(got.data ?? []))[0]?.received_at
  return at ? Date.parse(at) : null
}

export async function brandEmails(
  db: Db,
  captureId: string,
  now: number,
  { includeOffers = false }: { includeOffers?: boolean } = {}
): Promise<BreakdownEmail[]> {
  const got = await db
    .from('competitor_emails')
    .select(
      'id,subject,received_at,facts,safe_html,text_content,preview_text,external_id,inbox_message_id,synthetic'
    )
    .eq('capture_id', captureId)
    .is('removed_at', null)
    .gte('received_at', new Date(now - repeatDays * dayMs).toISOString())
    .order('received_at', { ascending: false })
    .limit(emailLimit)
  if (got.error) throw Object.assign(Error(), { code: 'emails_unread' })
  // The same curation gate as the visible collection, before private originals.
  const rows = await observerAllowed(got.data ?? [])
  const pending = includeOffers
    ? rows
    : rows.filter((e) => !factsSchema.safeParse(e.facts).success)
  // Bound Storage work on a click. Remaining emails still contribute their
  // dates and subjects; unavailable bodies are explicitly marked in the report.
  const originals = await reportOriginals(pending.slice(0, 40))
  return rows.map((e) => {
    const stored = factsSchema.safeParse(e.facts)
    const original = originals.get(e.inbox_message_id ?? '')
    const html = original?.html ?? e.safe_html
    const parsed =
      !stored.success || includeOffers ? sectionEmail(html ?? '') : null
    const offers = includeOffers
      ? emailOffers({
          subject: e.subject,
          preview: e.preview_text,
          text: [e.text_content, ...(parsed?.sections.map((s) => s.text) ?? [])]
            .filter(Boolean)
            .join('\n'),
          imageDescriptions: offerImageDescriptions(html ?? ''),
          stored: stored.success ? stored.data.offer : undefined
        })
      : undefined
    if (stored.success)
      return {
        id: e.id,
        subject: e.subject,
        receivedAt: e.received_at,
        facts: e.facts,
        offers
      }
    // Derive facts without waiting for paid/background section classification.
    // The original is keyed by inbox_message_id, not competitor_emails.id.
    const sectioned = parsed!
    return {
      id: e.id,
      subject: e.subject,
      receivedAt: e.received_at,
      subjectOnly:
        !original &&
        (e.inbox_message_id
          ? !e.text_content || e.text_content === '(no text)'
          : sectioned.sections.length === 0),
      offers,
      facts: {
        ...emailFacts({
          subject: e.subject,
          preview: sectioned.preheader ?? e.preview_text ?? null,
          sections: sectioned.sections,
          sentAt: e.received_at,
          // Markup provides sections/format; editorial layout labels remain unknown.
          blockSequence: [],
          // The ingestion fallback is a text transcription, not the email design.
          textRatio:
            e.inbox_message_id && !original ? null : sectioned.textRatio
        }),
        sections:
          e.inbox_message_id && !original ? 0 : sectioned.sections.length
      }
    }
  })
}

/** The brand's logo from its own home page, or null. Never fails. */
async function brandLogo(
  domain: string,
  env: NodeJS.ProcessEnv,
  deadline: number
): Promise<{ checked: boolean; url: string | null }> {
  const fetcher = siteFetcherFor(domain, env)
  const home = homeUrl(domain)
  // The sample reader keeps no logo: nothing is looked for.
  if (!fetcher.live || !home || !fetcher.picture)
    return { checked: false, url: null }
  try {
    const page = await fetcher.fetch(home)
    if (!page.ok) return { checked: true, url: null }
    const picked = await findLogos(
      page,
      domain,
      (url) => fetcher.picture!(url),
      { now: Date.now, deadline }
    )
    const url = picked?.onLight ?? picked?.onDark ?? null
    return {
      checked: true,
      url: url && url.startsWith('https://') && url.length <= 2000 ? url : null
    }
  } catch {
    return { checked: true, url: null }
  }
}

type WriteContext = {
  live: boolean
  ai: (call: Parameters<typeof runAi>[0]) => ReturnType<typeof runAi>
  /** The site reader's settings (the AI's come with `ai`). */
  env?: NodeJS.ProcessEnv
  now: () => number
  deadline: number
  readLogo?: boolean
}

/**
 * Writes one brand's breakdown now, from its emails of the last 90 days:
 * the AI's words when it is live and the brand is real, else the numbers'.
 * With no email left, a stored breakdown is taken away. Throws a coded error.
 */
async function writeBrand(
  db: Db,
  brand: Candidate,
  { live, ai, env, now, deadline, readLogo = true }: WriteContext
): Promise<'ai' | 'facts' | 'skipped'> {
  const at = now()
  const stats = breakdownStats(await brandEmails(db, brand.captureId, at), {
    now: at
  })
  if (!stats) {
    if (brand.stored) {
      const cleared = await db.rpc('clear_competitor_breakdown', {
        capture: brand.captureId
      })
      if (cleared.error) throw Object.assign(Error(), { code: 'clear_failed' })
    }
    return 'skipped'
  }
  let breakdown: Breakdown = factsBreakdown(stats)
  let source: 'ai' | 'facts' = 'facts'
  if (live && !brand.synthetic) {
    const answer = await ai({
      tenantId: null,
      callerKey: `breakdown:${brand.captureId}`,
      purpose: 'review',
      request: breakdownRequest(brand.name, stats)
    }).catch(() => null)
    const checked = answer?.ok ? checkedBreakdown(answer.content) : null
    if (checked) {
      breakdown = checked
      source = 'ai'
    } else
      logger.warn('Competitor breakdown AI answer not used', {
        code: answer && !answer.ok ? answer.code : 'invalid_output'
      })
  }
  const logoDue =
    !brand.stored?.logoCheckedAt ||
    now() - brand.stored.logoCheckedAt >= logoEveryDays * dayMs
  const logo =
    logoDue && readLogo
      ? await brandLogo(
          brand.domain,
          env ?? process.env,
          Math.min(deadline, now() + 8_000)
        )
      : { checked: false, url: null }
  const saved = await db.rpc('save_competitor_breakdown', {
    capture: brand.captureId,
    breakdown: breakdown as unknown as Json,
    source,
    emails_read: stats.emails,
    window_days: stats.windowDays,
    latest_email_at: new Date(brand.newestEmailAt ?? at).toISOString(),
    logo_url: logo.url ?? '',
    logo_checked: logo.checked
  })
  if (saved.error) throw Object.assign(Error(), { code: 'save_failed' })
  return source
}

/** One run. Never throws. */
export async function runBreakdowns(
  db: Db,
  options: {
    env?: NodeJS.ProcessEnv
    now?: () => number
    budgetMs?: number
    ai?: (call: Parameters<typeof runAi>[0]) => ReturnType<typeof runAi>
  } = {}
): Promise<BreakdownRun> {
  const now = options.now ?? Date.now
  const started = now()
  const deadline = started + (options.budgetMs ?? runBudgetMs)
  const env = cappedAiEnv('review', options.env ?? process.env, callTimeoutMs)
  const live = aiSetup('review', env).provider !== 'fake'
  let ledger: SupabaseBudgetLedger | null = null
  const ai =
    options.ai ??
    ((call: Parameters<typeof runAi>[0]) =>
      runAi(call, { ledger: (ledger ??= new SupabaseBudgetLedger(db)), env }))
  try {
    const all = await candidates(db)
    // Never-written brands first, then the oldest breakdown.
    all.sort(
      (a, b) =>
        (a.stored?.writtenAt ?? -Infinity) - (b.stored?.writtenAt ?? -Infinity)
    )
    let due = 0,
      written = 0,
      viaAi = 0,
      skipped = 0
    for (const brand of all) {
      if (written >= brandsPerRun || now() + brandMs > deadline) break
      // A breakdown fresher than the shortest wait is never due.
      if (
        brand.stored &&
        now() - brand.stored.writtenAt < retryAiAfterDays * dayMs
      )
        continue
      brand.newestEmailAt = await newestEmail(db, brand.captureId)
      if (!isDue(brand, { now: now(), live })) continue
      due++
      const outcome = await writeBrand(db, brand, {
        live,
        ai,
        env: options.env,
        now,
        deadline
      })
      if (outcome === 'skipped') {
        skipped++
        continue
      }
      if (outcome === 'ai') viaAi++
      written++
    }
    const run = {
      state: 'done' as const,
      live,
      due,
      written,
      ai: viaAi,
      skipped
    }
    logger.info('Competitor breakdown run finished', run)
    return run
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'breakdown_run_error'
    logger.error('Competitor breakdown run failed', { code })
    return { state: 'failed', code }
  }
}

/** A report written on demand is not written again within this time. */
export const onDemandEveryMinutes = 10

export type BreakdownNow =
  | { state: 'written'; source: 'ai' | 'facts' }
  | { state: 'no_emails' }
  | { state: 'fresh' }
  | { state: 'failed'; code: string }

/**
 * Writes one followed brand's breakdown now (the owner's Write report now
 * button, 8 Dec): the same work as the scheduled run, for that brand only,
 * whether or not it is due. The caller has checked that the workspace
 * follows the brand. A report written in the last `onDemandEveryMinutes`
 * is kept, so repeated clicks never pay for the AI twice. Never throws.
 */
const reportsInFlight = new Map<string, Promise<BreakdownNow>>()

export async function writeBreakdownNow(
  db: Db,
  captureId: string,
  options: Parameters<typeof writeBreakdownNowOnce>[2] = {}
): Promise<BreakdownNow> {
  const running = reportsInFlight.get(captureId)
  if (running) return running
  const pending = writeBreakdownNowOnce(db, captureId, options)
  reportsInFlight.set(captureId, pending)
  try {
    return await pending
  } finally {
    reportsInFlight.delete(captureId)
  }
}

async function writeBreakdownNowOnce(
  db: Db,
  captureId: string,
  options: {
    env?: NodeJS.ProcessEnv
    now?: () => number
    ai?: (call: Parameters<typeof runAi>[0]) => ReturnType<typeof runAi>
  } = {}
): Promise<BreakdownNow> {
  const now = options.now ?? Date.now
  const deadline = now() + runBudgetMs
  const env = cappedAiEnv('review', options.env ?? process.env, callTimeoutMs)
  const live = aiSetup('review', env).provider !== 'fake'
  let ledger: SupabaseBudgetLedger | null = null
  const ai =
    options.ai ??
    ((call: Parameters<typeof runAi>[0]) =>
      runAi(call, { ledger: (ledger ??= new SupabaseBudgetLedger(db)), env }))
  try {
    const [brand] = await brandsById(db, [captureId])
    if (!brand) return { state: 'failed', code: 'brand_unknown' }
    brand.newestEmailAt = await newestEmail(db, captureId)
    if (
      brand.stored &&
      brand.newestEmailAt !== null &&
      brand.stored.latestEmailAt !== null &&
      brand.newestEmailAt <= brand.stored.latestEmailAt &&
      now() - brand.stored.writtenAt < onDemandEveryMinutes * 60_000
    )
      return { state: 'fresh' }
    // Captured emails are usable before the background tagger completes.
    const outcome = await writeBrand(db, brand, {
      live,
      ai,
      env: options.env,
      now,
      deadline,
      // Reading an unrelated website must not hold up the requested report.
      readLogo: false
    })
    if (outcome === 'skipped') return { state: 'no_emails' }
    logger.info('Competitor breakdown written on demand', { source: outcome })
    return { state: 'written', source: outcome }
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'breakdown_now_error'
    logger.error('Competitor breakdown on demand failed', { code })
    return { state: 'failed', code }
  }
}
