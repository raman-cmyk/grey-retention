import { expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { klaviyoClient, type KlaviyoTransport } from './client'
import { readFlowTotals } from './flow-totals'

// ABT-001: who ordered is known for the whole, or not at all.
it('adds up the people who ordered, and never calls a missing number zero', async () => {
  const line = (message: string, ordered?: number) => ({
    groupings: {
      flow_id: 'F1',
      flow_message_id: message,
      send_channel: 'email'
    },
    statistics: {
      recipients: 10,
      delivered: 9,
      clicks_unique: 3,
      conversion_value: 50,
      ...(ordered === undefined ? {} : { conversion_uniques: ordered })
    }
  })
  let asked = ''
  const transport: KlaviyoTransport = async ({ body }) => {
    asked = body ?? ''
    return {
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: {
          type: 'flow-values-report',
          attributes: {
            results: [line('M1', 2), line('M1', 1), line('M2', 4), line('M2')]
          }
        },
        links: { next: null }
      })
    }
  }
  const totals = await readFlowTotals(
    klaviyoClient(`pk_${'0'.repeat(34)}`, { transport }),
    'Ord1',
    90
  )
  expect(asked).toContain('conversion_uniques')
  expect(totals?.messages?.get('M1')).toMatchObject({ sent: 20, ordered: 3 })
  expect(totals?.messages?.get('M2')).toMatchObject({ sent: 20 })
  expect(totals?.messages?.get('M2')).not.toHaveProperty('ordered')
})
