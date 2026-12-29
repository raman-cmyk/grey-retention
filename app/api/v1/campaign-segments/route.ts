import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import {
  segmentCall,
  segmentProblem,
  SegmentProblem
} from '@/features/segments/service'
import { logger } from '@/lib/logger'
import { BodyTooLarge, readBounded } from '@/lib/providers/bounded-read'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 60

/** SEG-DESCRIBE-001: a segment from the owner's own words. */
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
    return reply({ error: 'Only the workspace owner can make segments.' }, 403)
  const db = createServiceClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return reply({ error: 'Sign in to your configured workspace.' }, 401)
  try {
    const body: unknown = JSON.parse(
      await readBounded(
        new Response(request.body, { headers: request.headers }),
        20_000
      )
    )
    return reply(await segmentCall(body, context, db))
  } catch (error) {
    if (error instanceof BodyTooLarge)
      return reply({ error: 'This request is too large.' }, 413)
    if (error instanceof SyntaxError || error instanceof z.ZodError)
      return reply({ error: 'Describe the people in a few words.' }, 400)
    if (!(error instanceof SegmentProblem))
      logger.warn('Segment not made', {
        code: String(
          (error as { kind?: unknown })?.kind ?? 'segment_error'
        ).slice(0, 40)
      })
    return reply({ error: segmentProblem(error) }, 400)
  }
}
