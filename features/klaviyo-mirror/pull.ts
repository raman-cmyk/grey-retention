import 'server-only'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import type { MorePages } from '@/lib/providers/klaviyo/catalog'
import {
  readCampaignMessages,
  type CampaignMessage,
  type MessageStatus,
  type ReportRow
} from '@/lib/providers/klaviyo/history'
import type { MirrorRow } from './store'

/** One step of a pull: a status, how far back (by created) and pages of 20. */
export type PullStep = {
  status: MessageStatus
  days: number | null
  pages: number
}
export type PullMode = 'light' | 'full'

/**
 * What each pull asks Klaviyo for. Drafts, scheduled and sending ones are
 * read whatever their age; sent and cancelled ones only when recent. A
 * light pull is 5 to 8 GET requests (Klaviyo allows 150 a minute); a full
 * one at most 18.
 */
export const pullPlan: Record<PullMode, PullStep[]> = {
  light: [
    { status: 'draft', days: null, pages: 2 },
    { status: 'scheduled', days: null, pages: 2 },
    { status: 'sending', days: null, pages: 1 },
    { status: 'sent', days: 14, pages: 2 },
    { status: 'cancelled', days: 14, pages: 1 }
  ],
  full: [
    { status: 'draft', days: null, pages: 5 },
    { status: 'scheduled', days: null, pages: 5 },
    { status: 'sending', days: null, pages: 1 },
    { status: 'sent', days: 60, pages: 5 },
    { status: 'cancelled', days: 60, pages: 2 }
  ]
}

const day = 86_400_000

/** Statuses a campaign leaves (a draft is sent or deleted): pruned when unseen. */
export const openStatuses: readonly MessageStatus[] = [
  'draft',
  'scheduled',
  'sending'
]

export type MirrorRead = {
  messages: CampaignMessage[]
  /** Per status: every page was read (only then are unseen rows pruned). */
  complete: Partial<Record<MessageStatus, boolean>>
  /**
   * Statuses Klaviyo refused or answered oddly ("draft:rejected"). The
   * other statuses are still read: one refused question is not a failed
   * pull. A refused key, a missing scope or Klaviyo's pace stops the pull.
   */
  refused: string[]
}

const skippable = new Set(['rejected', 'invalid_response'])

/** A short, key-free code for a refused status read. */
export function refusalCode(status: MessageStatus, error: KlaviyoError) {
  return [
    status,
    error.kind,
    error.details.status,
    error.details.code,
    error.details.pointer
  ]
    .filter((v) => v !== undefined && v !== '')
    .join(':')
    .slice(0, 60)
}

/** Reads the campaigns a pull covers, one status after another. */
export async function readMirror(
  client: KlaviyoClient,
  mode: PullMode,
  now: number,
  more: MorePages = () => true
): Promise<MirrorRead> {
  const messages: CampaignMessage[] = []
  const complete: MirrorRead['complete'] = {}
  const refused: string[] = []
  for (const step of pullPlan[mode]) {
    if (!more()) {
      complete[step.status] = false
      continue
    }
    try {
      const read = await readCampaignMessages(
        client,
        step.status,
        step.days === null ? null : new Date(now - step.days * day),
        more,
        step.pages
      )
      messages.push(...read.records)
      complete[step.status] = read.complete
    } catch (error) {
      if (!(error instanceof KlaviyoError) || !skippable.has(error.kind))
        throw error
      complete[step.status] = false
      refused.push(refusalCode(step.status, error))
    }
  }
  if (refused.length === pullPlan[mode].length)
    throw new KlaviyoError('rejected', { endpoint: '/api/campaign-messages' })
  return { messages, complete, refused }
}

/** A message as the mirror stores it (results are kept by the report). */
export function toRow(
  tenantId: string,
  m: CampaignMessage,
  seenAt: string
): Omit<MirrorRow, 'results' | 'results_at'> {
  return {
    tenant_id: tenantId,
    message_id: m.id,
    campaign_id: m.campaignId,
    status: m.status,
    name: m.name,
    campaign_name: m.campaignName,
    subject: m.subject,
    preview: m.preview,
    channel: m.channel?.slice(0, 20) ?? null,
    strategy: m.strategy,
    archived: m.archived,
    ab_test: m.abTest,
    content_known: m.contentKnown,
    send_at: m.sendAt,
    created_in_klaviyo: m.createdAt ?? null,
    seen_at: seenAt
  }
}

/** What the calendar shows of a row: a change here is worth a refresh. */
const shown = (r: Partial<MirrorRow>) =>
  [r.status, r.send_at, r.subject, r.name, r.campaign_name, r.archived].join(
    '\u0001'
  )

/** How many rows are new or changed, compared with what was stored. */
export function countChanges(
  before: Pick<
    MirrorRow,
    | 'message_id'
    | 'status'
    | 'send_at'
    | 'subject'
    | 'name'
    | 'campaign_name'
    | 'archived'
  >[],
  after: Omit<MirrorRow, 'results' | 'results_at'>[]
) {
  const old = new Map(before.map((r) => [r.message_id, shown(r)]))
  return after.filter((r) => old.get(r.message_id) !== shown(r)).length
}

/** The statuses whose unseen rows can be pruned after this read. */
export function prunable(read: MirrorRead): MessageStatus[] {
  return openStatuses.filter((s) => read.complete[s] === true)
}

/** Report statistics by campaign message (only the email channel is asked). */
export function resultsByMessage(rows: ReportRow[]) {
  const out = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const id = row.groupings.campaign_message_id
    if (!id || !/^[A-Za-z0-9]{1,64}$/.test(id)) continue
    out.set(id, row.statistics)
  }
  return out
}
