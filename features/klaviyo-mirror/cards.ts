import { localDateTime } from '@/lib/local-time'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { MirrorCampaign } from './merge'

const day = 86_400_000
/** A Klaviyo draft with no send day shows while it is this recent. */
export const undatedDraftDays = 30

const wizard = (campaignId: string | null) =>
  campaignId
    ? `https://www.klaviyo.com/campaign/${encodeURIComponent(campaignId)}/wizard`
    : 'https://www.klaviyo.com/campaigns'

/**
 * KLV-MIRROR: calendar cards for campaigns that live only in Klaviyo and
 * are not sent or scheduled (those come with the history): drafts the
 * owner made in Klaviyo, a send in progress, and cancelled sends. A GROS
 * email already on the calendar (`known` Klaviyo campaign ids) is never
 * shown twice; an archived campaign or another channel (SMS) is left out.
 */
export function klaviyoOnlyCards(
  rows: MirrorCampaign[],
  options: {
    month: string
    timezone: string
    today: string
    known: ReadonlySet<string>
    now?: number
  }
): CampaignCard[] {
  const now = options.now ?? Date.now()
  const cards: CampaignCard[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (row.archived) continue
    if (row.channel && row.channel !== 'email') continue
    if (row.campaign_id) {
      if (options.known.has(row.campaign_id) || seen.has(row.campaign_id))
        continue
      seen.add(row.campaign_id)
    }
    const local = row.send_at
      ? localDateTime(
          row.send_at,
          row.strategy === 'local' ? 'UTC' : options.timezone
        )
      : null
    const date = local?.slice(0, 10) ?? null
    const inMonth = date?.slice(0, 7) === options.month
    if (row.status === 'draft') {
      const recent =
        !!row.created_in_klaviyo &&
        now - Date.parse(row.created_in_klaviyo) <= undatedDraftDays * day
      // A dated draft on its own month; an undated recent one on this month.
      if (
        date
          ? !inMonth
          : !(recent && options.month === options.today.slice(0, 7))
      )
        continue
    } else if (!inMonth) continue
    const title =
      row.campaign_name ?? row.name ?? row.subject ?? 'Klaviyo campaign'
    const base = {
      id: `klaviyo-${row.status}-${row.message_id}`,
      title,
      channel: 'email_design' as const,
      formatUnknown: true,
      date,
      time: local?.slice(11, 16) ?? null,
      subject: row.subject,
      previewText: row.preview ?? undefined,
      html: null,
      text: null,
      href: wizard(row.campaign_id),
      klaviyoCampaignId: row.campaign_id ?? undefined,
      klaviyoMessageId: row.message_id
    }
    if (row.status === 'sending')
      cards.push({ ...base, state: 'scheduled', statusLabel: 'Sending now' })
    else if (row.status === 'draft')
      cards.push({
        ...base,
        state: 'draft',
        statusLabel: 'Draft in Klaviyo',
        klaviyoStatus: 'draft'
      })
    else if (row.status === 'cancelled')
      cards.push({
        ...base,
        state: 'draft',
        statusLabel: 'Cancelled in Klaviyo',
        klaviyoStatus: 'cancelled'
      })
  }
  return cards
}
