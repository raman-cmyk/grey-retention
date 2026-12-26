import 'server-only'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { untyped } from './data'
import type { Db } from './lists'

/**
 * POP-UX-201 (owner decision): with no working Klaviyo connection the popup
 * builder stays closed; live popups stay in reach. `closed` when the
 * workspace is not connected, or its key stopped working for a sign-up
 * since it was last connected. Sample mode is always open, and a read that
 * fails never locks anyone out.
 */
export async function klaviyoGate(
  db: Db,
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<'open' | 'closed'> {
  if (klaviyoMode(env) !== 'live') return 'open'
  const { data, error } = await db
    .from('workspace_connections')
    .select('status,mode,updated_at')
    .eq('tenant_id', tenantId)
    .eq('provider', 'klaviyo')
    .maybeSingle()
  if (error) return 'open'
  if (data?.status !== 'connected' || data.mode !== 'live') return 'closed'
  const { data: refused } = await untyped(db)
    .from('popup_signups')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('state', 'failed')
    .like('state_detail', 'Not sent: your Klaviyo key no longer works%')
    .gt('updated_at', data.updated_at)
    .limit(1)
  return refused?.length ? 'closed' : 'open'
}
