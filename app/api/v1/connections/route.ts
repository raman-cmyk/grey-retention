import { NextResponse } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { readConnectionStatus } from '@/features/connections/status'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

const noStore = { 'cache-control': 'no-store' }

/**
 * NAV-STATUS-001: whether Klaviyo and the signed-in owner's Claude are
 * active, for the top bar. The workspace comes from the session.
 */
export async function GET() {
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'UNAUTHENTICATED', message: 'Sign in is required.' }
      },
      { status: 401, headers: noStore }
    )
  const demo = process.env.AUTH_MODE === 'demo'
  const data = await readConnectionStatus(context, {
    db: demo ? null : await createClient(),
    service: demo ? null : createServiceClient()
  })
  return NextResponse.json({ ok: true, data }, { headers: noStore })
}
