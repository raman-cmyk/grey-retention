import type { FlowRange, FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import type { FlowCard, JourneyMap, SlotKey } from './map'

/** FLOW-106: the flows that are on, and what they did. Pure. */

export type ListedFlow = FlowCard & {
  /** Where on the journey it is, in the owner's words. */
  place: string
  /** Its place's key; null for a flow without one. */
  slot: SlotKey | null
}

export const ranges: readonly FlowRange[] = [7, 30, 90]
export const defaultRange: FlowRange = 30
export const rangeOf = (value: unknown): FlowRange =>
  ranges.find((r) => String(r) === value) ?? defaultRange

export type LiveRow = ListedFlow & {
  /** Null: the numbers could not be read. */
  total: FlowTotal | null
}
export type LiveFlows = {
  rows: LiveRow[]
  /** FLOW-FIND-001: the flows in Klaviyo that are not on, by name. */
  drafts: ListedFlow[]
  /** All live flows together; null when one's numbers are not known. */
  total: FlowTotal | null
}

const none: FlowTotal = { sent: 0, delivered: 0, clicked: 0, sales: 0 }

export function liveFlows(
  journey: Pick<JourneyMap, 'stages' | 'other'> & {
    /** Flows whose steps could not be read; their status is known. */
    unread?: Pick<FlowCard, 'id' | 'name' | 'status'>[]
  },
  totals: Map<string, FlowTotal> | null,
  /** Flows whose numbers Klaviyo gave only in part. */
  unknown: ReadonlySet<string> = new Set()
): LiveFlows {
  const placed = journey.stages.flatMap((stage) =>
    stage.slots.flatMap((slot) =>
      slot.flows.map((flow) => ({
        ...flow,
        place: slot.name,
        slot: slot.key as SlotKey | null
      }))
    )
  )
  const all: ListedFlow[] = [
    ...placed,
    ...journey.other.map((flow) => ({
      ...flow,
      place: 'Your own flow',
      slot: null
    })),
    ...(journey.unread ?? []).map((flow) => ({
      ...flow,
      channels: [],
      place: 'Not checked yet',
      slot: null
    }))
  ]
  const rows = all
    .filter((flow) => flow.status === 'live')
    // Klaviyo leaves out a flow that sent nothing in the range.
    .map((flow) => ({
      ...flow,
      total:
        totals && !unknown.has(flow.id) ? (totals.get(flow.id) ?? none) : null
    }))
    .sort(
      (a, b) =>
        (b.total?.sales ?? 0) - (a.total?.sales ?? 0) ||
        (b.total?.sent ?? 0) - (a.total?.sent ?? 0) ||
        a.name.localeCompare(b.name)
    )
  return {
    rows,
    drafts: all
      .filter((flow) => flow.status !== 'live')
      .sort((a, b) => a.name.localeCompare(b.name)),
    total: rows.every((row) => row.total)
      ? rows.reduce(
          (sum, { total }) => ({
            sent: sum.sent + (total?.sent ?? 0),
            delivered: sum.delivered + (total?.delivered ?? 0),
            clicked: sum.clicked + (total?.clicked ?? 0),
            sales: sum.sales + (total?.sales ?? 0)
          }),
          none
        )
      : null
  }
}

/** The share of delivered messages that were clicked; null when none were. */
export const clickRate = ({ clicked, delivered }: FlowTotal) =>
  delivered > 0 ? clicked / delivered : null
