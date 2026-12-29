import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import {
  reuseCampaign,
  reuseProblem,
  sentTo
} from '@/features/campaign-workspace/reuse-service'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { resultsSourceFor } from '@/features/results/live'
import { logger } from '@/lib/logger'
import { BodyTooLarge, readBounded } from '@/lib/providers/bounded-read'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 120

/** Who a sent campaign went to, so the same segment is already chosen. */
export async function GET(request: NextRequest) {
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'cache-control': 'private, no-store' }
    })
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  const db = createServiceClient()
  const campaign = request.nextUrl.searchParams.get('campaign') ?? ''
  if (!db || !/^[A-Za-z0-9_-]{1,64}$/.test(campaign))
    return reply({ sentTo: null })
  try {
    const source = await resultsSourceFor(
      db,
      context.tenantId,
      process.env,
      8_000
    )
    return reply({
      sentTo:
        source.kind === 'live' ? await sentTo(source.client, campaign) : null
    })
  } catch {
    // He chooses the segment himself.
    return reply({ sentTo: null })
  }
}

/** Sends an earlier email again on a new day. The workspace comes from the session. */
export async function POST(request: NextRequest) {
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'cache-control': 'private, no-store' }
    })
  if (!sameGrosOrigin(request))
    return reply({ error: 'Request origin is unavailable.' }, 403)
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  if (context.tenantRole !== 'owner')
    return reply(
      { error: 'Only the workspace owner can schedule campaigns.' },
      403
    )
  const db = createServiceClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return reply({ error: 'Sign in to your configured workspace.' }, 401)
  try {
    const body: unknown = JSON.parse(
      await readBounded(
        new Response(request.body, { headers: request.headers }),
        2000
      )
    )
    return reply(await reuseCampaign(body, context, db))
  } catch (error) {
    logger.warn('Campaign not sent again', {
      code: String(
        (error as { kind?: unknown })?.kind ?? 'campaign_reuse_error'
      ).slice(0, 40)
    })
    if (error instanceof BodyTooLarge)
      return reply({ error: 'This request is too large.' }, 413)
    if (error instanceof SyntaxError)
      return reply({ error: 'Check the date, time and segment.' }, 400)
    return reply({ error: reuseProblem(error) }, 400)
  }
}
