'use server'

import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { segmentSize } from '@/features/audiences/bill-check'
import { insightsDb } from '@/features/audiences/insights-db'
import { storedInsights } from '@/features/audiences/stored'
import {
  klaviyoMode,
  revisionOk
} from '@/features/klaviyo/connections/live-klaviyo'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { KlaviyoError, klaviyoClient } from '@/lib/providers/klaviyo/client'
import { segmentCheckPath } from '@/lib/providers/klaviyo/savings'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export type SuppressResult =
  { ok: true; people: number } | { ok: false; message: string }

const refused = (message: string): SuppressResult => ({ ok: false, message })

const confirmed = z.object({ people: z.number().int().positive().max(1e9) })

/**
 * AUD-HOME-002: suppresses the current members of GROS's never-engages
 * segment in the owner's Klaviyo, after he confirms on Home. The only
 * input is the number of profiles he saw and confirmed. The segment is the
 * one GROS stored for this workspace, read again in Klaviyo right before:
 * its exact name, GROS's own rules, done counting and exactly the
 * confirmed number of people; anything else is refused with what changed.
 * Owner only, live Klaviyo only, and refused by the write lock like every
 * write.
 */
export async function suppressUnengaged(
  input: unknown
): Promise<SuppressResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return refused('Only the workspace owner can suppress profiles.')
  const parsed = confirmed.safeParse(input)
  if (!parsed.success) return refused('Nothing was suppressed. Try again.')
  if (
    getServerEnvironment().ADAPTER_MODE !== 'real' ||
    klaviyoMode() !== 'live' ||
    !revisionOk()
  )
    return refused('Live Klaviyo is not switched on here. Nothing changed.')

  try {
    const member = await createClient()
    if (!member) return refused('Klaviyo could not be reached. Try again.')
    const connection = await member
      .from('workspace_connections')
      .select('mode,status')
      .eq('tenant_id', context.tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
    if (
      connection.error ||
      connection.data?.mode !== 'live' ||
      connection.data.status !== 'connected'
    )
      return refused('Connect live Klaviyo first.')
    const row = await insightsDb(member)
      .from('customer_insights')
      .select('insights')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    const segmentId = storedInsights(row.data?.insights)?.bill?.segment?.id
    if (row.error || !segmentId)
      return refused('GROS has not found these profiles yet. Try again later.')

    const service = createServiceClient()
    const key = await service?.rpc('klaviyo_api_key', { t: context.tenantId })
    if (!key?.data || key.error)
      return refused('Your Klaviyo key could not be read. Reconnect Klaviyo.')
    const client = klaviyoClient(key.data, { maxWaits: 1, timeoutMs: 10_000 })

    const now = segmentSize(
      (
        (await client.get(segmentCheckPath(segmentId), 'segments:read')) as {
          data?: unknown
        }
      )?.data
    )
    if (!now)
      return refused(
        'The GROS segment is gone from Klaviyo. GROS builds it again at its next check.'
      )
    if (now.people === null)
      return refused('Klaviyo is still counting this segment. Try again soon.')
    if (now.changed)
      return refused(
        'Someone changed the rules of the GROS segment in Klaviyo. Nothing was suppressed.'
      )
    if (now.people === 0)
      return refused('Nobody is in the segment now. Nothing to suppress.')
    if (now.people !== parsed.data.people)
      return refused(
        `Klaviyo now counts ${now.people.toLocaleString('en-US')} profiles, not ${parsed.data.people.toLocaleString('en-US')}. Reload the page and review again. Nothing was suppressed.`
      )

    await client.suppressSavingsSegment!(now.id)
    logger.info('Unengaged profiles suppressed', {
      tenantId: context.tenantId,
      userId: context.userId,
      segmentId: now.id,
      people: now.people
    })
    return { ok: true, people: now.people }
  } catch (error) {
    if (error instanceof KlaviyoError) {
      logger.warn('Suppression refused', {
        kind: error.kind,
        endpoint: error.details.endpoint
      })
      if (error.kind === 'missing_scope')
        return refused(
          'Your Klaviyo key needs write access to Profiles and Subscriptions. Update the key in Klaviyo, then try again.'
        )
      if (error.kind === 'write_locked')
        return refused('Writing to Klaviyo is switched off for GROS right now.')
      if (error.kind === 'bad_key')
        return refused('Your Klaviyo key stopped working. Reconnect Klaviyo.')
      if (error.kind === 'rate_limited')
        return refused(
          'Klaviyo asked GROS to slow down. Try again in a minute.'
        )
      if (error.kind === 'unavailable')
        return refused(
          'Klaviyo did not answer in time. It may have started anyway; trying again is safe.'
        )
    }
    return refused('Klaviyo did not accept the request. Nothing changed.')
  }
}
