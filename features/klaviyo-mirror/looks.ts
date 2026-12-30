import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  readFlowEmailBody,
  readMessageContent
} from '@/lib/providers/klaviyo/history'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { undatedDraftDays } from './cards'
import { emailLook, type EmailLook } from './look'
import { mirrorDb } from './store'

type Db = SupabaseClient<Database>

/**
 * Emails read per pull: two GETs each at most, so a pull stays well under
 * Klaviyo's 150 a minute. The rest follow with the next pull.
 */
export const looksPerPull = 24
const atOnce = 4
const maxTries = 3
const hour = 3_600_000

type Listed = {
  id: string
  /** Sent or cancelled: it does not change any more. */
  final: boolean
  /** Its send time (ms); null while it has none. */
  at: number | null
  /** What it is sorted by: its send time, or when it was made. */
  order: number
}
type Known = {
  message_id: string
  look: EmailLook | null
  tries: number
  checked_at: string
}

/** Whether an email is to be read (again) now. */
export function lookDue(
  email: Pick<Listed, 'final' | 'at'>,
  known: Known | undefined,
  now: number
) {
  if (!known) return true
  const checked = Date.parse(known.checked_at)
  // A draft can still change.
  if (!email.final) return now - checked >= 24 * hour
  // What was read before it went out may not be what was sent.
  if (email.at !== null && email.at <= now && checked < email.at) return true
  return !known.look && known.tries < maxTries && now - checked >= hour
}

/** Every email the calendar can show from Klaviyo, the newest first. */
async function listedEmails(
  db: Db,
  tenantId: string,
  now: number
): Promise<Listed[]> {
  const [mirror, history] = await Promise.all([
    mirrorDb(db)
      .from('klaviyo_campaigns')
      .select('message_id,status,send_at,channel,archived,created_in_klaviyo')
      .eq('tenant_id', tenantId)
      .order('send_at', { ascending: false, nullsFirst: true })
      .limit(1000),
    // Sends from before the mirror are only here.
    db
      .from('klaviyo_history')
      .select('sent:snapshot->sent')
      .eq('tenant_id', tenantId)
      .maybeSingle()
  ])
  if (mirror.error) throw mirror.error
  if (history.error) throw history.error
  const emails = new Map<string, Listed>()
  const sent = (history.data as { sent?: unknown } | null)?.sent
  for (const e of (Array.isArray(sent) ? sent : []) as {
    id?: unknown
    sentAt?: unknown
  }[])
    if (
      typeof e?.id === 'string' &&
      /^[A-Za-z0-9]{1,64}$/.test(e.id) &&
      typeof e.sentAt === 'string'
    ) {
      const at = Date.parse(e.sentAt)
      emails.set(e.id, { id: e.id, final: true, at, order: at })
    }
  for (const row of mirror.data ?? []) {
    if (row.channel && row.channel !== 'email') continue
    const final = row.status === 'sent' || row.status === 'cancelled'
    const at = row.send_at ? Date.parse(row.send_at) : null
    const made = row.created_in_klaviyo ? Date.parse(row.created_in_klaviyo) : 0
    // The calendar does not show these (cards.ts).
    if (row.status !== 'sent' && row.archived) continue
    if (at === null && now - made > undatedDraftDays * 24 * hour) continue
    emails.set(row.message_id, {
      id: row.message_id,
      final,
      at,
      order: at ?? made
    })
  }
  return [...emails.values()].sort((a, b) => b.order - a.order)
}

/** What is stored for these emails, asked in parts (an answer has a limit). */
async function storedLooks(db: Db, tenantId: string, ids: string[]) {
  const known = new Map<string, Known>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await mirrorDb(db)
      .from('klaviyo_email_looks')
      .select('message_id,look,tries,checked_at')
      .eq('tenant_id', tenantId)
      .in('message_id', ids.slice(i, i + 200))
    if (error) throw error
    for (const row of data) known.set(row.message_id, row)
  }
  return known
}

/** A key that cannot read, or Klaviyo's pace: asking on is no use now. */
const stops = new Set(['bad_key', 'missing_scope', 'rate_limited'])

type Read =
  /** Read; null when it does not say. */
  | { look: EmailLook | null }
  /** Klaviyo has no such email, or refuses it. */
  | 'refused'
  /** Klaviyo did not answer. */
  | 'down'
  /** Nothing more can be asked now. */
  | 'stop'

async function readLook(
  client: KlaviyoClient,
  id: string,
  listed: string | undefined
): Promise<Read> {
  try {
    const templateId =
      listed ?? (await readMessageContent(client, id)).templateId
    if (!templateId) return 'refused'
    const body = await readFlowEmailBody(client, { templateId })
    return { look: emailLook(body.html, body.truncated) }
  } catch (error) {
    if (!(error instanceof KlaviyoError)) throw error
    if (stops.has(error.kind)) return 'stop'
    return error.kind === 'unavailable' ? 'down' : 'refused'
  }
}

/**
 * CAMP-LOOK-001: reads which of the workspace's Klaviyo emails are plain text
 * and which are designs, the newest first, and keeps the answer. GET only.
 * An email that cannot be read keeps the answer it had and counts a try, so
 * it never holds up the others; while Klaviyo is down none is to blame.
 * Returns how many became known or changed. `templates`: those this pull
 * already listed.
 */
export async function readEmailLooks(
  db: Db,
  tenantId: string,
  client: KlaviyoClient,
  templates: ReadonlyMap<string, string>,
  more: () => boolean,
  now: number = Date.now()
): Promise<number> {
  const emails = await listedEmails(db, tenantId, now)
  const known = await storedLooks(
    db,
    tenantId,
    emails.map((email) => email.id)
  )
  const due = emails
    .filter((email) => lookDue(email, known.get(email.id), now))
    .slice(0, looksPerPull)
  let changed = 0
  for (let i = 0; i < due.length && more(); i += atOnce) {
    const group = due.slice(i, i + atOnce)
    const reads = await Promise.all(
      group.map((email) => readLook(client, email.id, templates.get(email.id)))
    )
    if (reads.every((read) => read === 'down')) break
    const rows = group.flatMap((email, at) => {
      const read = reads[at]!
      if (read === 'stop') return []
      const before = known.get(email.id)
      const was = before?.look ?? null
      const look = typeof read === 'object' ? read.look : was
      if (look !== was) changed++
      return [
        {
          tenant_id: tenantId,
          message_id: email.id,
          look,
          tries: look ? 0 : Math.min(maxTries, (before?.tries ?? 0) + 1),
          checked_at: new Date(now).toISOString()
        }
      ]
    })
    if (rows.length) {
      const saved = await mirrorDb(db)
        .from('klaviyo_email_looks')
        .upsert(rows, { onConflict: 'tenant_id,message_id' })
      if (saved.error) throw saved.error
    }
    if (reads.includes('stop')) break
  }
  return changed
}

/**
 * Gives cards that live in Klaviyo their real kind (RLS: members read their
 * own workspace). A card without an answer stays "not known". Never throws:
 * without this the calendar still shows.
 */
export async function applyEmailLooks(
  db: Db,
  tenantId: string,
  cards: CampaignCard[]
) {
  const open = cards.filter((c) => c.formatUnknown && c.klaviyoMessageId)
  if (!open.length) return
  try {
    const { data } = await mirrorDb(db)
      .from('klaviyo_email_looks')
      .select('message_id,look')
      .eq('tenant_id', tenantId)
      .in(
        'message_id',
        open.map((c) => c.klaviyoMessageId!)
      )
    const looks = new Map((data ?? []).map((row) => [row.message_id, row.look]))
    for (const card of open) {
      const look = looks.get(card.klaviyoMessageId!)
      if (!look) continue
      card.channel = look === 'text' ? 'email_text' : 'email_design'
      card.formatUnknown = undefined
    }
  } catch {
    // The cards say only "Email" then.
  }
}
