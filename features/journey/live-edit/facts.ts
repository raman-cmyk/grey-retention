import { money, percent } from '@/features/results/results-screen'
import type {
  FlowDefinition,
  NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowRange, FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import { countsMore, messageDid } from '../did'
import { clickRate, defaultRange } from '../live'
import { startWords } from '../map'
import type { FlowResults } from '../read'
import { filterWords } from '../words'

/**
 * GROS-SMART-004: what GROS knows about a running flow beside its words: who
 * it is for, and what it and each message did. The same numbers and the same
 * words as the flow's own page. Pure.
 */
export type FlowFacts = {
  metrics: NamedMetric[]
  /** Null: Klaviyo did not say in time. */
  results: FlowResults | null
}

export const metricNames = (metrics: NamedMetric[]) => {
  const names = new Map(metrics.map((m) => [m.id, m.name]))
  return (id: string) => names.get(id) ?? null
}

/** Who enters, and who is left out on the way. */
export function whoGetsIt(flow: FlowDefinition, metrics: NamedMetric[]) {
  const name = metricNames(metrics)
  return {
    starts_when: flow.triggers.length
      ? startWords(flow, metrics)
      : 'nothing starts it yet',
    enters_only_if: filterWords(flow.triggers[0]?.filters ?? [], name),
    profile_filters: filterWords(flow.filters, name)
  }
}

/** Under this many sent, one click more or less changes the whole picture. */
export const enoughSent = 100

export function resultsData(
  flow: FlowDefinition,
  results: FlowResults | null,
  days: FlowRange = defaultRange
): Record<string, unknown> {
  if (flow.status === 'draft')
    return { none: 'This flow is off in Klaviyo, so it sends nothing.' }
  if (!results)
    return { none: 'Klaviyo did not give the numbers in time. Ask again soon.' }
  if (results.state === 'none') return { none: results.note }
  const numbers = (did: FlowTotal) => ({
    sent: did.sent,
    clicked: percent(clickRate(did)),
    sales: money(Math.round(did.sales), results.currency),
    ...(did.sent > 0
      ? {
          sales_per_message_sent: money(did.sales / did.sent, results.currency)
        }
      : {}),
    ...(did.sent > 0 && did.sent < enoughSent ? { too_few_to_judge: true } : {})
  })
  return {
    period: `last ${days} days`,
    ...(results.at === null
      ? {}
      : { read_at: new Date(results.at).toISOString() }),
    whole_flow: numbers(results.total),
    ...(countsMore(flow, results)
      ? {
          whole_flow_note:
            'Also counts removed messages and other versions in a test.'
        }
      : {}),
    messages: [...flow.actions.values()].flatMap(
      (a): Record<string, unknown>[] => {
        if (a.kind !== 'message') return []
        const did = messageDid(flow, a, results)
        if (!did) return [{ step: a.id, note: 'not known' }]
        const { sales, sales_per_message_sent, ...rest } = numbers(did)
        return [
          {
            step: a.id,
            ...rest,
            // The other versions of a test have sales of their own.
            ...(did.mainOnly
              ? {
                  note: 'Main version of a test only; its sales are not known.'
                }
              : { sales, sales_per_message_sent })
          }
        ]
      }
    )
  }
}

/** What comes in time, or null: the chat never waits long for a number. */
export function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    work,
    new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ms)
    })
  ]).finally(() => clearTimeout(timer))
}
