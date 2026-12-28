import 'server-only'
import type { Route } from 'next'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { setupReadModel } from './flow'
import { siteDomain } from './flow-model'

/**
 * Where an owner lands after signing in (UI-ONBe): `/setup` while his
 * workspace goes through onboarding (it has its row, so it was made after
 * UI-ONBa) and has neither finished setup nor done every step, else Home.
 * Not when only Klaviyo is missing on Connect and connecting is switched
 * off, nor when only waiting steps are left (his website or products are
 * still being read): he could do nothing there. Once the read is done or
 * failed, that step is Now and he lands on `/setup` again. Staff and admins always land on Home (setup
 * is the owner's); a setup that cannot be read lands on Home too. Only the
 * workspace's own row is read first: a workspace from before onboarding,
 * or one that finished, needs nothing more.
 */
export async function setupLanding(
  context: ClientRequestContext
): Promise<Route> {
  if (context.tenantRole !== 'owner') return '/home'
  try {
    const db = await createClient()
    if (!db) return '/home'
    const row = await db
      .from('onboarding_steps')
      .select('finished_at')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    if (row.error || !row.data || row.data.finished_at) return '/home'
    const view = await setupReadModel(context)
    const flow = view.flow
    if (!flow || !flow.tracked || flow.finished || flow.allDone) return '/home'
    const now = flow.steps[flow.current]?.key
    // Nothing he can do yet: only waiting steps are left before the final
    // check, or only Klaviyo is missing while connecting is switched off.
    if (now === 'check' && flow.steps.some((s) => s.waiting)) return '/home'
    if (
      now === 'connect' &&
      view.keyCheck === 'off' &&
      siteDomain(view.brand?.domain)
    )
      return '/home'
    return '/setup'
  } catch {
    return '/home'
  }
}
