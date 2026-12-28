import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import {
  readKlaviyoDesign,
  type KlaviyoDesign
} from '@/features/campaign-workspace/klaviyo-design'
import { resultsSourceFor } from '@/features/results/live'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 30

const messageIdSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/)
/** The owner waits for each of the two Klaviyo reads this long at most. */
const callMs = 8_000

/**
 * The design of a campaign message in the signed-in member's own Klaviyo
 * account. The workspace and its key come from the session, so an id of
 * another account finds nothing.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ messageId: string }> }
) {
  const reply = (body: KlaviyoDesign | { error: string }, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'cache-control': 'private, no-store' }
    })
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  const id = messageIdSchema.safeParse((await params).messageId)
  if (!id.success) return reply({ error: 'Unknown campaign.' }, 400)
  const db = createServiceClient()
  if (!db) return reply({ state: 'failed', reason: 'unavailable' })
  try {
    const source = await resultsSourceFor(
      db,
      context.tenantId,
      process.env,
      callMs
    )
    if (source.kind !== 'live')
      return reply({ state: 'failed', reason: 'not_connected' })
    return reply(await readKlaviyoDesign(source.client, id.data))
  } catch (error) {
    logger.warn('Klaviyo campaign design not read', {
      code: String(
        (error as { code?: unknown })?.code ?? 'campaign_design_error'
      ).slice(0, 40)
    })
    return reply({ state: 'failed', reason: 'unavailable' })
  }
}
