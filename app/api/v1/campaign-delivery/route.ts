import { continueBuildDelivery } from '@/features/campaign-workspace/delivery-runner'
import { after, NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { readBounded, BodyTooLarge } from '@/lib/providers/bounded-read'
import { deliveryRequestService } from '@/features/campaign-workspace/delivery-service'
import { runBuildDelivery } from '@/features/campaign-workspace/delivery-worker'
import { runCampaignAutomation } from '@/features/campaign-workspace/automation'
import { autopilotLooksAgain } from '@/features/autopilot/store'
import { runAutopilot } from '@/features/autopilot/runner'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { runReferenceCampaign } from '@/features/email-replica/campaign-worker'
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
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return reply({ error: 'Sign in to continue.' }, 401)
  if (ctx.tenantRole !== 'owner')
    return reply({ error: 'Only the owner manages campaign delivery.' }, 403)
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return reply({ error: 'Sign in to your configured workspace.' }, 401)
  try {
    const raw = JSON.parse(
      await readBounded(
        new Response(request.body, { headers: request.headers }),
        2000
      )
    )
    const result = await deliveryRequestService(raw, ctx, db, {
      service: createServiceClient,
      kick: (id) =>
        after(async () => {
          const s = createServiceClient()
          if (s) {
            if (id) await continueBuildDelivery(s, id)
            else await runBuildDelivery(s, null)
          }
        }),
      automate: () =>
        after(async () => {
          const s = createServiceClient()
          if (!s) return
          const started = Date.now()
          await runCampaignAutomation(s, ctx.tenantId)
          const deadline = Date.now() + 100000
          const pulls = await campaignTable(s)
            .select('id')
            .eq('tenant_id', ctx.tenantId)
            .eq('actor_id', ctx.userId)
            .eq('state', 'pulling_back')
            .limit(10)
          for (const p of pulls.data ?? []) {
            if (Date.now() > deadline) break
            await runReferenceCampaign(s, p.id)
          }
          // Autopilot starts with the past campaigns while he reads its window.
          await runAutopilot(s, {
            tenant: ctx.tenantId,
            deadline: started + 280000
          }).catch(() => undefined)
        })
    })
    if (['schedule', 'pullback'].includes(raw?.op))
      await autopilotLooksAgain(db, ctx.tenantId)
    return reply(result)
  } catch (e) {
    return reply(
      {
        error:
          e instanceof z.ZodError || e instanceof SyntaxError
            ? 'Check the campaign delivery request.'
            : e instanceof BodyTooLarge
              ? 'This request is too large.'
              : e instanceof Error
                ? e.message
                : 'Campaign delivery could not finish.'
      },
      e instanceof BodyTooLarge ? 413 : 400
    )
  }
}
