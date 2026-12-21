import 'server-only'
import type { Json } from '@/lib/supabase/database.types'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { liveSource } from '@/features/klaviyo/push/live'
import { readDraft } from '@/lib/providers/klaviyo/drafts'
import { buildDeliveryPreflight } from './delivery-preflight'
import {
  deliveryJobSchema,
  deliveryRpc,
  type DeliveryDb
} from './delivery-store'
/** Durable intent precedes any write. A timeout switches to read-only reconciliation. */
export async function runBuildDelivery(
  db: DeliveryDb,
  id: string | null,
  deps: {
    connect?: ReturnType<typeof liveSource>['client']
    preflight?: typeof buildDeliveryPreflight
    enabled?: () => boolean
  } = {}
) {
  const claim = await deliveryRpc(db)('claim_build_delivery', {
    target: id ?? undefined
  })
  if (claim.error || !claim.data) return false
  const job = deliveryJobSchema.parse(claim.data)
  let started = job.started
  const save = async (patch: Record<string, unknown>) => {
    const r = await deliveryRpc(db)('save_build_delivery', {
      target: job.id,
      lease: job.lease_token!,
      patch: patch as Json
    })
    if (r.error) throw new Error('Delivery lease changed.')
  }
  try {
    const client = await (deps.connect ?? liveSource(db).client)(job.tenant_id)
    if (!client) throw new Error('Reconnect Klaviyo to check this campaign.')
    const remote = await readDraft(client, job.message_id)
    if (!remote || remote.campaignId !== job.campaign_id)
      throw new Error('The campaign identity changed in Klaviyo.')
    const confirmed =
      job.intent === 'schedule'
        ? remote.status === 'scheduled' &&
          Date.parse(remote.sendTime ?? '') === Date.parse(job.send_at)
        : remote.status === 'draft'
    if (confirmed) {
      await save({
        state: job.intent === 'schedule' ? 'scheduled' : 'ready',
        progress:
          job.intent === 'schedule'
            ? 'Scheduled in Klaviyo'
            : 'Returned to draft in Klaviyo',
        release: true
      })
      return true
    }
    if (started) {
      const checks = job.checks + 1
      await save({
        state: checks >= 6 ? 'unknown' : 'checking',
        checks,
        progress: 'Checking the previous provider request without repeating it',
        error:
          checks >= 6
            ? 'Klaviyo has not confirmed the requested state. Check the campaign before continuing.'
            : null,
        available_at: new Date(Date.now() + 5000).toISOString(),
        release: true
      })
      return true
    }
    if (!(deps.enabled ?? draftCreationEnabled)())
      throw new Error(
        'Klaviyo campaign changes are disabled by the server write lock.'
      )
    if (job.intent === 'schedule') {
      if (remote.status !== 'draft' || !client.scheduleMessage)
        throw new Error('Only a current provider draft can be scheduled.')
      await (deps.preflight ?? buildDeliveryPreflight)(db, job, client)
    } else if (remote.status !== 'scheduled' || !client.revertCampaign)
      throw new Error(
        'This campaign cannot be returned to draft while sending, sent or changed.'
      )
    await save({
      started: true,
      state: 'checking',
      progress:
        job.intent === 'schedule'
          ? 'Submitting the saved future schedule'
          : 'Requesting pullback in Klaviyo'
    })
    started = true
    if (job.intent === 'schedule')
      await client.scheduleMessage!(job.message_id, job.send_at)
    else await client.revertCampaign!(job.campaign_id)
    await save({
      state: 'checking',
      progress: 'Waiting for provider confirmation',
      available_at: new Date(Date.now() + 5000).toISOString(),
      release: true
    })
  } catch (e) {
    await save({
      state: started ? 'unknown' : 'blocked',
      error:
        e instanceof Error ? e.message : 'Campaign delivery could not finish.',
      progress: started
        ? 'Provider state needs a check'
        : 'Your draft is saved for review',
      release: true
    }).catch(() => undefined)
  }
  return true
}
