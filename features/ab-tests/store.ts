import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  SupabaseOfferSource,
  type DiscountCode
} from '@/features/offers/source'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import { changeOf, type FlowChangeB } from './change'
import type { SideCounts } from './fair'
import { flowKinds } from '@/features/journey/recipes'

/** ABT-001: the tests of the flows GROS builds, and the last ideas. */
export type Db = SupabaseClient<Database>

const side = z.object({
  people: z.int().min(0),
  goals: z.int().min(0),
  sales: z.number().nullable()
})
const row = z.object({
  id: z.uuid(),
  flow_id: z.uuid(),
  flow_kind: z.enum(flowKinds),
  kind: z.enum(['offer', 'subject']),
  change: z.unknown(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  counts: z.object({ a: side, b: side }).nullable().catch(null),
  ended_at: z.string().nullable(),
  outcome: z.enum(['a', 'b', 'none', 'stopped']).nullable(),
  reason: z.string(),
  kept: z.enum(['a', 'b']).nullable()
})
export type FlowTestRow = Omit<z.infer<typeof row>, 'change' | 'kind'> & {
  change: FlowChangeB
}

/** The newest tests of the store's flows. Throws when they cannot be read. */
export async function flowTestRows(
  db: Db,
  tenantId: string,
  only: { id?: string; flow?: string } = {}
): Promise<FlowTestRow[]> {
  let query = untyped(db)
    .from('flow_ab_tests')
    .select(
      'id,flow_id,flow_kind,kind,change,created_at,started_at,counts,ended_at,outcome,reason,kept'
    )
    .eq('tenant_id', tenantId)
  if (only.id) query = query.eq('id', only.id)
  if (only.flow) query = query.eq('flow_id', only.flow)
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    logger.warn('ab_tests.unavailable', { code: error.code })
    throw new Error('ab_tests_unavailable')
  }
  return (data ?? []).flatMap((raw) => {
    const read = row.safeParse(raw)
    if (!read.success) {
      if (only.flow) throw new Error('ab_test_unreadable')
      return []
    }
    const { kind, change, ...rest } = read.data
    const found = changeOf(kind, change)
    if (found) return [{ ...rest, change: found }]
    // Never saved as a flow without its test.
    if (only.flow) throw new Error('ab_test_unreadable')
    return []
  })
}

/**
 * The store's codes a flow may carry now: within the max discount and
 * without an end date, because a flow keeps sending. Null: not readable.
 */
export async function flowCodes(
  service: Db,
  tenantId: string
): Promise<DiscountCode[] | null> {
  const offers = await new SupabaseOfferSource(service)
    .offers(tenantId)
    .catch(() => null)
  return offers
    ? offers.codes.filter(
        (c) =>
          c.expiresAt === null && c.percent <= (offers.maxDiscountPercent ?? 0)
      )
    : null
}

/** Both codes of a test still fit; else what is wrong, in the owner's words. */
export function codesProblem(
  change: FlowChangeB,
  codes: readonly DiscountCode[] | null
): string | null {
  if (change.kind !== 'offer') return null
  if (!codes) return 'GROS could not read your discount codes. Try again.'
  const gone = [change.from, change.to].find(
    ({ code, percent }) =>
      !codes.some((c) => c.code === code && c.percent === percent)
  )
  return gone
    ? `The code ${gone.code} no longer fits: it ended, changed, or is above your max discount. Choose other codes for this test.`
    : null
}

/** Version B for the save, read while the save holds the flow. */
export const savedTest =
  (db: Db, service: Db, tenantId: string, flowId: string) =>
  async (): Promise<FlowChangeB | null | { problem: string }> => {
    const open = (await flowTestRows(db, tenantId, { flow: flowId })).find(
      (t) => !t.ended_at
    )
    if (!open) return null
    const problem = codesProblem(
      open.change,
      open.change.kind === 'offer' ? await flowCodes(service, tenantId) : []
    )
    return problem ? { problem } : open.change
  }

type Args = Record<string, unknown>
/** The server's own record; false when it was not written. */
async function record(service: Db, fn: string, args: Args) {
  const done = await untyped(service).rpc(fn, args)
  if (done.error)
    logger.warn('ab_tests.record_failed', { fn, code: done.error.code })
  return !done.error && done.data !== false
}
export const countTest = (
  service: Db,
  tenantId: string,
  test: string,
  started: string,
  counts: SideCounts | null
) =>
  record(service, 'count_flow_ab_test', {
    t: tenantId,
    test,
    started,
    test_counts: counts
  })
export const endTest = (
  service: Db,
  tenantId: string,
  test: string,
  outcome: 'a' | 'b' | 'none' | 'stopped',
  why: string,
  counts: SideCounts | null
) =>
  record(service, 'end_flow_ab_test', {
    t: tenantId,
    test,
    test_outcome: outcome,
    why,
    test_counts: counts
  })
export const recordKept = (
  service: Db,
  tenantId: string,
  test: string,
  kept: 'a' | 'b',
  actor: string
) =>
  record(service, 'keep_flow_ab_test_side', {
    t: tenantId,
    test,
    side: kept,
    actor
  })
