import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  listBrandPopups,
  readPopupTests,
  type PopupTests
} from '@/features/popups/data'
import {
  areaWords,
  minViews,
  probabilityBetter,
  testingWords,
  type TestArea
} from '@/features/popups/experiment'
import {
  resultsReadModel,
  type ResultLine
} from '@/features/results/read-model'
import { logger } from '@/lib/logger'
import type { AbSide, AbTest } from './contract'
import { readFlowTests } from './flow-tests'
import type { Db } from './store'

/** ABT-001: every A/B test of the store, wherever it is kept, in one shape. */
const area = (key: string) => areaWords[key as TestArea] ?? 'A change'

export function popupLines(
  popup: { id: string; name: string },
  tests: PopupTests
): AbTest[] {
  const base = {
    kind: 'popup' as const,
    place: popup.name,
    href: `/popups/${popup.id}/tests`,
    goal: 'signups' as const
  }
  const sides = (
    what: string,
    a: [number, number | null],
    b: [number, number | null]
  ): [AbSide, AbSide] => [
    { key: 'a', label: 'Your version', people: a[0], goals: a[1] },
    { key: 'b', label: what, people: b[0], goals: b[1] }
  ]
  const { running, history } = tests
  return [
    ...(running
      ? [
          {
            ...base,
            id: `${popup.id}:running`,
            name: area(running.area),
            status: 'running' as const,
            startedAt: running.startedAt,
            endedAt: null,
            // The sign-ups are not said while it runs.
            sides: sides(
              running.summary,
              [running.viewsA, null],
              [running.viewsB, null]
            ),
            winner: null,
            words:
              Math.min(running.viewsA, running.viewsB) < minViews
                ? `${Math.min(running.viewsA, running.viewsB)} of ${minViews} people per version`
                : testingWords(running).replace(/^.*, /, '')
          }
        ]
      : []),
    ...history.map((h, i): AbTest => {
      const winner =
        h.status === 'won'
          ? 'b'
          : // Kept, but not because it was better: no clear difference.
            h.status === 'lost' && /got more sign-ups/.test(h.reason)
            ? 'a'
            : null
      return {
        ...base,
        id: `${popup.id}:${h.endedAt}:${i}`,
        name: area(h.area),
        status: h.status === 'stopped' ? 'ended' : 'answer',
        startedAt: null,
        endedAt: h.endedAt,
        sides: sides(h.summary, [h.viewsA, h.signupsA], [h.viewsB, h.signupsB]),
        winner,
        words: h.reason
      }
    })
  ]
}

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
    part('popups', async () => {
      const [popups, tests] = await Promise.all([
        listBrandPopups(db, context.tenantId),
        readPopupTests(db, context.tenantId, true)
      ])
      return popups.flatMap(({ popup }) => {
        const own = tests.get(popup.id)
        return own ? popupLines(popup, own) : []
      })
    }),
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
