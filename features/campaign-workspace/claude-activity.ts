import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createServiceClient } from '@/lib/supabase/service'
import { designDb } from '@/features/client-design/store'

export async function campaignClaudeActivity(context: ClientRequestContext) {
  if (context.tenantRole !== 'owner') return undefined
  const now = Date.now()
  const service =
    process.env.AUTH_MODE === 'demo' ? null : createServiceClient()
  if (!service) return { label: 'Your Claude · Set up', fresh: false }
  const { data, error } = await designDb(service)
    .from('client_design_credentials')
    .select('last_seen_at')
    .eq('tenant_id', context.tenantId)
    .eq('actor_id', context.userId)
    .is('revoked_at', null)
    .gt('refresh_expires', new Date(now).toISOString())
    .order('last_seen_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()
  if (error) return { label: 'Your Claude · Status unavailable', fresh: false }
  if (!data) return { label: 'Your Claude · Set up', fresh: false }
  if (!data.last_seen_at)
    return { label: 'Your Claude · Waiting for first check', fresh: false }
  const timestamp = Date.parse(data.last_seen_at)
  if (!Number.isFinite(timestamp))
    return { label: 'Your Claude · Status unavailable', fresh: false }
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60000))
  const elapsed =
    minutes < 1
      ? 'just now'
      : minutes < 60
        ? `${minutes} min ago`
        : minutes < 1440
          ? `${Math.floor(minutes / 60)} h ago`
          : `${Math.floor(minutes / 1440)} d ago`
  return { label: `Your Claude · checked ${elapsed}`, fresh: minutes < 1440 }
}
