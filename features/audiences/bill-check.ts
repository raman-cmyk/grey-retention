import { z } from 'zod'
import type { StoreMetrics } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import {
  billingUsagePath,
  isSavingsDefinition,
  savingsSegmentLookup,
  savingsSegmentName,
  segmentCheckPath
} from '@/lib/providers/klaviyo/savings'

/**
 * AUD-HOME-002: the Klaviyo bill check, stored with the customer insights
 * (`StoredInsights.bill`) and read again with them (at most every 12
 * hours). Counts only: no profile, email or name of a person.
 */
export type BillCheck = {
  checkedAt: string
  /** Active profiles Klaviyo bills for; null when the meter was not read. */
  active: number | null
  /** The plan's active profile limit. */
  planProfiles: number | null
  /** Email sends expected this month, at this period's pace. */
  monthlySends: number | null
  /**
   * The plan can be priced from Klaviyo's published US Email plan ladder:
   * the account bills in US dollars and has no SMS plan.
   */
  priceable: boolean
  /** GROS's never-engages segment; people null while Klaviyo counts it. */
  segment: { id: string; people: number | null } | null
  /** Why part of the check could not be done (the card says so). */
  problem: BillProblem | null
}

export type BillProblem =
  /** The key cannot read Klaviyo's billing meters (usage:read). */
  | 'no_usage_access'
  /** The key cannot create segments (segments:write). */
  | 'no_segment_access'
  /** Writing to Klaviyo is switched off for GROS (the write lock). */
  | 'writes_off'
  /** The account has no Received, Opened or Clicked Email metric yet. */
  | 'no_email_metrics'
  /** Someone changed the GROS segment's rules in Klaviyo. */
  | 'segment_changed'
  /** Klaviyo refused or did not answer; tried again at the next read. */
  | 'failed'

const meter = z.object({
  id: z.string(),
  attributes: z.object({
    usage_used: z.number().min(0).max(1e10),
    usage_max: z.number().min(0).max(1e10).nullish(),
    period_start: z.string().nullish(),
    period_end: z.string().nullish()
  })
})
const meters = z.object({ data: z.array(z.unknown()).max(50) })

const segmentRow = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,32}$/),
  attributes: z.object({
    name: z.string(),
    definition: z.unknown().optional(),
    is_processing: z.boolean().nullish(),
    profile_count: z.number().int().min(0).nullish()
  })
})
const segmentList = z.object({ data: z.array(z.unknown()).max(50) })

/**
 * GROS's segment from a single-segment read: its id, its size (null while
 * Klaviyo counts) and `changed` when its rules are no longer GROS's. Null
 * when it is not GROS's segment at all.
 */
export function segmentSize(raw: unknown) {
  const row = segmentRow.safeParse(raw)
  if (!row.success || row.data.attributes.name !== savingsSegmentName)
    return null
  const a = row.data.attributes
  return {
    id: row.data.id,
    people: a.is_processing ? null : (a.profile_count ?? null),
    changed: !isSavingsDefinition(a.definition)
  }
}

/**
 * Sends this month at this period's pace: what was sent so far, spread over
 * the days gone, times the period's days. Null when it cannot be told.
 */
export function projectedSends(
  used: number,
  periodStart: string | null,
  periodEnd: string | null,
  now: number
): number | null {
  const start = periodStart ? Date.parse(periodStart) : NaN
  const end = periodEnd ? Date.parse(periodEnd) : NaN
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return null
  // Two days at least, so one busy first morning is not a month's pace.
  const gone = Math.max(now - start, 2 * 86_400_000)
  if (gone >= end - start) return Math.round(used)
  return Math.round((used / gone) * (end - start))
}

/** Billing meters: active profiles, its limit, the month's sends, SMS. */
export function readMeters(body: unknown, now: number) {
  const parsed = meters.safeParse(body)
  if (!parsed.success) return null
  const rows = parsed.data.data.flatMap((raw) => {
    const m = meter.safeParse(raw)
    return m.success ? [m.data] : []
  })
  const profiles = rows.find((r) => r.id === 'active_profiles')
  const sends = rows.find((r) => r.id === 'email_sends')
  const sms = rows.find((r) => r.id === 'sms_credits')
  if (!profiles) return null
  return {
    active: Math.round(profiles.attributes.usage_used),
    planProfiles:
      profiles.attributes.usage_max && profiles.attributes.usage_max > 0
        ? Math.round(profiles.attributes.usage_max)
        : null,
    monthlySends: sends
      ? projectedSends(
          sends.attributes.usage_used,
          sends.attributes.period_start ?? null,
          sends.attributes.period_end ?? null,
          now
        )
      : null,
    smsPlan: !!sms && (sms.attributes.usage_max ?? 0) > 0
  }
}

const problemOf = (error: unknown, scopeProblem: BillProblem): BillProblem => {
  if (!(error instanceof KlaviyoError)) return 'failed'
  if (error.kind === 'bad_key') throw error
  if (error.kind === 'missing_scope') return scopeProblem
  if (error.kind === 'write_locked') return 'writes_off'
  return 'failed'
}

type BillMetrics = Pick<
  StoreMetrics,
  'receivedEmail' | 'openedEmail' | 'clickedEmail' | 'placedOrders' | 'complete'
>

/**
 * Reads the billing meters, then finds GROS's segment in the account (by
 * exact name, then its size and rules by id), or creates it once. It is
 * created only from a complete read of the account's metrics, so no
 * Placed Order source is left out of its "ordered nothing" rules. A part
 * that fails is named in `problem`; the rest is kept. A bad key throws,
 * failing the read.
 */
export async function readBillCheck(
  client: KlaviyoClient,
  metrics: BillMetrics,
  currency: string | null,
  now: number,
  more: () => boolean
): Promise<BillCheck> {
  const check: BillCheck = {
    checkedAt: new Date(now).toISOString(),
    active: null,
    planProfiles: null,
    monthlySends: null,
    priceable: false,
    segment: null,
    problem: null
  }
  const note = (problem: BillProblem) => {
    check.problem ??= problem
  }

  if (more())
    try {
      const read = readMeters(
        await client.get(billingUsagePath, 'usage:read'),
        now
      )
      if (read) {
        check.active = read.active
        check.planProfiles = read.planProfiles
        check.monthlySends = read.monthlySends
        check.priceable = currency === 'USD' && !read.smsPlan
      } else note('failed')
    } catch (error) {
      note(problemOf(error, 'no_usage_access'))
    }

  const { receivedEmail, openedEmail, clickedEmail } = metrics
  if (!receivedEmail || !openedEmail || !clickedEmail) {
    note(metrics.complete ? 'no_email_metrics' : 'failed')
    return check
  }
  if (!more()) return check
  try {
    const found = segmentList.safeParse(
      await client.get(savingsSegmentLookup, 'segments:read')
    )
    if (!found.success) {
      note('failed')
      return check
    }
    const id = found.data.data
      .map((raw) => segmentRow.safeParse(raw))
      .find((r) => r.success && r.data.attributes.name === savingsSegmentName)
      ?.data?.id
    if (id) {
      if (!more()) return check
      const read = (await client.get(
        segmentCheckPath(id),
        'segments:read'
      )) as { data?: unknown } | null
      const one = segmentSize(read?.data)
      if (!one) note('failed')
      else if (one.changed) note('segment_changed')
      else check.segment = { id: one.id, people: one.people }
      return check
    }
    if (!metrics.complete || !more() || !client.createSavingsSegment) {
      note('failed')
      return check
    }
    const made = z.object({ data: segmentRow }).safeParse(
      await client.createSavingsSegment({
        receivedEmail,
        openedEmail,
        clickedEmail,
        placedOrders: metrics.placedOrders
      })
    )
    // A new segment: Klaviyo counts it in the background.
    if (made.success) check.segment = { id: made.data.data.id, people: null }
    else note('failed')
  } catch (error) {
    // Only a refused write asks for Segments write access.
    const writeRefused =
      error instanceof KlaviyoError && error.details.scope === 'segments:write'
    note(problemOf(error, writeRefused ? 'no_segment_access' : 'failed'))
  }
  return check
}
