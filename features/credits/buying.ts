import 'server-only'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { paymentsSetup, type PaymentsSetup } from '@/lib/providers/payments'

/**
 * Whether this person can buy now. In Stripe's test mode a made-up card
 * "pays", so only a super admin who owns the store may try it: anyone else
 * would get credits for free.
 */
export type Buying = 'open' | 'sample' | 'closed' | 'not_owner'

export async function buyingFor(
  context: ClientRequestContext,
  setup: PaymentsSetup = paymentsSetup()
): Promise<Buying> {
  if (context.tenantRole !== 'owner') return 'not_owner'
  if (setup.mode === 'off') return 'closed'
  if (setup.mode === 'live') return 'open'
  if (setup.mode === 'fake') return 'sample'
  const admin = await resolveRequestContext('admin')
  return admin?.kind === 'admin' && admin.adminRole === 'super_admin'
    ? 'sample'
    : 'closed'
}
