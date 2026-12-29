import { after, NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { sameGrosOrigin } from '@/features/gros/request-origin'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { refreshCustomerInsights } from '@/features/audiences/insights-live'
import { createServiceClient } from '@/lib/supabase/service'
import { campaignOpportunities } from '@/features/campaign-workspace/opportunities'
export const runtime = 'nodejs'
export const maxDuration = 120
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
  const x = z
    .object({ refresh: z.boolean().default(false) })
    .strict()
    .safeParse(await request.json().catch(() => null))
  if (!x.success) return reply({ error: 'Invalid opportunity request.' }, 400)
  if (x.data.refresh) {
    if (ctx.tenantRole !== 'owner')
      return reply({ error: 'Only the owner refreshes customer data.' }, 403)
    const db = createServiceClient()
    if (!db)
      return reply(
        { error: 'Customer data cannot be refreshed right now.' },
        503
      )
    // Existing database lease, refresh interval, provider budgets and failure recording are retained.
    after(() => refreshCustomerInsights(db, ctx.tenantId).then(() => undefined))
  }
  const data = campaignOpportunities(await audiencesReadModel(ctx))
  return reply(
    { ...data, refreshing: data.refreshing || x.data.refresh },
    x.data.refresh ? 202 : 200
  )
}
