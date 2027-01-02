import { BodyTooLarge, readBounded } from '@/lib/providers/bounded-read'
import { after, NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { autopilotLooksAgain } from '@/features/autopilot/store'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { runEmailBuilds } from '@/features/email-build/worker'
import { draftPusherFor } from '@/features/klaviyo-push/live'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
import {
  campaignSetupRequest,
  SetupFailure
} from '@/features/campaign-workspace/setup-service'
export const runtime = 'nodejs'
export const maxDuration = 300
export async function POST(request: NextRequest) {
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'cache-control': 'no-store' }
    })
  if (!sameGrosOrigin(request))
    return reply({ error: 'Request origin is unavailable.' }, 403)
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  if (context.tenantRole !== 'owner')
    return reply(
      { error: 'Only the workspace owner manages campaign setups.' },
      403
    )
  let body: string
  try {
    body = await readBounded(
      new Response(request.body, { headers: request.headers }),
      24000
    )
  } catch (e) {
    return reply(
      {
        error:
          e instanceof BodyTooLarge
            ? 'This setup is too large.'
            : 'The request could not be read.'
      },
      e instanceof BodyTooLarge ? 413 : 400
    )
  }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return reply({ error: 'Sign in to your configured workspace.' }, 401)
  try {
    const raw: unknown = JSON.parse(body)
    const result = await campaignSetupRequest(raw, context, db, {
      service: createServiceClient,
      kick: (jobs) =>
        after(async () => {
          const service = createServiceClient()
          if (!service) return
          const deadline = Date.now() + 280000
          // Persisted jobs are also picked up by the scheduled sweep. No detached in-memory queue.
          for (const job of jobs) {
            if (Date.now() + 65000 > deadline) break
            try {
              if (job.kind === 'reference')
                await runReferenceCampaign(service, job.id)
              else
                await runEmailBuilds(service, {
                  build: job.id,
                  deadline,
                  pusher: draftPusherFor(service, { deadline })
                })
            } catch {
              /* The existing worker retains its lease/checkpoint for the scheduled sweep. */
            }
          }
        })
    })
    if (
      raw &&
      typeof raw === 'object' &&
      'op' in raw &&
      ['save', 'build', 'archive', 'exportSms', 'checkSmsExport'].includes(
        String(raw.op)
      )
    )
      revalidatePath('/plan')
    if ((raw as { op?: string } | null)?.op === 'build')
      await autopilotLooksAgain(db, context.tenantId)
    return reply(result)
  } catch (e) {
    if (e instanceof SetupFailure)
      return reply(
        { error: e.message, ...(e.need ? { need: e.need } : {}) },
        e.status
      )
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return reply({ error: 'Check the campaign setup fields.' }, 400)
    // Never expose database/provider messages or user data in errors.
    return reply(
      {
        error:
          'Campaign setup could not finish. Reopen your saved draft and try again.'
      },
      503
    )
  }
}
