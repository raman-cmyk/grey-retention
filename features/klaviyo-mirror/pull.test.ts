// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { messagesPath } from '@/lib/providers/klaviyo/history'
import {
  countChanges,
  prunable,
  pullPlan,
  readMirror,
  resultsByMessage,
  toRow
} from './pull'

const now = Date.parse('2026-12-20T12:00:00Z')

function message(id: string, status: string, sendAt: string | null) {
  return {
    type: 'campaign-message',
    id,
    attributes: {
      definition: {
        name: `${id} (email)`,
        status,
        send_options: { send_time: sendAt, send_strategy: 'static' }
      },
      created: '2026-12-18T09:00:00Z'
    },
    relationships: {
      campaign: { data: { id: `C${id}` } },
      'campaign-variations': { data: [{ id: `V${id}` }] }
    }
  }
}
const included = (id: string) => [
  {
    type: 'campaign',
    id: `C${id}`,
    attributes: { definition: { name: `Campaign ${id}`, archived: false } }
  },
  {
    type: 'campaign-variation',
    id: `V${id}`,
    attributes: {
      definition: {
        details: {
          channel: 'email',
          subject: `Subject ${id}`,
          preview_text: null
        }
      }
    }
  }
]

/** A client that answers each status with one page holding one message. */
function fakeClient(answers: Record<string, unknown>) {
  const asked: string[] = []
  const client = {
    get: vi.fn(async (path: string) => {
      asked.push(path)
      const status = /equals\(status,"([a-z]+)"\)/.exec(path)?.[1] ?? ''
      return answers[status] ?? { data: [] }
    }),
    next: vi.fn(),
    write: vi.fn(),
    query: vi.fn()
  } as unknown as KlaviyoClient
  return { client, asked }
}

describe('the Klaviyo campaign mirror pull', () => {
  it('asks for every status, recent sent and cancelled ones only', async () => {
    const { client, asked } = fakeClient({
      draft: { data: [message('D1', 'draft', null)], included: included('D1') },
      sent: {
        data: [message('S1', 'sent', '2026-12-19T15:00:00Z')],
        included: included('S1')
      }
    })
    const read = await readMirror(client, 'light', now)
    expect(asked).toHaveLength(pullPlan.light.length)
    expect(asked[0]).toBe(messagesPath('draft', null))
    expect(asked[3]).toBe(messagesPath('sent', new Date(now - 14 * 86_400_000)))
    expect(read.messages.map((m) => [m.id, m.status, m.subject])).toEqual([
      ['D1', 'draft', 'Subject D1'],
      ['S1', 'sent', 'Subject S1']
    ])
    expect(read.complete).toMatchObject({ draft: true, sent: true })
  })

  it('stops asking when out of time, and then prunes nothing it did not read', async () => {
    const { client, asked } = fakeClient({})
    let calls = 0
    const read = await readMirror(client, 'full', now, () => calls++ < 2)
    expect(asked.length).toBeLessThan(pullPlan.full.length)
    expect(prunable(read)).not.toContain('sending')
  })

  it('keeps reading the other statuses when Klaviyo refuses one', async () => {
    const { client } = fakeClient({
      sent: {
        data: [message('S1', 'sent', '2026-12-19T15:00:00Z')],
        included: included('S1')
      }
    })
    const get = client.get as ReturnType<typeof vi.fn>
    const answer = get.getMockImplementation() as (
      path: string,
      scope: string
    ) => Promise<unknown>
    get.mockImplementation(async (path: string, scope: string) => {
      if (path.includes('"draft"'))
        throw new KlaviyoError('rejected', {
          endpoint: '/api/campaign-messages',
          status: 400,
          code: 'invalid',
          pointer: '/filter'
        })
      return answer(path, scope)
    })
    const read = await readMirror(client, 'light', now)
    expect(read.refused).toEqual(['draft:rejected:400:invalid:/filter'])
    expect(read.complete.draft).toBe(false)
    expect(prunable(read)).not.toContain('draft')
    expect(read.messages.map((m) => m.id)).toEqual(['S1'])
  })

  it('stops on a refused key, whatever status it was asking', async () => {
    const { client } = fakeClient({})
    ;(client.get as ReturnType<typeof vi.fn>).mockRejectedValue(
      new KlaviyoError('bad_key', { endpoint: '/api/campaign-messages' })
    )
    await expect(readMirror(client, 'light', now)).rejects.toMatchObject({
      kind: 'bad_key'
    })
  })

  it('prunes only open statuses that were read whole', () => {
    expect(
      prunable({
        messages: [],
        refused: [],
        complete: {
          draft: true,
          scheduled: false,
          sending: true,
          sent: true,
          cancelled: true
        }
      })
    ).toEqual(['draft', 'sending'])
  })

  it('counts new and changed campaigns, not ones that stayed the same', async () => {
    const { client } = fakeClient({
      draft: { data: [message('D1', 'draft', null)], included: included('D1') },
      scheduled: {
        data: [message('X1', 'scheduled', '2026-12-24T15:00:00Z')],
        included: included('X1')
      }
    })
    const read = await readMirror(client, 'light', now)
    const rows = read.messages.map((m) =>
      toRow('t1', m, '2026-12-20T12:00:00Z')
    )
    const same = rows.find((r) => r.message_id === 'D1')!
    expect(countChanges([same], rows)).toBe(1)
    expect(countChanges([{ ...same, status: 'scheduled' }], rows)).toBe(2)
  })

  it('keeps report results by campaign message, skipping odd ids', () => {
    const results = resultsByMessage([
      {
        groupings: { campaign_message_id: 'S1', campaign_id: 'CS1' },
        statistics: { recipients: 900, conversions: 4 }
      },
      { groupings: { campaign_message_id: 'bad id!' }, statistics: {} },
      { groupings: {}, statistics: { recipients: 3 } }
    ])
    expect([...results.keys()]).toEqual(['S1'])
    expect(results.get('S1')).toEqual({ recipients: 900, conversions: 4 })
  })
})
