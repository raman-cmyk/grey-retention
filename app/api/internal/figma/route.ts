import { acceptAgentPlan } from '@/features/figma-design/agent-plan'
import { storeNativeArtwork } from '@/features/figma-design/artwork-storage'
import { NextResponse, type NextRequest, after } from 'next/server'
import { figmaWorkerAccess } from '@/features/figma-design/runtime'
import { createServiceClient } from '@/lib/supabase/service'
import {
  acceptNativeDesign,
  claimNativeDesign
} from '@/features/figma-design/service'
import { figmaRpc } from '@/features/figma-design/jobs'
import { runEmailBuilds } from '@/features/email-build/worker'
import { draftPusherFor } from '@/features/klaviyo-push/live'
import { runGrosTurn } from '@/features/gros/worker'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
import { z } from 'zod'
import { checkClaudeDesignConnection } from '@/lib/providers/anthropic'
export const maxDuration = 300
const headers = { 'Cache-Control': 'no-store' }
export async function GET(request: NextRequest) {
  const db = createServiceClient()
  let denied: number | null
  try {
    denied = await figmaWorkerAccess(request.headers.get('authorization'), db)
  } catch {
    denied = 503
  }
  if (denied)
    return NextResponse.json(
      { error: denied === 401 ? 'Unauthorized' : 'Figma backend disabled' },
      { status: denied, headers }
    )
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers }
    )
  if (request.nextUrl.searchParams.get('check') === 'claude')
    return NextResponse.json(await checkClaudeDesignConnection(), { headers })
  try {
    const wanted = z
      .uuid()
      .optional()
      .parse(request.nextUrl.searchParams.get('job') ?? undefined)
    return NextResponse.json(
      { job: await claimNativeDesign(db, wanted) },
      { headers }
    )
  } catch {
    return NextResponse.json(
      { error: 'Figma queue unavailable' },
      { status: 503, headers }
    )
  }
}
export async function POST(request: NextRequest) {
  const db = createServiceClient()
  let denied: number | null
  try {
    denied = await figmaWorkerAccess(request.headers.get('authorization'), db)
  } catch {
    denied = 503
  }
  if (denied)
    return NextResponse.json(
      { error: denied === 401 ? 'Unauthorized' : 'Figma backend disabled' },
      { status: denied, headers }
    )
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers }
    )
  const body = await request.text()
  if (Buffer.byteLength(body) > 3800000)
    return NextResponse.json(
      { error: 'Native result too large' },
      { status: 413, headers }
    )
  try {
    const input = JSON.parse(body)
    if (input.agentPlan) {
      z.object({ agentPlan: z.unknown() }).strict().parse(input)
      return NextResponse.json(
        { job: await acceptAgentPlan(db, input.agentPlan) },
        { headers }
      )
    }
    if (input.artifact) {
      z.object({ artifact: z.unknown() }).strict().parse(input)
      return NextResponse.json(await storeNativeArtwork(db, input.artifact), {
        headers
      })
    }
    if (input.prepareCampaign) {
      const request = z
        .object({ prepareCampaign: z.uuid() })
        .strict()
        .parse(input)
      await runReferenceCampaign(db, request.prepareCampaign)
      return NextResponse.json({ prepared: true }, { headers })
    }
    if (input.heartbeat) {
      const parsed = await import('zod')
      const x = parsed.z
        .object({
          job: parsed.z.uuid(),
          lease: parsed.z.uuid(),
          heartbeat: parsed.z.literal(true)
        })
        .strict()
        .parse(input)
      const done = await figmaRpc(db)('heartbeat_figma_design', {
        job: x.job,
        lease: x.lease
      })
      return NextResponse.json(
        { extended: done.data === true },
        { status: done.error ? 409 : 200, headers }
      )
    }
    const result = await acceptNativeDesign(db, input)
    if (input.outcome === 'ready' && !result.alreadyRecorded)
      after(async () => {
        try {
          if (result.job.consumer_kind === 'email_build')
            await runEmailBuilds(db, {
              build: result.job.consumer_id,
              deadline: Date.now() + 90000,
              pusher: draftPusherFor(db)
            })
          if (result.job.consumer_kind === 'chat')
            await runGrosTurn(db, result.job.consumer_id)
        } catch {
          /* The existing durable consumer remains available to its normal sweep. */
        }
      })
    return NextResponse.json({ recorded: true }, { headers })
  } catch {
    return NextResponse.json(
      {
        error:
          'Native result not accepted; reconcile the saved job before retrying.'
      },
      { status: 409, headers }
    )
  }
}
