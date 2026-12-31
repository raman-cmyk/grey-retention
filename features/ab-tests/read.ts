import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { probabilityBetter } from '@/features/popups/experiment'
import { readPopupTests } from '@/features/popups/offer-test/read'
import {
  resultsReadModel,
  type ResultLine
} from '@/features/results/read-model'
import { logger } from '@/lib/logger'
import type { AbSide, AbTest } from './contract'
import { readFlowTests } from './flow-tests'
import type { Db } from './store'

/** ABT-001: every A/B test of the store, wherever it is kept, in one shape. */
/** Sure enough for one look at a finished campaign. */
const campaignSure = 0.975
export function campaignLine(line: ResultLine): AbTest | null {
  const { ab } = line
  // Made-up results never stand beside the store's own.
  if (!ab || line.sample) return null
  const arm = (n: typeof ab.a) => ({ views: n.recipients, signups: n.clicks })
  const better = probabilityBetter(arm(ab.a), arm(ab.b))
  const counted = ab.verdict !== 'too_early'
  const winner = !counted
    ? null
    : better >= campaignSure
      ? 'b'
      : better <= 1 - campaignSure
        ? 'a'
        : null
  const over = counted || line.final
  const side = (key: 'a' | 'b', label: string): AbSide => ({
    key,
    label,
    people: ab[key].recipients,
    goals: ab[key].clicks,
    sales: ab[key].revenue
  })
  return {
    id: line.buildId,
    kind: 'campaign',
    name: 'Design',
    place: line.subject ?? 'Email',
    href: line.sentAt ? `/plan?month=${line.sentAt.slice(0, 7)}` : '/plan',
    status: counted ? 'answer' : over ? 'ended' : 'running',
    startedAt: line.sentAt,
    endedAt: over ? line.sentAt : null,
    goal: 'clicks',
    sides: [side('a', 'Built from blocks'), side('b', 'Designed picture')],
    winner,
    words: winner
      ? `Version ${winner.toUpperCase()} got more clicks.`
      : counted
        ? 'No clear difference.'
        : over
          ? 'Not enough people for a fair answer.'
          : 'Too early to say.'
  }
}

export type AbTests = {
  tests: AbTest[]
  /** What could not be read now: never shown as "no tests". */
  missing: ('flows' | 'popups' | 'emails')[]
}

export async function readAbTests(
  context: ClientRequestContext,
  db: Db
): Promise<AbTests> {
  const missing: AbTests['missing'] = []
  const part = async (
    name: AbTests['missing'][number],
    run: () => Promise<AbTest[]>
  ) => {
    try {
      return await run()
    } catch {
      logger.warn('ab_tests.part_unavailable', { part: name })
      missing.push(name)
      return []
    }
  }
  const all = await Promise.all([
    part('flows', () => readFlowTests(context, db)),
    part('popups', () => readPopupTests(db, context.tenantId)),
    part('emails', async () => {
      const lines = await resultsReadModel(db, context.tenantId)
      if (!lines) throw new Error('results_unavailable')
      return lines.flatMap((line) => campaignLine(line) ?? [])
    })
  ])
  const at = (t: AbTest) => t.endedAt ?? t.startedAt ?? '9999'
  return {
    tests: all.flat().sort((x, y) => at(y).localeCompare(at(x))),
    missing
  }
}
