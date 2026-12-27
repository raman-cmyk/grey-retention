import type {
  CampaignMessage,
  ReportRow
} from '@/lib/providers/klaviyo/history'
import {
  historySnapshot,
  scheduledEmails,
  sentEmails,
  type HistorySnapshot
} from '@/features/onboarding/history/facts'
import type { MirrorRow } from './store'

/** The mirror columns the merge and the calendar read. */
export const mirrorColumns =
  'message_id,campaign_id,status,name,campaign_name,subject,preview,channel,strategy,archived,ab_test,content_known,send_at,created_in_klaviyo,results,results_at,seen_at'

export type MirrorCampaign = Omit<MirrorRow, 'tenant_id'>

/** A stored mirror row as the history's own reads see a message. */
export function toMessage(row: MirrorCampaign): CampaignMessage {
  return {
    id: row.message_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    archived: row.archived,
    name: row.name,
    status: row.status,
    createdAt: row.created_in_klaviyo,
    sendAt: row.send_at,
    strategy: row.strategy,
    channel: row.channel,
    subject: row.subject,
    preview: row.preview,
    contentKnown: row.content_known,
    abTest: row.ab_test
  }
}

/**
 * KLV-MIRROR: the weekly history with what the mirror read since. A send
 * the history does not have yet is added (with its results once the daily
 * report read them); a send it has takes the mirror's newer results; a
 * scheduled email that Klaviyo now lists as sent, a draft or cancelled
 * leaves the scheduled days, and one rescheduled or renamed follows. With
 * `allScheduled` (the mirror has every scheduled campaign, read since the
 * history) one it does not list was deleted or taken back to a draft in
 * Klaviyo and leaves too; without it, one is kept. The counted parts
 * (emails a week, usual hour, flows, audiences) stay the history's own.
 * Anything that would not pass the history's checks leaves it unchanged.
 */
export function mergeMirror(
  history: HistorySnapshot,
  rows: MirrorCampaign[],
  now: number,
  allScheduled = false
): HistorySnapshot {
  if (!rows.length && !(allScheduled && history.scheduled.length))
    return history
  const messages = rows.map(toMessage)
  const report: ReportRow[] = rows.flatMap((r) =>
    r.results
      ? [
          {
            groupings: { campaign_message_id: r.message_id },
            statistics: r.results
          }
        ]
      : []
  )
  const fresh = sentEmails(
    messages.filter((m) => m.status === 'sent'),
    report,
    now
  )
  const withResults = new Set(
    report.map((r) => r.groupings.campaign_message_id)
  )
  const sent = new Map(history.sent.map((e) => [e.id, e]))
  for (const email of fresh) {
    const old = sent.get(email.id)
    if (!old) sent.set(email.id, email)
    else if (withResults.has(email.id))
      sent.set(email.id, {
        ...old,
        collecting: email.collecting,
        recipients: email.recipients,
        opens: email.opens,
        clicks: email.clicks,
        orders: email.orders,
        revenue: email.revenue,
        revenuePerRecipient: email.revenuePerRecipient,
        openRate: email.openRate,
        clickRate: email.clickRate,
        unsubscribeRate: email.unsubscribeRate
      })
  }
  const status = new Map(rows.map((r) => [r.message_id, r]))
  const nowScheduled = new Map(
    scheduledEmails(messages, [], history.timezone, now).map((e) => {
      const row = status.get(e.id)
      return [e.id, { ...e, name: row?.campaign_name ?? row?.name ?? null }]
    })
  )
  const scheduled = history.scheduled
    .filter((e) => {
      const row = status.get(e.id)
      return row ? row.status === 'scheduled' : !allScheduled
    })
    .map((e) => {
      const moved = nowScheduled.get(e.id)
      return moved
        ? {
            ...e,
            name: moved.name ?? e.name,
            subject: moved.subject ?? e.subject,
            sendAt: moved.sendAt,
            date: moved.date
          }
        : e
    })
  const known = new Set(scheduled.map((e) => e.id))
  for (const email of nowScheduled.values())
    if (!known.has(email.id)) scheduled.push(email)
  const merged = {
    ...history,
    sent: [...sent.values()]
      .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
      .slice(0, history.window.sentCap),
    scheduled: scheduled
      .sort((a, b) => Date.parse(a.sendAt) - Date.parse(b.sendAt))
      .slice(0, 300)
  }
  const checked = historySnapshot.safeParse(merged)
  return checked.success ? checked.data : history
}
