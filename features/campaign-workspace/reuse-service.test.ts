// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ mode: 'manual' }))
vi.mock('./delivery-store', () => ({
  campaignMode: async () => ({ mode: m.mode })
}))
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import type { DeliveryDb } from './delivery-store'
import { reuseCampaign, reuseProblem } from './reuse-service'

const ctx = {
  kind: 'client',
  tenantId: 'tenant',
  tenantRole: 'owner',
  timezone: 'America/New_York'
} as ClientRequestContext
const input = {
  op: 'schedule',
  key: '11111111-1111-4111-8111-111111111111',
  again: false,
  message: 'SENTMSG',
  audience: 'SEG90',
  date: '2099-01-05',
  time: '10:00',
  confirmed: true
}
const at = '2099-01-05T15:00:00.000Z'
const html = '<p>{{ first_name }}</p>{% unsubscribe %}'

/** One sent campaign, and whatever is made from it. */
function account(made?: { status: string; mark?: string }) {
  const writes: { path: string; body: Record<string, unknown> }[] = []
  const state = {
    status: made?.status ?? 'none',
    sendTime: made?.status === 'scheduled' ? at : null,
    ignoresSchedule: false
  }
  const message = (id: string, campaign: string, status: string) => ({
    data: {
      type: 'campaign-message',
      id,
      attributes: {
        definition: {
          status,
          send_options: { send_time: id === 'NEWMSG' ? state.sendTime : null }
        }
      },
      relationships: {
        campaign: { data: { id: campaign } },
        'campaign-variations': { data: [{ id: 'VAR' }] }
      }
    },
    included: [
      { type: 'campaign', id: campaign, attributes: { definition: {} } },
      {
        type: 'campaign-variation',
        id: 'VAR',
        attributes: {
          definition: {
            name: 'Email',
            details: {
              subject: 'Cyber Monday',
              preview_text: 'Last hours',
              template_id: 'TPL',
              from_email: 'hello@example.com',
              from_label: 'Example'
            }
          }
        }
      }
    ]
  })
  const campaign = (id: string, name: string, messages: string[]) => ({
    data: {
      type: 'campaign',
      id,
      attributes: { definition: { name } },
      relationships: {
        'campaign-audiences': { data: [{ id: 'AUD' }] },
        'campaign-messages': { data: messages.map((x) => ({ id: x })) }
      }
    }
  })
  const client = {
    get: vi.fn(async (path: string) => {
      if (path.startsWith('/api/campaign-messages/SENTMSG'))
        return message('SENTMSG', 'SENTCMP', 'sent')
      if (path.startsWith('/api/campaign-messages/NEWMSG'))
        return message('NEWMSG', 'NEWCMP', state.status)
      if (path.startsWith('/api/templates/TPL'))
        return { data: { attributes: { html, text: 'plain' } } }
      if (path.startsWith('/api/campaigns/SENTCMP'))
        return campaign('SENTCMP', 'G | Cyber', ['SENTMSG'])
      if (path.startsWith('/api/campaigns/NEWCMP'))
        return campaign(
          'NEWCMP',
          'G | Cyber · Jan 5',
          state.status === 'none' ? [] : ['NEWMSG']
        )
      if (decodeURIComponent(path).includes('created_at'))
        return {
          data: made
            ? [
                {
                  type: 'campaign',
                  id: 'NEWCMP',
                  attributes: {
                    definition: {
                      name: 'G | Cyber · Jan 5',
                      description: `GROS draft ${input.key}`
                    }
                  }
                }
              ]
            : []
        }
      return {
        data: [
          {
            type: 'campaign',
            id: 'SENTCMP',
            attributes: { definition: { name: 'G | Cyber' } },
            relationships: { 'campaign-audiences': { data: [{ id: 'AUD' }] } }
          }
        ],
        included: [
          {
            type: 'campaign-audience',
            id: 'AUD',
            attributes: {
              definition: { included: ['SEG90'], excluded: ['BUYERS'] }
            }
          }
        ],
        links: { next: null }
      }
    }),
    next: vi.fn(),
    query: vi.fn(),
    write: vi.fn(
      async (_m: string, path: string, body: Record<string, unknown>) => {
        writes.push({ path, body })
        if (path === '/api/templates')
          return { data: { type: 'template', id: 'NEWTPL' } }
        if (path === '/api/campaigns')
          return { data: { type: 'campaign', id: 'NEWCMP' } }
        state.status = 'draft'
        return { data: { type: 'campaign-message', id: 'NEWMSG' } }
      }
    ),
    scheduleMessage: vi.fn(async () => {
      if (state.ignoresSchedule) return
      state.status = 'scheduled'
      state.sendTime = at
    })
  }
  return { client, writes, state }
}
const window = vi.fn()
const run = (
  a: ReturnType<typeof account>,
  patch: object = {},
  who: Partial<ClientRequestContext> = {}
) =>
  reuseCampaign(
    { ...input, ...patch },
    { ...ctx, ...who } as ClientRequestContext,
    {} as DeliveryDb,
    {
      connect: async () => a.client,
      window,
      enabled: () => true,
      wait: async () => undefined
    }
  )

beforeEach(() => {
  vi.clearAllMocks()
  m.mode = 'manual'
  window.mockResolvedValue({})
})
describe('Use again', () => {
  it('schedules the same email, sender and left-out segments on the chosen day', async () => {
    const a = account()
    expect(await run(a)).toMatchObject({ state: 'scheduled' })
    expect(a.client.scheduleMessage).toHaveBeenCalledWith('NEWMSG', at)
    const sent = JSON.stringify(a.writes)
    const template = a.writes.find((w) => w.path === '/api/templates')!
    expect(template.body).toMatchObject({
      data: { attributes: { html, text: 'plain' } }
    })
    expect(sent).toContain('"included":["SEG90"],"excluded":["BUYERS"]')
    expect(sent).toContain('"subject":"Cyber Monday"')
    expect(sent).toContain('"preview_text":"Last hours"')
    expect(sent).toContain('"from_email":"hello@example.com"')
    expect(window).toHaveBeenCalledWith(
      {},
      'tenant',
      'America/New_York',
      at,
      'SEG90',
      undefined
    )
  })
  it('never makes or schedules a second campaign for the same choice', async () => {
    const a = account({ status: 'scheduled' })
    expect(await run(a, { again: true })).toMatchObject({ state: 'scheduled' })
    expect(a.writes).toEqual([])
    expect(a.client.scheduleMessage).not.toHaveBeenCalled()
  })
  it('goes on with the draft an earlier try left', async () => {
    const a = account({ status: 'draft' })
    expect(await run(a, { again: true })).toMatchObject({ state: 'scheduled' })
    expect(a.writes).toEqual([])
    expect(a.client.scheduleMessage).toHaveBeenCalledOnce()
  })
  it('a check only reads, even while the campaign is still a draft', async () => {
    const a = account({ status: 'draft' })
    expect(await run(a, { op: 'check', again: true })).toMatchObject({
      state: 'unknown'
    })
    expect(a.writes).toEqual([])
    expect(a.client.scheduleMessage).not.toHaveBeenCalled()
  })
  it('says unknown when Klaviyo does not confirm, or the answer was lost', async () => {
    const quiet = account()
    quiet.state.ignoresSchedule = true
    expect(await run(quiet)).toMatchObject({ state: 'unknown' })
    const lost = account()
    lost.client.scheduleMessage.mockRejectedValueOnce(
      new KlaviyoError('unavailable', { endpoint: 'x' })
    )
    expect(await run(lost)).toMatchObject({ state: 'unknown' })
    expect(lost.client.scheduleMessage).toHaveBeenCalledOnce()
  })
  it('makes nothing when the day is taken, campaigns are paused or it is not the owner', async () => {
    const a = account()
    window.mockRejectedValueOnce(new Error('Choose a free day.'))
    await expect(run(a)).rejects.toThrow('Choose a free day.')
    m.mode = 'paused'
    await expect(run(a)).rejects.toThrow('paused')
    m.mode = 'manual'
    await expect(run(a, {}, { tenantRole: 'member' } as never)).rejects.toThrow(
      'owner'
    )
    await expect(run(a, { date: '2020-01-05' })).rejects.toThrow('15 minutes')
    expect(a.writes).toEqual([])
  })
  it('says nothing was scheduled when Klaviyo refuses', () => {
    expect(
      reuseProblem(new KlaviyoError('rejected', { endpoint: 'x' }))
    ).toContain('Nothing was scheduled')
  })
})
