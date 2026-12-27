import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient, type KlaviyoTransport } from './client'
import {
  flowsStartedByPath,
  journeyFlowBody,
  journeyFlowByNamePath,
  journeyFlowName,
  type JourneyFlowInput
} from './journey-flow'

vi.mock('server-only', () => ({}))

const key = 'pk_' + 'a'.repeat(34)
const flowId = '1a2b3c4d-0000-4000-8000-000000000901'
const input: JourneyFlowInput = {
  name: journeyFlowName('Left a cart', flowId),
  startMetricId: 'MtrCart',
  stopMetricIds: ['MtrChk', 'MtrOrd'],
  reentryDays: 30,
  smartSending: true,
  fromEmail: 'hello@shop.example.com',
  fromLabel: 'Sample Store',
  emails: [
    {
      afterHours: 1,
      templateId: 'Tpl1',
      subject: 'Still thinking it over?',
      preview: 'Your cart is saved'
    },
    {
      afterHours: 24,
      templateId: 'Tpl2',
      subject: 'Questions before you order',
      preview: ''
    }
  ]
}

function recording(body = '{"data":{"type":"flow","id":"FlwNew"}}') {
  const sent: { method: string; url: string; body?: string }[] = []
  const transport: KlaviyoTransport = async (request) => {
    sent.push({ method: request.method, url: request.url, body: request.body })
    return { status: 201, headers: {}, body }
  }
  return { sent, transport }
}

afterEach(() => vi.unstubAllEnvs())

describe('the journey flow GROS makes in Klaviyo (FLOW-103)', () => {
  it('is named after GROS, the place and the GROS flow it was made for', () => {
    expect(input.name).toBe('GROS · Left a cart (1a2b3c4d)')
    expect(() => journeyFlowName('Left a cart', 'nope')).toThrow()
    expect(() => journeyFlowName('{{ x }}', flowId)).toThrow()
  })

  it('starts on the event, stops on each stop event, waits, and keeps every email a draft', () => {
    const { definition, name } = journeyFlowBody(input).data.attributes
    expect(name).toBe(input.name)
    expect(definition.triggers).toEqual([{ type: 'metric', id: 'MtrCart' }])
    // One group per stop event: Klaviyo joins groups with "and".
    expect(definition.profile_filter).toEqual({
      condition_groups: ['MtrChk', 'MtrOrd'].map((id) => ({
        conditions: [
          {
            type: 'profile-metric',
            metric_id: id,
            measurement: 'count',
            measurement_filter: {
              type: 'numeric',
              operator: 'equals',
              value: 0
            },
            timeframe_filter: { type: 'date', operator: 'flow-start' }
          }
        ]
      }))
    })
    expect(definition.reentry_criteria).toEqual({ duration: 30, unit: 'day' })
    expect(definition.entry_action_id).toBe('gros-wait-1')
    expect(
      definition.actions.map((a) => [
        a.temporary_id,
        a.type,
        (a.links as { next: string | null }).next
      ])
    ).toEqual([
      ['gros-wait-1', 'time-delay', 'gros-email-1'],
      ['gros-email-1', 'send-email', 'gros-wait-2'],
      ['gros-wait-2', 'time-delay', 'gros-email-2'],
      ['gros-email-2', 'send-email', null]
    ])
    // Email 2 is a day after the cart: 23 hours after email 1.
    expect(definition.actions.map((a) => a.data)).toMatchObject([
      { unit: 'hours', value: 1 },
      {
        status: 'draft',
        message: {
          subject_line: 'Still thinking it over?',
          preview_text: 'Your cart is saved',
          template_id: 'Tpl1',
          smart_sending_enabled: true,
          transactional: false,
          from_email: 'hello@shop.example.com',
          from_label: 'Sample Store'
        }
      },
      { unit: 'hours', value: 23 },
      { status: 'draft', message: { template_id: 'Tpl2' } }
    ])
    expect(JSON.stringify(journeyFlowBody(input))).not.toContain('"live"')
  })

  it('writes whole days as days, and an email at once with no wait before it', () => {
    const { definition } = journeyFlowBody({
      ...input,
      stopMetricIds: [],
      emails: [
        { ...input.emails[0]!, afterHours: 0 },
        { ...input.emails[1]!, afterHours: 48 }
      ]
    }).data.attributes
    expect(definition).not.toHaveProperty('profile_filter')
    expect(definition.entry_action_id).toBe('gros-email-1')
    expect(definition.actions.map((a) => a.temporary_id)).toEqual([
      'gros-email-1',
      'gros-wait-2',
      'gros-email-2'
    ])
    expect(definition.actions[1]!.data).toEqual({ unit: 'days', value: 2 })
  })

  it.each([
    ['another name', { name: 'My flow' }],
    ['a start that is not an id', { startMetricId: '../lists' }],
    ['a stop that is the start', { stopMetricIds: ['MtrCart'] }],
    ['a stop named twice', { stopMetricIds: ['MtrOrd', 'MtrOrd'] }],
    ['no way back in', { reentryDays: 0 }],
    ['no emails', { emails: [] }],
    ['emails out of order', { emails: [input.emails[1]!, input.emails[0]!] }],
    [
      'a template tag in a subject',
      { emails: [{ ...input.emails[0]!, subject: 'Hi {{ person.email }}' }] }
    ],
    [
      'a template that is not an id',
      { emails: [{ ...input.emails[0]!, templateId: 'a/b' }] }
    ],
    ['a sender that is not an address', { fromEmail: 'nobody' }],
    ['a sender name with a template tag', { fromLabel: 'Shop {{ x }}' }]
  ])('refuses %s', (_what, over) => {
    expect(() => journeyFlowBody({ ...input, ...over })).toThrow(
      'Not a journey flow'
    )
  })

  it('asks which flows an event starts, only for a Klaviyo id', () => {
    expect(flowsStartedByPath('MtrCart')).toBe(
      '/api/metrics/MtrCart/flow-triggers?fields[flow]=name,status,archived,trigger_type'
    )
    expect(() => flowsStartedByPath('a/b')).toThrow()
  })

  it('asks for a flow by its exact name, never with a name that ends the filter', () => {
    const path = journeyFlowByNamePath('GROS · Left a cart (1a2b3c4d)')
    const query = new URL(path, 'https://a.klaviyo.com').searchParams
    expect(path.startsWith('/api/flows?')).toBe(true)
    expect(query.get('filter')).toBe(
      'equals(name,"GROS · Left a cart (1a2b3c4d)")'
    )
    expect(() => journeyFlowByNamePath('x"),any(')).toThrow()
    expect(() => journeyFlowByNamePath('')).toThrow()
  })

  it('sends exactly this body once writing is unlocked', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await c.createJourneyFlow!(input)
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST https://a.klaviyo.com/api/flows'
    ])
    expect(JSON.parse(sent[0]!.body!)).toEqual(journeyFlowBody(input))
  })

  it('makes nothing while locked, nothing that is not this flow, and nothing through write()', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(c.createJourneyFlow!(input)).rejects.toMatchObject({
      kind: 'write_locked'
    })
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    await expect(
      c.createJourneyFlow!({ ...input, name: 'Anything' })
    ).rejects.toMatchObject({ kind: 'rejected' })
    await expect(
      c.write('POST', '/api/flows', journeyFlowBody(input), 'flows:write')
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(sent).toEqual([])
  })
})
