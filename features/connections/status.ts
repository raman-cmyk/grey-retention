import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { designDb } from '@/features/client-design/store'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { readMirrorSync } from '@/features/klaviyo-mirror/read'
import { klaviyoWorking } from '@/features/onboarding/flow-model'
import { klaviyoState } from '@/features/settings/read-model'
import type { Database } from '@/lib/supabase/database.types'
import type {
  ClaudeStatus,
  ConnectionStatus,
  KlaviyoStatus
} from './status-words'

type Db = SupabaseClient<Database>

/** Claude checks for jobs twice a day, so a day without one is not active. */
const activeMs = 24 * 60 * 60_000

/**
 * NAV-STATUS-001: whether Klaviyo and the signed-in owner's Claude work, for
 * the two small marks in the top bar. Saved records only: nothing is asked
 * of Klaviyo or Claude. What could not be read is `unknown`, never active.
 */
export async function readConnectionStatus(
  context: ClientRequestContext,
  {
    db,
    service,
    now = Date.now()
  }: {
    /** The person's own client (row rules apply). */
    db: Db | null
    service: Db | null
    now?: number
  }
): Promise<ConnectionStatus> {
  const [klaviyo, claude] = await Promise.all([
    readKlaviyo(db, context.tenantId).catch((): KlaviyoStatus => ({
      state: 'unknown',
      at: null,
      canSync: false
    })),
    // Each owner signs in with their own Claude; other members have none.
    context.tenantRole === 'owner'
      ? readClaude(service, context, now).catch((): ClaudeStatus => ({
          state: 'unknown',
          at: null
        }))
      : null
  ])
  return { klaviyo, claude }
}

async function readKlaviyo(
  db: Db | null,
  tenantId: string
): Promise<KlaviyoStatus> {
  const state = db ? await klaviyoState(db, tenantId) : null
  if (!db || !state) return { state: 'unknown', at: null, canSync: false }
  const live = klaviyoMode() === 'live'
  if (!klaviyoWorking(state, live))
    return {
      state:
        state.status === 'none' ||
        state.status === 'disconnected' ||
        (live && state.mode !== 'live')
          ? 'not_connected'
          : 'refused',
      at: null,
      canSync: false
    }
  if (!live) return { state: 'active', at: null, canSync: false }
  const sync = await readMirrorSync(db, tenantId)
  return {
    // `paused`: Klaviyo refused the key, or the key misses a permission.
    state:
      sync?.state === 'paused'
        ? 'refused'
        : sync?.state === 'failed'
          ? 'sync_failed'
          : 'active',
    at: sync?.pulled_at ?? null,
    canSync: true
  }
}

async function readClaude(
  service: Db | null,
  context: ClientRequestContext,
  now: number
): Promise<ClaudeStatus> {
  if (!service) return { state: 'unknown', at: null }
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
  if (error) return { state: 'unknown', at: null }
  if (!data) return { state: 'not_connected', at: null }
  if (!data.last_seen_at) return { state: 'waiting', at: null }
  const seen = Date.parse(data.last_seen_at)
  if (!Number.isFinite(seen)) return { state: 'unknown', at: null }
  return {
    state: now - seen < activeMs ? 'active' : 'quiet',
    at: data.last_seen_at
  }
}
