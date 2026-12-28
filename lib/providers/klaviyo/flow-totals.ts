import 'server-only'
import { KlaviyoError, type KlaviyoClient } from './client'
import { flowReportPath, reportRows } from './history'

/**
 * FLOW-106: what each flow did over a date range, emails and texts
 * together. A question Klaviyo takes as a POST; nothing is written. Klaviyo
 * allows it 2 times a minute and 225 times a day, so the answer is
 * remembered (features/journey/read.ts).
 */
export const flowRanges = {
  7: 'last_7_days',
  30: 'last_30_days',
  90: 'last_90_days'
} as const
export type FlowRange = keyof typeof flowRanges

export const flowTotalStatistics = [
  'recipients',
  'delivered',
  'clicks_unique',
  'conversion_value'
] as const

export type FlowTotal = {
  /** Messages sent: one person can get more than one. */
  sent: number
  delivered: number
  clicked: number
  sales: number
}

export async function readFlowTotals(
  client: KlaviyoClient,
  placedOrderMetricId: string,
  range: FlowRange
): Promise<{
  flows: Map<string, FlowTotal>
  /** Flows with a number Klaviyo left out: unknown, never zero. */
  unknown: Set<string>
  /** False: an answer is missing that may belong to any flow. */
  complete: boolean
}> {
  if (!/^[A-Za-z0-9]{1,64}$/.test(placedOrderMetricId))
    throw new KlaviyoError('invalid_response', { endpoint: flowReportPath })
  const { rows, complete } = reportRows(
    await client.query(
      flowReportPath,
      {
        data: {
          type: 'flow-values-report',
          attributes: {
            statistics: flowTotalStatistics,
            timeframe: { key: flowRanges[range] },
            conversion_metric_id: placedOrderMetricId,
            group_by: ['flow_id', 'flow_message_id', 'send_channel']
          }
        }
      },
      'flows:read'
    ),
    flowReportPath
  )
  const flows = new Map<string, FlowTotal>()
  const unknown = new Set<string>()
  let whole = complete
  for (const { groupings, statistics } of rows) {
    const id = groupings.flow_id
    // Numbers of no flow may belong to one shown here.
    if (!id) {
      whole = false
      continue
    }
    if (flowTotalStatistics.some((key) => statistics[key] === undefined))
      unknown.add(id)
    const was = flows.get(id)
    const add = (key: (typeof flowTotalStatistics)[number], old = 0) =>
      old + (statistics[key] ?? 0)
    flows.set(id, {
      sent: add('recipients', was?.sent),
      delivered: add('delivered', was?.delivered),
      clicked: add('clicks_unique', was?.clicked),
      sales: add('conversion_value', was?.sales)
    })
  }
  return { flows, unknown, complete: whole }
}
