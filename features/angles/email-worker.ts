import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { Ask } from '@/features/intelligence/passes'
import type { ResultsSource } from '@/features/results/worker'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { accountPath } from '@/lib/providers/klaviyo/catalog'
import {
  readMessageBodies,
  readMessageContent
} from '@/lib/providers/klaviyo/history'
import { logger } from '@/lib/logger'
import {
  emailsPerRead,
  readEmailAngles,
  type EmailToRead,
  type KnownAngle
} from './email-reader'
import { emailWords } from './email-words'
import { angleDb, type SentRow } from './store'

type Db = SupabaseClient<Database>

export const angleTiming = {
  /** One workspace's read holds its own lease this long at most. */
  leaseMs: 120_000,
  /** After a read that failed, the next try waits this long. */
  retryMs: 55 * 60_000,
  /**
   * No new batch starts with less than this left: Klaviyo's time, the
   * emails still open then, one check that it is up, the AI's two answers
   * and saving them.
   */
  batchMs: 49_000,
  /** No more emails are asked from Klaviyo later than this into a batch. */
  klaviyoMs: 6_000
}

export type AngleReadDeps = {
  sourceFor: (tenantId: string) => Promise<ResultsSource>
  /**
   * Null while no real AI is set up: nothing is read or marked. `match`: the
   * short second question, on its own shorter time.
   */
  askFor: (tenantId: string, match?: boolean) => Ask | null
  now?: () => number
  deadline: number
}
export type AngleRead =
  | { state: 'read'; emails: number; left: boolean }
  | { state: 'nothing' | 'busy' | 'waiting' }
  | { state: 'off'; reason: string }
  | { state: 'failed'; reason: string }

const iso = (ms: number) => new Date(ms).toISOString()

/**
 * Failures these emails can cause: asking the same again may never work. Any
 * other (a spent budget, no key, too many requests, an outage) never counts
 * against an email.
 */
const badAnswer = new Set([
  'invalid_output',
  'model_unusable',
  'refused',
  'incomplete',
  'timeout',
  'rejected_request'
])
/** An email that failed before goes in a smaller batch, then alone. */
const batchFor = (tries: number) =>
  tries >= 2 ? 1 : tries === 1 ? 5 : emailsPerRead

/** So many emails show what a store repeats; a smaller batch gets others. */
const enoughToCompare = 12

/** Sent emails without a tag yet: the never failed first, then the newest. */
async function unread(db: Db, tenantId: string, limit: number) {
  const { data, error } = await sentEmails(db, tenantId)
    .is('angle_read_at', null)
    .or('channel.is.null,channel.eq.email')
    .order('angle_tries')
    .order('send_at', { ascending: false, nullsFirst: false })
    .order('message_id')
    .limit(limit)
  if (error) throw error
  return data as EmailRow[]
}

/** The newest emails already read, to compare a small batch with. */
async function readBefore(db: Db, tenantId: string, limit: number) {
  if (limit <= 0) return []
  const { data, error } = await sentEmails(db, tenantId)
    .not('angle_read_at', 'is', null)
    .or('channel.is.null,channel.eq.email')
    .order('send_at', { ascending: false, nullsFirst: false })
    .order('message_id')
    .limit(limit)
  if (error) throw error
  return data as EmailRow[]
}

type EmailRow = Pick<
  SentRow,
  | 'message_id'
  | 'campaign_name'
  | 'name'
  | 'subject'
  | 'preview'
  | 'channel'
  | 'angle_tries'
>
const sentEmails = (db: Db, tenantId: string) =>
  angleDb(db)
    .from('klaviyo_campaigns')
    .select('message_id,campaign_name,name,subject,preview,channel,angle_tries')
    .eq('tenant_id', tenantId)
    .eq('status', 'sent')

/**
 * The angles a newly found one may turn out to be: what the owner decided
 * on, what his ads use, and the suggestions an email uses. One that nothing
 * uses any more would only pull new emails to it, and an email that is to be
 * read again does not count for the angle it had.
 */
async function knownAngles(db: Db, tenantId: string): Promise<KnownAngle[]> {
  const m = angleDb(db)
  const found = await m
    .from('brand_angles')
    .select('id,words,kind,state,ad_source')
    .eq('tenant_id', tenantId)
    .order('created_at')
    .order('id')
    .limit(100)
  if (found.error) throw found.error
  const open = found.data.filter((a) => a.state === 'suggested' && !a.ad_source)
  if (!open.length) return found.data
  const used = await m
    .from('klaviyo_campaigns')
    .select('angle_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'sent')
    .not('angle_read_at', 'is', null)
    .in(
      'angle_id',
      open.map((a) => a.id)
    )
  if (used.error) throw used.error
  const inUse = new Set(used.data.map((e) => e.angle_id))
  return found.data.filter((a) => !open.includes(a) || inUse.has(a.id))
}

/** Whether Klaviyo answers at all: tells an outage from one bad email. */
async function klaviyoAnswers(client: KlaviyoClient) {
  try {
    await client.get(accountPath, 'accounts:read')
    return true
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    return error.kind !== 'unavailable' && error.kind !== 'rate_limited'
  }
}

/**
 * The words of each email from Klaviyo (GET only); only its lines when it
 * has none, or when Klaviyo failed on it for the third time. `broken`: the
 * emails Klaviyo failed on while it was up. While it is down none is to
 * blame: they are left out, or it throws when none could be read. `beside`:
 * the words of `others`, as far as the time goes; a failure there is none.
 */
async function withWords(
  client: KlaviyoClient,
  rows: readonly EmailRow[],
  others: readonly EmailRow[],
  now: () => number,
  ms: number
): Promise<{ emails: EmailToRead[]; broken: string[]; beside: string[] }> {
  const start = now()
  type Row = EmailRow
  const words = new Map<string, string>()
  const failed: Row[] = []
  // Two emails of one template: one read.
  const bodies = new Map<string, ReturnType<typeof readMessageBodies>>()
  /** Its words, empty when it has none; null when Klaviyo failed on it. */
  const wordsOf = async (row: Row) => {
    let content
    try {
      content = await readMessageContent(client, row.message_id)
    } catch (error) {
      const kind = error instanceof KlaviyoError ? error.kind : null
      // Gone from Klaviyo, or an answer we do not know: its lines.
      if (kind === 'rejected' || kind === 'invalid_response') return ''
      if (kind === 'unavailable') return null
      throw error
    }
    const templateId = content.templateId
    if (!templateId) return ''
    const asked =
      bodies.get(templateId) ??
      readMessageBodies(
        client,
        [
          {
            id: row.message_id,
            templateId,
            channel: content.channel ?? row.channel
          }
        ],
        () => true
      )
    bodies.set(templateId, asked)
    const read = await asked
    const body = read.records[0]
    if (body) return emailWords(body.html, body.text)
    // Deleted, no email, or a key that cannot read templates: its lines.
    return read.gone || read.noTemplate || read.scopeMissing ? '' : null
  }
  for (let i = 0; i < rows.length; i += 4) {
    if (i && now() >= start + ms) break
    const group = rows.slice(i, i + 4)
    const read = await Promise.all(group.map(wordsOf))
    group.forEach((row, at) => {
      const found = read[at]
      if (typeof found === 'string') words.set(row.message_id, found)
      else failed.push(row)
    })
    if (read.every((found) => found === null)) break
  }
  const beside: string[] = []
  for (let i = 0; i < others.length && !failed.length; i += 4) {
    if (now() >= start + ms) break
    const read = await Promise.all(
      others.slice(i, i + 4).map((row) => wordsOf(row).catch(() => null))
    )
    beside.push(...read.flatMap((found) => found || []))
    if (read.every((found) => found === null)) break
  }
  const broken: string[] = []
  if (failed.length) {
    if (await klaviyoAnswers(client))
      for (const row of failed)
        if (row.angle_tries >= 2) words.set(row.message_id, '')
        else broken.push(row.message_id)
    else if (!words.size)
      throw new KlaviyoError('unavailable', { endpoint: accountPath })
  }
  return {
    emails: rows.flatMap((row): EmailToRead[] => {
      const says = words.get(row.message_id)
      return says === undefined
        ? []
        : [
            {
              id: row.message_id,
              campaign: row.campaign_name ?? row.name,
              subject: row.subject,
              preview: row.preview,
              words: says
            }
          ]
    }),
    broken,
    beside
  }
}

/**
 * ANGLE-001: gives a workspace's sent emails their angle, offer and holiday,
 * in batches until none is left or the time is up. Reads Klaviyo only and
 * writes only GROS's own tags; a failure is kept on the workspace's sync row
 * and tried again about an hour later. An email the reader gives no usable
 * answer for is tried three times in ever smaller batches, then read without
 * an angle, so it never holds up the others. Nothing else waits for it.
 */
export async function readTenantAngles(
  db: Db,
  tenantId: string,
  deps: AngleReadDeps
): Promise<AngleRead> {
  const now = deps.now ?? Date.now
  const m = angleDb(db)
  if (!(await unread(db, tenantId, 1)).length) return { state: 'nothing' }
  const ask = deps.askFor(tenantId)
  if (!ask) return { state: 'off', reason: 'ai_off' }
  const source = await deps.sourceFor(tenantId)
  if (source.kind !== 'live') return { state: 'off', reason: source.reason }

  const sync = await m
    .from('klaviyo_campaign_syncs')
    .select('angles_tried_at,angles_reason')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (sync.error) throw sync.error
  if (
    sync.data?.angles_reason &&
    sync.data.angles_tried_at &&
    now() - Date.parse(sync.data.angles_tried_at) < angleTiming.retryMs
  )
    return { state: 'waiting' }
  const made = await m
    .from('klaviyo_campaign_syncs')
    .upsert({ tenant_id: tenantId }, { ignoreDuplicates: true })
  if (made.error) throw made.error
  const lease = iso(now() + angleTiming.leaseMs)
  const claimed = await m
    .from('klaviyo_campaign_syncs')
    .update({ angles_lease_until: lease, angles_tried_at: iso(now()) })
    .eq('tenant_id', tenantId)
    .or(`angles_lease_until.is.null,angles_lease_until.lt.${iso(now())}`)
    .select('tenant_id')
  if (claimed.error) throw claimed.error
  if (!claimed.data?.length) return { state: 'busy' }

  // One more failed read of these emails; the third one ends it.
  const missedNow = new Set<string>()
  const missed = async (ids: string[]) => {
    if (!ids.length) return
    ids.forEach((id) => missedNow.add(id))
    const counted = await m.rpc('miss_email_angles', {
      t: tenantId,
      message_ids: ids
    })
    if (counted.error) throw counted.error
  }
  let emails = 0
  let left = true
  let reason: string | null = null
  try {
    const brand = await db
      .from('brand_profiles')
      .select('brand_name')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (brand.error) throw brand.error
    while (now() + angleTiming.batchMs <= deps.deadline) {
      const next = await unread(db, tenantId, emailsPerRead)
      if (!next.length) {
        left = false
        break
      }
      // One that failed in this run waits for the next: a short hiccup must
      // not use up its three times.
      const open = next.filter((r) => !missedNow.has(r.message_id))
      if (!open.length) break
      // Only emails that failed as often: a good one never pays for a bad one.
      const tries = open[0]!.angle_tries
      const rows = open
        .filter((r) => r.angle_tries === tries)
        .slice(0, batchFor(tries))
      const known = await knownAngles(db, tenantId)
      const others = await readBefore(
        db,
        tenantId,
        enoughToCompare - rows.length
      )
      const {
        emails: batch,
        broken,
        beside
      } = await withWords(
        source.client,
        rows,
        others,
        now,
        angleTiming.klaviyoMs
      )
      await missed(broken)
      if (!batch.length) continue
      const read = await readEmailAngles(
        brand.data?.brand_name ?? '',
        known,
        batch,
        ask,
        `email-angles:${tenantId}`,
        deps.askFor(tenantId, true) ?? ask,
        beside
      )
      if (!read.answered) {
        // Only a bad answer counts: an outage or a spent budget never does.
        if (badAnswer.has(read.reason)) await missed(batch.map((e) => e.id))
        reason = read.reason
        break
      }
      const saved = await m.rpc('record_email_angles', {
        t: tenantId,
        emails: read.tags
      })
      if (saved.error) throw saved.error
      const answered = new Set(read.tags.map((tag) => tag.id))
      await missed(batch.flatMap((e) => (answered.has(e.id) ? [] : [e.id])))
      // Nothing saved means the same batch would come back: stop here.
      if (!saved.data) {
        reason = 'nothing_saved'
        break
      }
      emails += saved.data
      if (next.length < emailsPerRead && saved.data >= next.length) {
        left = false
        break
      }
    }
    // Those that failed wait their hour too, also when the page is opened.
    if (missedNow.size) reason ??= 'some_not_read'
  } catch (error) {
    reason =
      error instanceof KlaviyoError
        ? error.kind
        : `write_error:${String((error as { code?: unknown })?.code ?? '')}`
    logger.warn('Email angles not read', { code: reason.slice(0, 60) })
  }
  // Only the lease this read took: one taken over since is left alone.
  await m
    .from('klaviyo_campaign_syncs')
    .update({
      angles_lease_until: null,
      angles_reason: reason?.slice(0, 80) ?? null
    })
    .eq('tenant_id', tenantId)
    .eq('angles_lease_until', lease)
  return reason && !emails
    ? { state: 'failed', reason }
    : { state: 'read', emails, left }
}

export type AngleRun = {
  state: 'done'
  connected: number
  read: number
  emails: number
  failed: number
}

/** The hourly run: every workspace connected live, until the time is up. */
export async function runAngleReads(
  db: Db,
  deps: AngleReadDeps
): Promise<AngleRun> {
  const now = deps.now ?? Date.now
  const run: AngleRun = {
    state: 'done',
    connected: 0,
    read: 0,
    emails: 0,
    failed: 0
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
  // The workspace read longest ago goes first, so none is left behind.
  const tried = await angleDb(db)
    .from('klaviyo_campaign_syncs')
    .select('tenant_id,angles_tried_at')
    .in('tenant_id', tenants)
  if (tried.error) throw tried.error
  const last = new Map(
    (tried.data ?? []).map((s) => [s.tenant_id, s.angles_tried_at ?? ''])
  )
  tenants.sort((a, b) => (last.get(a) ?? '').localeCompare(last.get(b) ?? ''))
  for (const tenantId of tenants) {
    if (now() + angleTiming.batchMs > deps.deadline) break
    const read = await readTenantAngles(db, tenantId, deps).catch(
      (error: unknown): AngleRead => {
        logger.warn('Email angles run failed for a workspace', {
          code: String((error as { code?: unknown })?.code ?? 'angles_error')
        })
        return { state: 'failed', reason: 'angles_error' }
      }
    )
    if (read.state === 'read') {
      run.read++
      run.emails += read.emails
    } else if (read.state === 'failed') run.failed++
  }
  return run
}
