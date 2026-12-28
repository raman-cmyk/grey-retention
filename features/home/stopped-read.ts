import 'server-only'
import { readNeeds } from '@/features/needs/read'
import { needDefinitions, type NeedKey } from '@/features/needs/registry'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { createClient } from '@/lib/supabase/server'
import type { createServiceClient } from '@/lib/supabase/service'
import {
  stoppedView,
  type StoppedFacts,
  type StoppedView
} from './stopped-model'

type Db = NonNullable<Awaited<ReturnType<typeof createClient>>>
type Service = ReturnType<typeof createServiceClient>

const day = 86_400_000
/** `popup_signups_waiting` counts the same 14 days. */
const signupDays = 14
/** Klaviyo's results of a send still grow this long. */
const freshDays = 5
const most = 1000
/**
 * How the database marks a design the owner's Claude took (for up to an
 * hour), and one still waiting for it (`client_design_claim`,
 * `park_client_design`).
 */
const designing = 'Your Claude account is designing this email'
const designWaits = 'Waiting for your Claude design task'
const designHoldMs = 3_600_000

/**
 * What stopped, for Home; null when nothing did or it could not be read.
 * On a normal day this is one small read.
 */
export async function readStopped(
  db: Db,
  service: Service,
  tenantId: string,
  now = Date.now()
): Promise<StoppedView | null> {
  try {
    const { data, error } = await untyped(db)
      .from('brand_needs')
      .select('need,broken_at')
      .eq('tenant_id', tenantId)
      .eq('state', 'needs_you')
    if (error) throw new Error(error.message ?? 'brand_needs')
    const broken = (data ?? []).flatMap((row) => {
      const need = String(row.need)
      return row.broken_at && needDefinitions[need as NeedKey]?.stops.length
        ? [need]
        : []
    })
    if (!broken.length) return null
    const [needs, facts] = await Promise.all([
      readNeeds(db, tenantId, { service: service ?? undefined }),
      readFacts(db, tenantId, now)
    ])
    return stoppedView(broken, needs, facts)
  } catch (error) {
    logger.warn('home.stopped_unreadable', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return null
  }
}

/** A count, or null when it could not be read. */
async function soft<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

type Rows = PromiseLike<{
  data: Record<string, unknown>[] | null
  error: { message?: string } | null
}>
async function rows(query: Rows) {
  const { data, error } = await query
  if (error) throw new Error(error.message ?? 'read')
  return data ?? []
}

async function readFacts(
  db: Db,
  tenantId: string,
  now: number
): Promise<StoppedFacts> {
  const iso = (ms: number) => new Date(ms).toISOString()
  const [popups, history, designs, builds, removed, signups] =
    await Promise.all([
      soft(() =>
        rows(
          untyped(db)
            .from('brand_popups')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq('status', 'published')
        )
      ),
      soft(() => readKlaviyoHistory(db, tenantId)),
      // Row rules show each member the designs they started.
      soft(() =>
        rows(
          untyped(db)
            .from('reference_campaigns')
            .select('id,progress,updated_at')
            .eq('tenant_id', tenantId)
            .eq('state', 'generating')
            .limit(200)
        )
      ),
      soft(() =>
        rows(
          untyped(db)
            .from('email_builds')
            .select(
              'id,run_id,slot,state,error_code,sample:email->sample,planned:email->>plannedSendAt'
            )
            .eq('tenant_id', tenantId)
            .order('created_at', { ascending: false })
            .limit(200)
        )
      ),
      // What the owner took off the calendar waits for nothing.
      soft(() =>
        rows(
          untyped(db)
            .from('campaign_list_removals')
            .select('card_id')
            .eq('tenant_id', tenantId)
        )
      ),
      // The same sign-ups the retry sends again. Row rules show them to the
      // owner and admins only; anyone else has none, so no line.
      soft(() =>
        rows(
          untyped(db)
            .from('popup_signups')
            .select('list_id,state_detail')
            .eq('tenant_id', tenantId)
            .in('state', ['received', 'held', 'failed'])
            .gt('created_at', iso(now - signupDays * day))
            .limit(most)
        )
      )
    ])
  const live = history?.live ? history.history : null
  const at = (value: unknown) => Date.parse(String(value))
  const gone = removed && new Set(removed.map((r) => String(r.card_id)))
  const kept = (list: Record<string, unknown>[] | null) =>
    gone && list ? list.filter((r) => !gone.has(String(r.id))) : null
  const shownBuilds = kept(builds)
  const shownDesigns = kept(designs)
  return {
    livePopups: popups?.length ?? null,
    scheduled:
      live?.scheduled.filter((e) => Date.parse(e.sendAt) > now).length ?? null,
    freshSends:
      live?.sent.filter((e) => at(e.sentAt) > now - freshDays * day).length ??
      null,
    claudeWorking:
      shownDesigns?.filter(
        (d) => d.progress === designing && at(d.updated_at) > now - designHoldMs
      ).length ?? null,
    claudeQueued:
      shownDesigns?.filter((d) => d.progress === designWaits).length ?? null,
    finishedEmails: shownBuilds ? finishedEmails(shownBuilds, now) : null,
    signups:
      signups?.filter(
        (s) =>
          s.list_id &&
          !String(s.state_detail ?? '').startsWith('Not sent: Klaviyo refused')
      ).length ?? null
  }
}

/**
 * Real emails built whole and not in Klaviyo: waiting for their push, or
 * refused because of the key. Newest build of each planned email only
 * (`builds` is newest first), while its send time is still ahead.
 */
export function finishedEmails(
  builds: readonly Record<string, unknown>[],
  now: number
) {
  const seen = new Set<string>()
  return builds.filter((b) => {
    const email = `${b.run_id}:${b.slot}`
    if (seen.has(email)) return false
    seen.add(email)
    return (
      b.sample === false &&
      Date.parse(String(b.planned)) > now &&
      (b.state === 'push_queued' ||
        (b.state === 'failed' && b.error_code === 'klaviyo_auth'))
    )
  }).length
}
