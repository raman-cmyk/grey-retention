import 'server-only'
import { campaignTable } from '@/features/email-replica/campaign-store'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { campaignGone, readDraft } from '@/lib/providers/klaviyo/drafts'
import type { MessageStatus } from '@/lib/providers/klaviyo/history'
import { deliveryDb } from './delivery-store'
import { removalDb, type RemovalDb } from './removal-store'

type Candidate = {
  card: string
  kind: 'reference' | 'build' | 'provider'
  campaign: string
  message: string
  /** The owner asked to delete it, and Klaviyo has not confirmed it yet. */
  asked: boolean
}

/** Each costs one or two reads; the rest wait for the next pull. */
const most = 8

/**
 * KLV-DEL-001: a campaign deleted in Klaviyo is deleted here too, whether
 * the owner asked GROS to delete it or not. Only Klaviyo's own answer that
 * both the message and its campaign do not exist counts. A failed read
 * throws and changes nothing: that campaign may still send. One the owner
 * asked to delete is also done when Klaviyo has it as a draft or cancelled.
 * Reads Klaviyo only. Returns how many were settled.
 */
export async function checkKlaviyoDeletions(
  db: RemovalDb,
  client: KlaviyoClient,
  tenantId: string,
  options: {
    /** Only this card. */
    card?: string
    /** What a pull just saw in Klaviyo, by message. */
    listed?: ReadonlyMap<string, MessageStatus>
    more?: () => boolean
  } = {}
) {
  const [removals, references, builds] = await Promise.all([
    removalDb(db)
      .from('campaign_list_removals')
      .select('card_id,kind,state,provider_campaign_id,message_id')
      .eq('tenant_id', tenantId)
      .in('state', ['blocked', 'removed']),
    campaignTable(db)
      .select('id,checkpoint,send_at')
      .eq('tenant_id', tenantId)
      .in('state', ['scheduled', 'unknown'])
      .is('checkpoint->journeyFlow', null)
      .order('updated_at', { ascending: false })
      .limit(100),
    deliveryDb(db)
      .from('build_delivery_jobs')
      .select('build_id,campaign_id,message_id,state,intent,send_at')
      .eq('tenant_id', tenantId)
      .in('state', ['scheduled', 'unknown', 'blocked'])
      .order('updated_at', { ascending: false })
      .limit(100)
  ])
  const failed = [removals, references, builds].find((r) => r.error)
  if (failed?.error) throw failed.error
  const waiting = (removals.data ?? []).filter((r) => r.state === 'blocked')
  const blocked = new Set(waiting.map((r) => r.card_id))
  const removed = new Set(
    (removals.data ?? [])
      .filter((r) => r.state === 'removed')
      .map((r) => r.card_id)
  )
  // One that went out is not asked about again on every pull.
  const open = (id: string, sendAt: string | null) =>
    !removed.has(id) &&
    (blocked.has(id) ||
      (!!sendAt && Date.parse(sendAt) > Date.now() - 86_400_000))
  const candidates: Candidate[] = []
  for (const c of references.data ?? []) {
    const delivery = c.checkpoint.delivery as
      { campaignId?: unknown; messageId?: unknown } | undefined
    if (
      open(c.id, c.send_at) &&
      typeof delivery?.campaignId === 'string' &&
      typeof delivery.messageId === 'string'
    )
      candidates.push({
        card: c.id,
        kind: 'reference',
        campaign: delivery.campaignId,
        message: delivery.messageId,
        asked: blocked.has(c.id)
      })
  }
  for (const j of builds.data ?? [])
    if (
      open(j.build_id, j.send_at) &&
      (j.state !== 'blocked' || j.intent === 'pullback')
    )
      candidates.push({
        card: j.build_id,
        kind: 'build',
        campaign: j.campaign_id,
        message: j.message_id,
        asked: blocked.has(j.build_id)
      })
  for (const r of waiting)
    // GROS's own campaign is settled as itself, which also frees its day.
    if (
      r.kind === 'provider' &&
      r.provider_campaign_id &&
      r.message_id &&
      !candidates.some((c) => c.card === r.card_id)
    )
      candidates.push({
        card: r.card_id,
        kind: 'provider',
        campaign: r.provider_campaign_id,
        message: r.message_id,
        asked: true
      })
  const due = candidates
    .filter((c) => {
      if (options.card) return c.card === options.card
      const seen = options.listed?.get(c.message)
      // Klaviyo listed it a moment ago: not deleted.
      return !seen || (c.asked && (seen === 'draft' || seen === 'cancelled'))
    })
    // What the owner is waiting for comes first.
    .sort((a, b) => Number(b.asked) - Number(a.asked))
    .slice(0, most)
  let settled = 0
  for (const c of due) {
    if (options.more && !options.more()) break
    let gone = false
    let stopped = false
    try {
      const remote = await readDraft(client, c.message)
      gone = !remote && (await campaignGone(client, c.campaign))
      stopped =
        c.asked &&
        remote?.campaignId === c.campaign &&
        (remote.status === 'draft' || remote.status === 'cancelled')
    } catch (error) {
      // An odd answer about one campaign says nothing about the others. A
      // refused key, a missing scope or Klaviyo's pace stops them all.
      if (
        error instanceof KlaviyoError &&
        (error.kind === 'rejected' || error.kind === 'invalid_response')
      )
        continue
      if (settled) return settled
      throw error
    }
    if (!gone && !stopped) continue
    const done = await removalDb(db).rpc('settle_klaviyo_removal', {
      p_tenant: tenantId,
      p_card: c.card,
      p_kind: c.kind,
      p_campaign: c.campaign,
      p_gone: gone
    })
    if (done.error) throw done.error
    if (done.data) settled += 1
  }
  return settled
}
