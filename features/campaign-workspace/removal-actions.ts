'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { autopilotLooksAgain } from '@/features/autopilot/store'
import { runFixtureJobs } from '@/features/integrations/worker'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { liveSource } from '@/features/klaviyo-push/live'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
import { campaignPageData } from './data'
import { continueBuildDelivery } from './delivery-runner'
import { deliveryDb } from './delivery-store'
import { checkKlaviyoDeletions } from './removal-check'
import {
  deletedInKlaviyo,
  removalDb,
  type RemovalDb,
  type RemovalRow
} from './removal-store'
import { checkProviderRemoval } from './removal-worker'

const removalRequest = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('delete'),
    id: z.string().min(1).max(120),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    confirmed: z.literal(true)
  }),
  z.strictObject({ op: z.literal('read'), id: z.string().min(1).max(120) }),
  z.strictObject({ op: z.literal('seen'), id: z.string().min(1).max(120) })
])

const readRemoval = (db: RemovalDb, tenant: string, id: string) =>
  removalDb(db)
    .from('campaign_list_removals')
    .select('*')
    .eq('tenant_id', tenant)
    .eq('card_id', id)
    .maybeSingle()

function continueRemoval(row: RemovalRow) {
  if (row.state !== 'pending') return
  after(async () => {
    const db = createServiceClient()
    if (!db) return
    if (row.kind === 'reference') await runReferenceCampaign(db, row.card_id)
    else if (row.kind === 'campaign') await runFixtureJobs(db, row.tenant_id)
    else if (row.kind === 'build') {
      const job = await deliveryDb(db)
        .from('build_delivery_jobs')
        .select('id')
        .eq('tenant_id', row.tenant_id)
        .eq('build_id', row.card_id)
        .maybeSingle()
      if (job.data) await continueBuildDelivery(db, job.data.id)
    } else if (row.kind === 'provider') {
      for (let i = 0; i < 5; i++) {
        const latest = await readRemoval(db, row.tenant_id, row.card_id)
        if (!latest.data || latest.data.state !== 'pending') break
        await checkProviderRemoval(db, latest.data)
        if (i < 4) await new Promise((resolve) => setTimeout(resolve, 3000))
      }
    }
  })
}

type RemovalAnswer = {
  state: RemovalRow['state']
  error?: string
  /** Klaviyo no longer had the campaign, so it was deleted here too. */
  gone?: true
}
const answer = (row: RemovalRow): RemovalAnswer =>
  row.state === 'removed'
    ? {
        state: row.state,
        ...(row.error === deletedInKlaviyo ? { gone: true } : {})
      }
    : { state: row.state, ...(row.error ? { error: row.error } : {}) }

/** A removal Klaviyo did not confirm: ask Klaviyo again, reading only. */
async function recheckBlocked(db: RemovalDb, row: RemovalRow) {
  const service = createServiceClient()
  if (!service) return row
  try {
    const client = await liveSource(service).client(row.tenant_id)
    if (!client) return row
    await checkKlaviyoDeletions(service, client, row.tenant_id, {
      card: row.card_id
    })
    return (await readRemoval(db, row.tenant_id, row.card_id)).data ?? row
  } catch {
    return row
  }
}

export async function campaignRemovalAction(
  input: unknown
): Promise<RemovalAnswer | { error: string }> {
  const parsed = removalRequest.safeParse(input)
  if (!parsed.success)
    return { error: 'Review the campaign before deleting it.' }
  const request = parsed.data
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client' || context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can delete campaigns.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to your configured workspace.' }
  const existing = await readRemoval(db, context.tenantId, request.id)
  if (existing.error)
    return { error: 'Campaign deletion could not be checked. Try again.' }
  if (request.op === 'seen') {
    const service = createServiceClient()
    const seen = service
      ? await removalDb(service)
          .from('campaign_list_removals')
          .update({ error: null })
          .eq('tenant_id', context.tenantId)
          .eq('card_id', request.id)
          .eq('state', 'removed')
          .eq('error', deletedInKlaviyo)
      : null
    if (!seen || seen.error) return { error: 'Try again.' }
    revalidatePath('/plan')
    return { state: 'removed' }
  }
  if (existing.data) {
    if (existing.data.state === 'blocked') {
      const checked = await recheckBlocked(db, existing.data)
      if (checked.state === 'removed') revalidatePath('/plan')
      return answer(checked)
    }
    if (
      request.op === 'read' &&
      existing.data.state === 'pending' &&
      existing.data.kind === 'provider'
    ) {
      const service = createServiceClient()
      if (service) {
        await checkProviderRemoval(service, existing.data)
        const updated = await readRemoval(db, context.tenantId, request.id)
        if (updated.data)
          return answer(
            updated.data.state === 'blocked'
              ? await recheckBlocked(db, updated.data)
              : updated.data
          )
      }
    }
    if (request.op === 'delete' || existing.data.kind === 'reference')
      continueRemoval(existing.data)
    return answer(existing.data)
  }
  if (request.op === 'read')
    return { error: 'This deletion could not be found.' }

  const { cards } = await campaignPageData(context, request.month)
  const card = cards.find(({ id }) => id === request.id)
  if (!card?.removal || card.state === 'sent')
    return {
      error: 'This campaign cannot be deleted. Refresh its delivery status.'
    }
  const result = await removalDb(db).rpc('remove_campaign_list_item', {
    t: context.tenantId,
    card: card.id,
    source_kind: card.removal.kind,
    provider: card.klaviyoCampaignId,
    message: card.removal.message
  })
  if (result.error || !result.data)
    return {
      error:
        'The campaign changed or needs a delivery check before it can be deleted.'
    }
  if (result.data === 'pending') {
    const queued = await readRemoval(db, context.tenantId, card.id)
    if (queued.data) continueRemoval(queued.data)
  }
  await autopilotLooksAgain(db, context.tenantId)
  revalidatePath('/plan')
  return { state: result.data }
}
