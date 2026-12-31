import 'server-only'
import { after } from 'next/server'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { builtFlows, type BuiltFlow } from '@/features/journey/built'
import { flowResults, klaviyoFlow } from '@/features/journey/read'
import { recipes } from '@/features/journey/recipes'
import { createServiceClient } from '@/lib/supabase/service'
import { offerWords } from './change'
import type { AbSide, AbTest } from './contract'
import { judge, type SideCounts, type Verdict } from './fair'
import { sameTest, sideCounts, splitOf } from './split'
import {
  countTest,
  endTest,
  flowTestRows,
  type Db,
  type FlowTestRow
} from './store'

/**
 * ABT-001: where each flow's test stands. The numbers come from Klaviyo's
 * own report of the flow, the same one the Flows page uses, so a view asks
 * nothing extra. What was found is recorded after the page is sent; an
 * answer is written down once and never changes after.
 */
export type FlowTest = AbTest & {
  row: FlowTestRow
  /** The flow in GROS; null once it is deleted. */
  flow: BuiltFlow | null
  currency: string | null
  /** 0 to 1 while it runs. */
  progress: number | null
  /** The split is in Klaviyo as GROS made it, so a side can be chosen. */
  canKeep: boolean
}

export const testHref = (id: string) => `/tests/${id}`

export function sidesOf(
  { change }: Pick<FlowTestRow, 'change'>,
  counts: SideCounts | null,
  subjectNow?: string | null
): [AbSide, AbSide] {
  const [a, b] =
    change.kind === 'offer'
      ? [offerWords(change.from), offerWords(change.to)]
      : [subjectNow || change.was || 'The subject now', change.subject]
  const side = (key: 'a' | 'b', label: string): AbSide => ({
    key,
    label,
    people: counts?.[key].people ?? null,
    goals: counts?.[key].goals ?? null,
    sales: counts?.[key].sales ?? null
  })
  return [side('a', a), side('b', b)]
}

const keptWords = (row: FlowTestRow) =>
  row.kept ? ` Everyone gets version ${row.kept.toUpperCase()} now.` : ''

/** What a test shows without asking Klaviyo; `live` adds what it says now. */
export function testLine(
  row: FlowTestRow,
  flow: BuiltFlow | null,
  live: {
    counts: SideCounts | null
    verdict: Verdict | null
    currency: string | null
    canKeep: boolean
    note: string | null
  } | null = null
): FlowTest {
  const goal = row.change.kind === 'offer' ? 'orders' : 'clicks'
  const verdict = row.ended_at ? null : (live?.verdict ?? null)
  const counts = row.ended_at ? row.counts : (live?.counts ?? row.counts)
  const status = row.ended_at
    ? row.outcome === 'stopped'
      ? 'ended'
      : 'answer'
    : verdict && verdict.state !== 'running'
      ? verdict.state
      : row.started_at || verdict
        ? 'running'
        : 'draft'
  const winner = row.ended_at
    ? row.outcome === 'a' || row.outcome === 'b'
      ? row.outcome
      : null
    : verdict?.state === 'answer'
      ? verdict.winner
      : null
  const inKlaviyo = flow?.save?.state === 'saved'
  const words = row.ended_at
    ? `${row.reason}${keptWords(row)}`
    : status === 'draft'
      ? inKlaviyo
        ? 'Starts when the flow is turned on.'
        : 'Starts when the flow is saved in Klaviyo and turned on.'
      : (live?.note ??
        (verdict
          ? verdict.state === 'running'
            ? verdict.left
            : verdict.reason
          : 'No numbers right now.'))
  return {
    id: row.id,
    kind: 'flow',
    name: row.change.kind === 'offer' ? 'Offer' : 'Subject',
    place: recipes[row.flow_kind].name,
    href: testHref(row.id),
    status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    goal,
    sides: sidesOf(
      row,
      counts,
      row.started_at
        ? null
        : flow?.emails.find((e) => e.channel !== 'text')?.subject
    ),
    winner,
    words,
    row,
    flow,
    currency: live?.currency ?? null,
    progress: verdict?.state === 'running' ? verdict.progress : null,
    canKeep: live?.canKeep ?? false
  }
}

async function liveTest(
  context: ClientRequestContext,
  row: FlowTestRow,
  flow: BuiltFlow
): Promise<FlowTest> {
  const id = flow.save?.state === 'saved' ? flow.save.klaviyoFlow : null
  if (!id) return testLine(row, flow)
  const [now, results] = await Promise.all([
    klaviyoFlow(context, id),
    flowResults(context, id, 90)
  ])
  // Klaviyo did not answer: what was read before stays, and nothing is decided.
  if (!now) return testLine(row, flow)
  const split = splitOf(now)
  const on = now.status === 'live' || now.status === 'manual'
  const canKeep = !!split
  const currency = results.state === 'ready' ? results.currency : null
  if (row.ended_at)
    return testLine(row, flow, {
      counts: null,
      verdict: null,
      currency,
      canKeep,
      note: null
    })
  if (!on && !row.started_at) return testLine(row, flow)
  const started = row.started_at ?? new Date().toISOString()
  const goal = row.change.kind === 'offer' ? 'orders' : 'clicks'
  const counts =
    split && results.state === 'ready'
      ? sideCounts(split, results.messages, goal)
      : null
  const verdict: Verdict | null =
    !split || split.percent !== 50
      ? {
          state: 'ended',
          reason: 'The split was changed in Klaviyo, so this test ended.'
        }
      : !sameTest(split, row.change)
        ? {
            state: 'ended',
            reason:
              'One version was changed after the test was saved, so this test ended.'
          }
        : counts && judge(counts, goal, started)
  const service = createServiceClient()
  if (service)
    after(async () => {
      if (!row.started_at || counts)
        await countTest(service, context.tenantId, row.id, started, counts)
      if (verdict && verdict.state !== 'running')
        await endTest(
          service,
          context.tenantId,
          row.id,
          verdict.state === 'ended' ? 'stopped' : (verdict.winner ?? 'none'),
          verdict.reason,
          counts
        )
    })
  return testLine({ ...row, started_at: started }, flow, {
    counts,
    verdict,
    currency,
    canKeep,
    note:
      verdict?.state === 'running' && !on
        ? 'The flow is off in Klaviyo, so nobody new joins.'
        : null
  })
}

/** The store's flow tests, newest first. Throws when they cannot be read. */
export async function readFlowTests(
  context: ClientRequestContext,
  db: Db,
  only: { id?: string } = {}
): Promise<FlowTest[]> {
  const rows = await flowTestRows(db, context.tenantId, only)
  if (!rows.length) return []
  const flows = await builtFlows(db, context.tenantId)
  const tests = await Promise.all(
    rows.map((row) => {
      const flow = flows.find((f) => f.id === row.flow_id) ?? null
      return !flow
        ? testLine(row, null)
        : row.ended_at && !only.id
          ? testLine(row, flow)
          : liveTest(context, row, flow)
    })
  )
  // A test nobody saw, in a flow that was deleted, is nothing to show.
  return tests.filter((t) => t.flow || t.row.started_at)
}
