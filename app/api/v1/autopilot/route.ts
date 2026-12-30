import { after, NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { runAutopilot } from '@/features/autopilot/runner'
import {
  AutopilotFailure,
  autopilotRequestService
} from '@/features/autopilot/service'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { BodyTooLarge, readBounded } from '@/lib/providers/bounded-read'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'
export const maxDuration = 300

/** AUTOPILOT-001: the Autopilot chat on Home, for the owner. */
export async function POST(request: NextRequest) {
  const started = Date.now()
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
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return reply({ error: 'Sign in to your configured workspace.' }, 401)
  try {
    const raw: unknown = JSON.parse(
      await readBounded(
        new Response(request.body, { headers: request.headers }),
        4000
      )
    )
    const result = await autopilotRequestService(raw, context, db, () =>
      after(async () => {
        const service = createServiceClient()
        if (service)
          // The scheduled sweep carries on with what does not fit.
          await runAutopilot(service, {
            tenant: context.tenantId,
            deadline: started + 280_000
          }).catch(() => undefined)
      })
    )
    if ((raw as { op?: string }).op !== 'read') revalidatePath('/plan')
    return reply(result)
  } catch (e) {
    if (e instanceof AutopilotFailure)
      return reply({ error: e.message }, e.status)
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return reply({ error: 'Check your answer.' }, 400)
    if (e instanceof BodyTooLarge)
      return reply({ error: 'This answer is too long.' }, 413)
    return reply({ error: 'Autopilot could not be read. Try again.' }, 503)
  }
}
