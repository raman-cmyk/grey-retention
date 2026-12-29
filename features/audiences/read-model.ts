import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { klaviyoData, type KlaviyoData } from '@/features/klaviyo-data/reader'
import type { SupabaseClient } from '@supabase/supabase-js'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { sourceLine } from '@/features/klaviyo-detail/source'
import { validTimezone } from '@/lib/brand-time'
import { getServerEnvironment } from '@/lib/env/server'
import type { Database } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import type { BillCheck } from './bill-check'
import { buildInsights } from './insights'
import { insightsDb } from './insights-db'
import { journeyPeople } from '@/features/journey/people'
import { sampleCustomerData, sampleJourneyEvents } from './insights-sample'
import { storedInsights, type StoredInsights } from './stored'

/** Why Klaviyo's audiences cannot be shown (Audiences and their pages). */
export type AudiencesProblem = Exclude<
  AudiencesView,
  { state: 'ready' } | { state: 'reading' }
>

/**
 * Why Klaviyo data that is not readable cannot be shown: the same answer on
 * Audiences and on a segment's or a list's page (UI-AUDc). Pure.
 */
export function audiencesProblem(
  data: Exclude<KlaviyoData, { state: 'sample' }>,
  now: Date
): AudiencesProblem {
  if (data.state === 'not_connected') {
    if (data.reason === 'expired') return { state: 'reconnect' }
    if (data.reason === 'error')
      return {
        state: 'unavailable',
        reason: 'The last Klaviyo audience sync failed.',
        retry: true
      }
    // A connection that could not be checked is not "not connected".
    if (data.reason === 'unknown')
      return {
        state: 'unavailable',
        reason: sourceLine(data, now),
        retry: true
      }
    return { state: 'not_connected' }
  }
  return { state: 'unavailable', reason: sourceLine(data, now), retry: false }
}

/**
 * Audiences (AUD-INSIGHTS-001): what the store's Klaviyo data says about
 * its customers, with segment ideas to try and to leave out. Live
 * workspaces show the newest stored read (worked out after a page view,
 * at most every 12 hours); sample workspaces show made-up numbers, said
 * plainly on the page.
 */
export type AudiencesView =
  | {
      state: 'ready'
      /** Made-up numbers (a demo, local fake adapters or a sample connection). */
      sample: boolean
      insights: StoredInsights
      /** A newer read is under way. */
      refreshing: boolean
      /** Why the newest read failed, when the numbers shown are older. */
      stale?: string
    }
  /** The first read is under way: nothing stored yet. */
  | { state: 'reading' }
  /** Klaviyo was never connected, or was disconnected. */
  | { state: 'not_connected' }
  /** The saved key stopped working (expired or refused). */
  | { state: 'reconnect' }
  /**
   * The audiences could not be read: the reason, in the owner's words, and
   * whether trying again can help.
   */
  | { state: 'unavailable'; reason: string; retry: boolean }

type Db = SupabaseClient<Database>

const failureWords: Record<string, { reason: string; retry: boolean }> = {
  missing_scope: {
    reason:
      'Your Klaviyo key cannot read events, segments or lists. Give the key read access to Events, Metrics, Segments and Lists in Klaviyo.',
    retry: false
  },
  rate_limited: {
    reason: 'Klaviyo asked GROS to slow down.',
    retry: true
  }
}

/** The page's view from the stored row (live workspaces). Pure, for tests. */
export function liveView(
  row: {
    insights: unknown
    reading_since: string | null
    failure: string | null
  } | null,
  now: Date
): AudiencesView {
  const stored = storedInsights(row?.insights)
  const since = row?.reading_since ? Date.parse(row.reading_since) : NaN
  const reading = now.getTime() - since < 3 * 60_000
  const failed = row?.failure
    ? row.failure === 'bad_key'
      ? 'Your Klaviyo key stopped working: reconnect it in Settings.'
      : (failureWords[row.failure]?.reason ??
        'The last read from Klaviyo failed.')
    : null
  if (stored)
    return {
      state: 'ready',
      sample: false,
      insights: stored,
      refreshing: reading,
      ...(failed && !reading ? { stale: failed } : {})
    }
  if (reading || (!row?.failure && !row?.reading_since))
    return { state: 'reading' }
  if (row?.failure === 'bad_key') return { state: 'reconnect' }
  // A read that never finished (its 3 minutes are over), or that failed.
  return {
    state: 'unavailable',
    ...(row?.failure && failureWords[row.failure]
      ? failureWords[row.failure]!
      : { reason: 'Klaviyo could not be read just now.', retry: true })
  }
}

/** The sample view (demos, local fake adapters or a sample connection). */
export function sampleView(now: Date): AudiencesView {
  const data = sampleCustomerData(now.getTime())
  return {
    state: 'ready',
    sample: true,
    insights: {
      ...buildInsights(data)!,
      bill: sampleBill(now),
      people: journeyPeople(data, sampleJourneyEvents(now.getTime()))
    },
    refreshing: false
  }
}

/**
 * AUD-HOME-002: made-up bill numbers for sample workspaces, said plainly
 * on Home: 8,240 active profiles on the 10,000 plan, 3,120 never engage.
 */
export function sampleBill(now: Date): BillCheck {
  return {
    checkedAt: now.toISOString(),
    active: 8240,
    planProfiles: 10_000,
    monthlySends: 41_000,
    priceable: true,
    segment: { id: 'SAMPLEseg', people: 3120 },
    problem: null
  }
}

/** Audiences for the signed-in member's workspace. */
export async function audiencesReadModel(
  context: ClientRequestContext,
  now = new Date(),
  env: NodeJS.ProcessEnv = process.env
): Promise<AudiencesView> {
  try {
    const db: Db | null = await createClient()
    // The workspace connection is authoritative. The global fake adapter
    // remains useful for demos, but must never hide a connected live store.
    if (
      getServerEnvironment().AUTH_MODE === 'demo' ||
      (!db && getServerEnvironment().ADAPTER_MODE !== 'real')
    ) {
      const data = await klaviyoData(
        context.tenantId,
        validTimezone(context.timezone),
        now.getTime()
      )
      return data.state === 'sample'
        ? sampleView(now)
        : audiencesProblem(data, now)
    }
    if (!db)
      return {
        state: 'unavailable',
        reason: 'The audiences could not be read just now.',
        retry: true
      }
    const connection = await db
      .from('workspace_connections')
      .select('mode,status')
      .eq('tenant_id', context.tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
    if (connection.error) throw connection.error
    const status = connection.data?.status
    if (status === 'expired') return { state: 'reconnect' }
    if (status === 'error')
      return audiencesProblem({ state: 'not_connected', reason: 'error' }, now)
    if (status !== 'connected') return { state: 'not_connected' }
    if (connection.data!.mode !== 'live') return sampleView(now)
    if (klaviyoMode(env) !== 'live')
      return {
        state: 'unavailable',
        reason: 'Reading live Klaviyo data is switched off for GROS right now.',
        retry: false
      }
    const row = await insightsDb(db)
      .from('customer_insights')
      .select('insights,reading_since,failure')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    if (row.error) throw row.error
    return liveView(row.data, now)
  } catch {
    return {
      state: 'unavailable',
      reason: 'The audiences could not be read just now.',
      retry: true
    }
  }
}
