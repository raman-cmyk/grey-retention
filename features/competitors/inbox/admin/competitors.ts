import 'server-only'
import {
  classifyFormat,
  emailFormat,
  type ReferenceFormat
} from '@/features/competitors/library/reference-library/model'
import { createClient } from '@/lib/supabase/server'
import { inboxConfig } from '../config'
import { readInBatches } from '../in-batches'
import { observerEnabled } from '../observer-sheet'

/**
 * The collector inbox (GROS-INS-003): which inbox the sweep reads and how
 * its last read went. Its login stays in the server's settings (owner
 * decision of 4 Dec 2026): only the inbox's own address is shown.
 */
export type Collector = {
  /** Gmail, the sample inbox, or not set up (with the reason in words). */
  inbox: 'gmail' | 'sample' | 'unset'
  address: string | null
  reason: string | null
  /** Grey Observer's Sheet decides which emails stores see. */
  observer: boolean
  lastReadAt: string | null
  lastError: string | null
  pausedUntil: string | null
}

/** A real brand stores follow or asked for, and which stores. */
export type FollowedBrand = {
  captureId: string
  domain: string
  name: string
  /** pending: requested, not yet signed up; subscribed: signed up. */
  status: string
  requestedAt: string | null
  /** Emails Observer's people approved for it. */
  approved: number
  stores: { name: string; since: string }[]
}

/** A sender domain the inbox has seen ("mailed-by" in Gmail). */
export type InboxSender = {
  sender: string
  emails: number
  /** Its emails no brand has yet. */
  waiting: number
  lastAt: string | null
  brands: string[]
  sample: boolean
}

/** A competitor email, for the team to correct, pick or remove. */
export type AdminEmail = {
  id: string
  subject: string
  brand: string
  domain: string
  /** The sender domain it came from, when known. */
  sender: string | null
  receivedAt: string
  sample: boolean
  /** Design or Text as shown to stores... */
  format: ReferenceFormat
  /** ...and as the rule sorts it. */
  rule: ReferenceFormat
  corrected: boolean
  removed: boolean
  /** Its best pick's reason, or null when it is not a best pick. */
  pick: string | null
}

export type BestPick = {
  emailId: string
  subject: string
  brand: string
  note: string
  pickedAt: string
  sample: boolean
}

export type CompetitorAdminData = {
  collector: Collector
  requests: FollowedBrand[]
  senders: InboxSender[]
  emails: AdminEmail[]
  picks: BestPick[]
}

/** The latest emails listed for the team. */
export const recentAdminEmails = 30

type Env = Parameters<typeof inboxConfig>[0]

/** The collector from the server's settings, without its login. Pure. */
export function collectorOf(
  env: Env,
  mailbox: {
    last_polled_at: string | null
    last_error_code: string | null
    paused_until: string | null
  } | null
): Collector {
  const config = inboxConfig(env)
  const state = {
    lastReadAt: mailbox?.last_polled_at ?? null,
    lastError: mailbox?.last_error_code ?? null,
    pausedUntil: mailbox?.paused_until ?? null,
    observer: observerEnabled(env)
  }
  if (!config.ready)
    return { inbox: 'unset', address: null, reason: config.reason, ...state }
  const { base, synthetic } = config.transport
  return {
    inbox: synthetic ? 'sample' : 'gmail',
    address: `${base.local}@${base.domain}`,
    reason: null,
    ...state
  }
}

/**
 * Everything the competitor part of Admin > Inbox shows, read with the
 * admin's own session (row-level security lets platform admins read; the
 * two counted reads refuse anyone else). Null when it cannot be read.
 */
export async function competitorAdminData(
  env: Env = process.env
): Promise<CompetitorAdminData | null> {
  const db = await createClient()
  if (!db) return null
  const config = inboxConfig(env)
  const mailboxKey = config.ready ? config.transport.mailbox : 'gmail'
  const [mailbox, requests, senders, emails, picks] = await Promise.all([
    db
      .from('inbox_mailboxes')
      .select('last_polled_at,last_error_code,paused_until')
      .eq('key', mailboxKey)
      .maybeSingle(),
    db.rpc('admin_followed_brands'),
    db.rpc('admin_inbox_senders'),
    db
      .from('competitor_emails')
      .select(
        'id,capture_id,subject,received_at,synthetic,safe_html,text_content,format_override,removed_at,inbox_message_id'
      )
      .order('received_at', { ascending: false })
      .order('id')
      .limit(recentAdminEmails),
    db
      .from('competitor_best_picks')
      .select('email_id,note,picked_at')
      .order('picked_at', { ascending: false })
      .order('email_id')
      .limit(200)
  ])
  if (
    mailbox.error ||
    requests.error ||
    senders.error ||
    emails.error ||
    picks.error
  )
    return null
  const pickedOnly = picks.data
    .map((p) => p.email_id)
    .filter((id) => !emails.data.some((e) => e.id === id))
  const [picked, messages] = await Promise.all([
    // Up to 200 ids: read 100 at a time, so the address stays short.
    readInBatches(pickedOnly, (ids) =>
      db
        .from('competitor_emails')
        .select('id,capture_id,subject,synthetic')
        .in('id', ids)
    ),
    emails.data.some((e) => e.inbox_message_id)
      ? db
          .from('inbox_messages')
          .select('id,from_domain')
          .in(
            'id',
            emails.data.flatMap((e) =>
              e.inbox_message_id ? [e.inbox_message_id] : []
            )
          )
      : { data: [], error: null }
  ])
  if (picked.error || messages.error) return null
  const captureIds = [
    ...new Set([...emails.data, ...picked.data].map((e) => e.capture_id))
  ]
  const captures = await readInBatches(captureIds, (ids) =>
    db.from('competitor_captures').select('id,domain,brand_name').in('id', ids)
  )
  if (captures.error) return null
  const brandOf = new Map(captures.data.map((c) => [c.id, c]))
  const nameOf = (capture: string) => {
    const c = brandOf.get(capture)
    return c?.brand_name?.trim() || c?.domain || 'Unknown brand'
  }
  const senderOf = new Map(messages.data.map((m) => [m.id, m.from_domain]))
  const noteOf = new Map(picks.data.map((p) => [p.email_id, p.note]))
  const emailOf = new Map(
    [...emails.data, ...picked.data].map((e) => [e.id, e])
  )
  return {
    collector: collectorOf(env, mailbox.data),
    requests: (requests.data ?? []).map((r) => ({
      captureId: r.capture_id,
      domain: r.domain,
      name: r.brand_name?.trim() || r.domain,
      status: r.subscription_status,
      requestedAt: r.pending_since,
      approved: r.approved,
      stores: storesOf(r.workspaces)
    })),
    senders: (senders.data ?? []).map((s) => ({
      sender: s.sender,
      emails: s.emails,
      waiting: s.waiting,
      lastAt: s.last_received_at,
      brands: s.brands ?? [],
      sample: s.synthetic
    })),
    emails: emails.data.map((e) => {
      const rule = classifyFormat(e.safe_html, e.text_content)
      return {
        id: e.id,
        subject: e.subject,
        brand: nameOf(e.capture_id),
        domain: brandOf.get(e.capture_id)?.domain ?? '',
        sender: e.inbox_message_id
          ? (senderOf.get(e.inbox_message_id) ?? null)
          : null,
        receivedAt: e.received_at,
        sample: e.synthetic,
        format: emailFormat(e),
        rule,
        corrected: !!e.format_override,
        removed: !!e.removed_at,
        pick: noteOf.get(e.id) ?? null
      }
    }),
    picks: picks.data.flatMap((p) => {
      const e = emailOf.get(p.email_id)
      return e
        ? [
            {
              emailId: p.email_id,
              subject: e.subject,
              brand: nameOf(e.capture_id),
              note: p.note,
              pickedAt: p.picked_at,
              sample: e.synthetic
            }
          ]
        : []
    })
  }
}

/** The stores following a brand, from the database's list. */
function storesOf(value: unknown): FollowedBrand['stores'] {
  if (!Array.isArray(value)) return []
  return value.flatMap((w) =>
    w &&
    typeof w === 'object' &&
    typeof (w as { name?: unknown }).name === 'string' &&
    typeof (w as { since?: unknown }).since === 'string'
      ? [
          {
            name: (w as { name: string }).name,
            since: (w as { since: string }).since
          }
        ]
      : []
  )
}
