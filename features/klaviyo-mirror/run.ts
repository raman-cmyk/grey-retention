import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { findStoreMetrics } from '@/lib/providers/klaviyo/catalog'
import {
  readRecentCampaignReport,
  type MessageStatus
} from '@/lib/providers/klaviyo/history'
import type { ResultsSource } from '@/features/results/worker'
import {
  countChanges,
  prunable,
  readMirror,
  resultsByMessage,
  toRow,
  type PullMode
} from './pull'
import { mirrorDb, partialScheduled, pullLeaseMs, type SyncRow } from './store'

type Db = SupabaseClient<Database>

/**
 * How often each part runs (KLV-MIRROR). On demand: opening Campaigns
 * pulls when the last pull is older than `onDemandGapMs`; "Sync now" when
 * older than `forceGapMs`. The hourly run pulls when older than
 * `hourlyGapMs` and does the full pull with results once a day.
 */
export const mirrorTiming = {
  onDemandGapMs: 2 * 60_000,
  forceGapMs: 20_000,
  hourlyGapMs: 50 * 60_000,
  fullGapMs: 23 * 60 * 60_000,
  /** "Sync now" also reads results when they are older than this. */
  resultsGapMs: 6 * 60 * 60_000,
  leaseMs: pullLeaseMs
}

/**
 * Report questions GROS asks a day per workspace. Klaviyo allows 225 a
 * day per account for campaign reports, shared with every other app the
 * store connected; the weekly history read uses one.
 */
export const reportCap = 24

/** Reading which emails are text starts nothing new after this long. */
const looksMs = 6_000

export type SyncOutcome =
  | {
      state: 'pulled'
      changed: number
      pulledAt: string
      results: boolean
      /** Statuses Klaviyo refused (the rest were read). */
      refused?: string
    }
  | { state: 'fresh'; pulledAt: string | null }
  | { state: 'busy' }
  | { state: 'off'; reason: string }
  | { state: 'failed'; reason: string }

export type SyncDeps = {
  sourceFor: (tenantId: string) => Promise<ResultsSource>
  now?: () => number
  /** No new Klaviyo request starts after this moment (ms). */
  deadline?: number
  /**
   * After the campaigns are saved: settles GROS's own that Klaviyo no
   * longer has. `listed` is what this pull saw, by message. Its count is
   * added to the changes.
   */
  settle?: (
    tenantId: string,
    client: KlaviyoClient,
    listed: Map<string, MessageStatus>,
    more: () => boolean
  ) => Promise<number>
  /**
   * CAMP-LOOK-001: last, reads which emails are text and which are designs.
   * `templates` is what this pull listed, by message. Its count is added to
   * the changes.
   */
  looks?: (
    tenantId: string,
    client: KlaviyoClient,
    templates: Map<string, string>,
    more: () => boolean
  ) => Promise<number>
}

const iso = (ms: number) => new Date(ms).toISOString()

export async function readSync(db: Db, tenantId: string) {
  const { data, error } = await mirrorDb(db)
    .from('klaviyo_campaign_syncs')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  return data
}

/** Takes the workspace's pull lease; false when another pull holds it. */
async function claim(db: Db, tenantId: string, now: number) {
  const m = mirrorDb(db)
  const made = await m
    .from('klaviyo_campaign_syncs')
    .upsert({ tenant_id: tenantId }, { ignoreDuplicates: true })
  if (made.error) throw made.error
  const { data, error } = await m
    .from('klaviyo_campaign_syncs')
    .update({
      lease_until: iso(now + mirrorTiming.leaseMs),
      updated_at: iso(now)
    })
    .eq('tenant_id', tenantId)
    .or(`lease_until.is.null,lease_until.lt.${iso(now)}`)
    .select('tenant_id')
  if (error) throw error
  return (data ?? []).length > 0
}

async function finish(db: Db, tenantId: string, patch: Partial<SyncRow>) {
  const { error } = await mirrorDb(db)
    .from('klaviyo_campaign_syncs')
    .update({ ...patch, lease_until: null, updated_at: iso(Date.now()) })
    .eq('tenant_id', tenantId)
  if (error) throw error
}

/** The report's results for recent sends, within the day's question budget. */
async function pullResults(
  db: Db,
  tenantId: string,
  source: Extract<ResultsSource, { kind: 'live' }>,
  sync: SyncRow | null,
  now: number,
  more: () => boolean
) {
  const m = mirrorDb(db)
  const today = iso(now).slice(0, 10)
  const used = sync?.report_day === today ? sync.report_calls : 0
  if (used >= reportCap) return false
  let metric = sync?.placed_order_metric ?? null
  if (!metric) {
    metric = (await findStoreMetrics(source.client, more)).placedOrder
    if (!metric) return false
    const kept = await m
      .from('klaviyo_campaign_syncs')
      .update({ placed_order_metric: metric })
      .eq('tenant_id', tenantId)
    if (kept.error) throw kept.error
  }
  if (!more()) return false
  // Counted before asking: a question that fails still used Klaviyo's quota.
  const counted = await m
    .from('klaviyo_campaign_syncs')
    .update({ report_day: today, report_calls: used + 1 })
    .eq('tenant_id', tenantId)
  if (counted.error) throw counted.error
  const report = await readRecentCampaignReport(source.client, metric)
  const at = iso(now)
  const updates = [...resultsByMessage(report.rows)]
  for (let i = 0; i < updates.length; i += 10) {
    const batch = await Promise.all(
      updates
        .slice(i, i + 10)
        .map(([messageId, results]) =>
          m
            .from('klaviyo_campaigns')
            .update({ results, results_at: at })
            .eq('tenant_id', tenantId)
            .eq('message_id', messageId)
        )
    )
    const failed = batch.find((r) => r.error)
    if (failed?.error) throw failed.error
  }
  return true
}

/**
 * One pull for one workspace: its campaigns of every status, saved; open
 * ones Klaviyo no longer lists pruned; then, when asked, the recent
 * results. Reads Klaviyo only. Never throws for a Klaviyo problem (it is
 * recorded on the workspace's sync row instead).
 */
export async function syncTenant(
  db: Db,
  tenantId: string,
  options: { mode: PullMode; withResults: boolean },
  deps: SyncDeps
): Promise<SyncOutcome> {
  const now = deps.now ?? Date.now
  const started = now()
  const more = () => deps.deadline === undefined || now() < deps.deadline
  const before = await readSync(db, tenantId)
  if (!(await claim(db, tenantId, started))) return { state: 'busy' }
  const source = await deps.sourceFor(tenantId).catch((error: unknown) => {
    logger.warn('Klaviyo mirror source unavailable', {
      code: (error as { code?: string }).code ?? 'mirror_source_error'
    })
    return { kind: 'off', reason: 'source_error' } as const
  })
  if (source.kind !== 'live') {
    await finish(db, tenantId, {})
    return { state: 'off', reason: source.reason }
  }
  const m = mirrorDb(db)
  const seenAt = iso(started)
  try {
    const read = await readMirror(source.client, options.mode, started, more)
    const rows = read.messages.map((msg) => toRow(tenantId, msg, seenAt))
    // One row per message (Klaviyo may list one twice across statuses).
    const unique = [...new Map(rows.map((r) => [r.message_id, r])).values()]
    const stored = await m
      .from('klaviyo_campaigns')
      .select(
        'message_id,status,send_at,subject,name,campaign_name,archived,seen_at'
      )
      .eq('tenant_id', tenantId)
      .limit(2000)
    if (stored.error) throw stored.error
    let changed = countChanges(stored.data ?? [], unique)
    for (let i = 0; i < unique.length; i += 200) {
      const saved = await m
        .from('klaviyo_campaigns')
        .upsert(unique.slice(i, i + 200), {
          onConflict: 'tenant_id,message_id'
        })
      if (saved.error) throw saved.error
    }
    const prune = prunable(read)
    if (prune.length) {
      const gone = await m
        .from('klaviyo_campaigns')
        .delete()
        .eq('tenant_id', tenantId)
        .in('status', prune)
        .lt('seen_at', seenAt)
        .select('message_id')
      if (gone.error) throw gone.error
      changed += (gone.data ?? []).length
    }
    if (deps.settle)
      changed += await deps
        .settle(
          tenantId,
          source.client,
          new Map(unique.map((r) => [r.message_id, r.status])),
          more
        )
        .catch((error: unknown) => {
          // The campaigns are saved; the next pull asks again.
          logger.warn('Klaviyo deletions not checked', {
            code:
              error instanceof KlaviyoError
                ? error.kind
                : 'deletion_check_error'
          })
          return 0
        })
    let results = false
    if (options.withResults) {
      // The campaigns are saved: a report Klaviyo refuses (its 2-a-minute
      // pace, say) is tried again by the next daily run, not a failed pull.
      results = await pullResults(
        db,
        tenantId,
        source,
        before,
        started,
        more
      ).catch((error: unknown) => {
        logger.warn('Klaviyo campaign results not read', {
          code:
            error instanceof KlaviyoError ? error.kind : 'mirror_results_error'
        })
        return false
      })
      if (results) changed += 1
    }
    const pulledAt = iso(now())
    // Kept first: the calendar drops scheduled emails the mirror no longer
    // has only when the last pull read every scheduled one.
    const notes = [
      ...(read.complete.scheduled ? [] : [partialScheduled]),
      ...read.refused
    ]
    await finish(db, tenantId, {
      pulled_at: pulledAt,
      ...(options.mode === 'full' ? { full_at: pulledAt } : {}),
      ...(results ? { results_at: pulledAt } : {}),
      state: 'ready',
      reason: notes.length ? notes.join(',').slice(0, 80) : null
    })
    // The pull is saved: this only adds to it, in its own short time.
    const looksUntil = now() + looksMs
    if (deps.looks)
      changed += await deps
        .looks(
          tenantId,
          source.client,
          new Map(
            read.messages.flatMap((msg) =>
              msg.templateId && msg.channel === 'email'
                ? [[msg.id, msg.templateId] as const]
                : []
            )
          ),
          () => more() && now() < looksUntil
        )
        .catch((error: unknown) => {
          // The campaigns are saved; the next pull reads on.
          logger.warn('Klaviyo email looks not read', {
            code:
              error instanceof KlaviyoError
                ? error.kind
                : String(
                    (error as { code?: unknown })?.code ?? 'looks_error'
                  ).slice(0, 40)
          })
          return 0
        })
    return {
      state: 'pulled',
      changed,
      pulledAt,
      results,
      ...(read.refused.length ? { refused: read.refused.join(',') } : {})
    }
  } catch (error) {
    const kind =
      error instanceof KlaviyoError
        ? [error.kind, error.details.status].filter(Boolean).join(':')
        : `mirror_write_error:${String((error as { code?: unknown })?.code ?? '')}`.slice(
            0,
            60
          )
    logger.warn('Klaviyo campaign pull stopped', { code: kind })
    await finish(db, tenantId, {
      state:
        kind === 'bad_key' || kind === 'missing_scope' ? 'paused' : 'failed',
      reason: kind.slice(0, 80)
    }).catch(() => undefined)
    return { state: 'failed', reason: kind }
  }
}

/**
 * The on-demand pull (opening Campaigns, or "Sync now" with `force`): a
 * light pull when the last one is old enough; "Sync now" also reads
 * results that are over six hours old.
 */
export async function syncOnDemand(
  db: Db,
  tenantId: string,
  force: boolean,
  deps: SyncDeps
): Promise<SyncOutcome> {
  const now = (deps.now ?? Date.now)()
  const sync = await readSync(db, tenantId)
  const gap = force ? mirrorTiming.forceGapMs : mirrorTiming.onDemandGapMs
  if (sync?.pulled_at && now - Date.parse(sync.pulled_at) < gap)
    return { state: 'fresh', pulledAt: sync.pulled_at }
  const withResults =
    force &&
    (!sync?.results_at ||
      now - Date.parse(sync.results_at) > mirrorTiming.resultsGapMs)
  return syncTenant(db, tenantId, { mode: 'light', withResults }, deps)
}

/** Which pull a workspace is due for in the hourly run, if any. */
export function duePull(
  sync: Pick<SyncRow, 'pulled_at' | 'full_at'> | null,
  now: number
): PullMode | null {
  if (
    !sync?.full_at ||
    now - Date.parse(sync.full_at) >= mirrorTiming.fullGapMs
  )
    return 'full'
  if (
    !sync.pulled_at ||
    now - Date.parse(sync.pulled_at) >= mirrorTiming.hourlyGapMs
  )
    return 'light'
  return null
}

export type ScheduleRun = {
  state: 'done'
  /** Workspaces connected live to Klaviyo. */
  connected: number
  full: number
  light: number
  failed: number
  /** Left for the next run (out of time). */
  deferred: number
}

/**
 * The hourly run: every workspace connected live gets a light pull each
 * hour and a full pull with results once a day (oldest first, within the
 * time it has).
 */
export async function runMirrorSchedule(
  db: Db,
  deps: SyncDeps & { deadline: number }
): Promise<ScheduleRun> {
  const now = deps.now ?? Date.now
  const run: ScheduleRun = {
    state: 'done',
    connected: 0,
    full: 0,
    light: 0,
    failed: 0,
    deferred: 0
  }
  const connections = await db
    .from('workspace_connections')
    .select('tenant_id')
    .eq('provider', 'klaviyo')
    .eq('status', 'connected')
    .eq('mode', 'live')
    .limit(500)
  if (connections.error) throw connections.error
  const tenants = [...new Set((connections.data ?? []).map((c) => c.tenant_id))]
  run.connected = tenants.length
  if (!tenants.length) return run
  const syncs = await mirrorDb(db)
    .from('klaviyo_campaign_syncs')
    .select('tenant_id,pulled_at,full_at')
    .in('tenant_id', tenants)
  if (syncs.error) throw syncs.error
  const byTenant = new Map((syncs.data ?? []).map((s) => [s.tenant_id, s]))
  const due = tenants
    .map((t) => ({ t, sync: byTenant.get(t) ?? null }))
    .map((d) => ({ ...d, mode: duePull(d.sync, now()) }))
    .filter((d): d is typeof d & { mode: PullMode } => d.mode !== null)
    .sort((a, b) =>
      (a.sync?.pulled_at ?? '').localeCompare(b.sync?.pulled_at ?? '')
    )
  for (const [index, item] of due.entries()) {
    if (now() >= deps.deadline - 8_000) {
      run.deferred = due.length - index
      break
    }
    const outcome = await syncTenant(
      db,
      item.t,
      { mode: item.mode, withResults: item.mode === 'full' },
      deps
    ).catch((): SyncOutcome => ({ state: 'failed', reason: 'mirror_error' }))
    if (outcome.state === 'pulled') run[item.mode]++
    else if (outcome.state === 'failed') run.failed++
  }
  return run
}
