'use server'

import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { logger } from '@/lib/logger'
import { pullCampaignsNow } from './live'

export type CampaignSyncAnswer = {
  state: 'pulled' | 'fresh' | 'busy' | 'off' | 'failed'
  /** Campaigns new or changed since the last pull (refresh when above 0). */
  changed: number
  pulledAt: string | null
  /** A short code when Klaviyo refused something (shown on hover). */
  reason?: string
}

const request = z.strictObject({ force: z.boolean() })

/**
 * KLV-MIRROR: pulls the signed-in member's own workspace campaigns from
 * Klaviyo (read only). Opening Campaigns asks with `force: false` (pulls
 * when the last pull is over 2 minutes old); "Sync now" with `force: true`.
 * The workspace comes from the session, never from the browser.
 */
export async function syncKlaviyoCampaigns(
  input: unknown
): Promise<CampaignSyncAnswer> {
  const parsed = request.safeParse(input)
  const context = await resolveRequestContext('client')
  if (!parsed.success || !context || context.kind !== 'client')
    return { state: 'off', changed: 0, pulledAt: null }
  const db = createServiceClient()
  if (!db) return { state: 'off', changed: 0, pulledAt: null }
  try {
    const outcome = await pullCampaignsNow(
      db,
      context.tenantId,
      parsed.data.force
    )
    const reason =
      outcome.state === 'failed' || outcome.state === 'off'
        ? outcome.reason
        : outcome.state === 'pulled'
          ? outcome.refused
          : undefined
    return {
      state: outcome.state,
      ...(reason ? { reason } : {}),
      changed: outcome.state === 'pulled' ? outcome.changed : 0,
      pulledAt:
        outcome.state === 'pulled' || outcome.state === 'fresh'
          ? outcome.pulledAt
          : null
    }
  } catch (error) {
    const code = String(
      (error as { code?: unknown })?.code ?? 'mirror_action_error'
    ).slice(0, 40)
    logger.warn('Klaviyo campaign sync could not run', { code })
    return { state: 'failed', changed: 0, pulledAt: null, reason: code }
  }
}
