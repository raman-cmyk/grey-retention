import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  klaviyoClient,
  type KlaviyoClient,
  type KlaviyoTransport
} from './client'
import { readFlowDefinition } from './flow-definitions'
import {
  flowTextBody,
  flowsStartedByPath,
  journeyFlowBody,
  journeyFlowByNamePath,
  journeyFlowName,
  journeyFlowNowPath,
  journeyFlowStatusBody,
  journeyFlowStatusPath,
  onlyWhoAgreed,
  type JourneyFlowInput
} from './journey-flow'

vi.mock('server-only', () => ({}))

const key = 'pk_' + 'a'.repeat(34)
const flowId = '1a2b3c4d-0000-4000-8000-000000000901'
const input: JourneyFlowInput = {
  name: journeyFlowName('Left a cart', flowId),
  start: { type: 'metric' as 'metric' | 'list', id: 'MtrCart' },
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

const agreed = {
  conditions: [
    {
      type: 'profile-marketing-consent',
      consent: {
        channel: 'email',
        can_receive_marketing: true,
        consent_status: { subscription: 'subscribed' }
      }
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

  it('keeps out who is in the next flow along already (FLOW-108)', () => {
    const { definition } = journeyFlowBody({
      ...input,
      stopMetricIds: ['MtrOrd'],
      recentStops: { metricIds: ['MtrChk'], days: 2 }
    }).data.attributes
    expect(
      definition.profile_filter?.condition_groups.map(({ conditions: [c] }) => [
        c!.metric_id,
        c!.timeframe_filter
      ])
    ).toEqual([
      ['MtrOrd', { type: 'date', operator: 'flow-start' }],
      [
        'MtrChk',
        { type: 'date', operator: 'in-the-last', quantity: 2, unit: 'day' }
      ]
    ])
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

  it('counts orders, and waits for a product to be back (FLOW-114)', () => {
    const orders = (least: number, most: number | null) =>
      journeyFlowBody({
        ...input,
        stopMetricIds: [],
        orders: { metricIds: ['MtrOrd'], least, most }
      }).data.attributes.definition.profile_filter!.condition_groups.map(
        ({ conditions }) => conditions
      )
    const rule = (operator: string, value: number) => [
      [
        {
          type: 'profile-metric',
          metric_id: 'MtrOrd',
          measurement: 'count',
          measurement_filter: { type: 'numeric', operator, value },
          timeframe_filter: { type: 'date', operator: 'alltime' }
        }
      ]
    ]
    expect(orders(0, 0)).toEqual(rule('equals', 0))
    expect(orders(2, 2)).toEqual(rule('equals', 2))
    expect(orders(3, null)).toEqual(rule('greater-than', 2))
    // Not a number GROS can ask for in one rule, or no rule at all.
    expect(() => orders(1, 3)).toThrow()
    expect(() => orders(0, null)).toThrow()

    const { definition } = journeyFlowBody({
      ...input,
      restock: true,
      emails: [{ ...input.emails[0]!, afterHours: 0 }]
    }).data.attributes
    expect(definition.entry_action_id).toBe('gros-back')
    expect(definition.actions[0]).toEqual({
      temporary_id: 'gros-back',
      type: 'back-in-stock-delay',
      links: { next: 'gros-email-1' }
    })
    // Joining a list names no product to wait for.
    expect(() =>
      journeyFlowBody({
        ...input,
        restock: true,
        start: { type: 'list', id: 'LstNews' }
      })
    ).toThrow()
  })

  it('starts from a list, once per person (FLOW-109)', () => {
    const { definition } = journeyFlowBody({
      ...input,
      start: { type: 'list', id: 'LstNews' },
      reentryDays: null
    }).data.attributes
    expect(definition.triggers).toEqual([{ type: 'list', id: 'LstNews' }])
    expect(definition.reentry_criteria).toEqual({
      duration: 1,
      unit: 'alltime'
    })
  })

  /** Who gets each email. */
  const who = (over: Partial<JourneyFlowInput> = {}) =>
    journeyFlowBody({ ...input, ...over })
      .data.attributes.definition.actions.filter((a) => a.type === 'send-email')
      .map(
        (a) =>
          (a.data as { message: { additional_filters: unknown } }).message
            .additional_filters
      )

  it('sends every email only to people who agreed by then (FLOW-113)', () => {
    expect(who()).toEqual([
      { condition_groups: [agreed] },
      { condition_groups: [agreed] }
    ])
  })

  it('leaves out who has a running subscription (FLOW-113)', () => {
    const rule = (
      id: string,
      operator: string,
      time: object = { operator: 'alltime' }
    ) => ({
      type: 'profile-metric',
      metric_id: id,
      measurement: 'count',
      measurement_filter: { type: 'numeric', operator, value: 0 },
      timeframe_filter: { type: 'date', ...time }
    })
    const [first] = who({
      subscription: {
        started: ['MtrSub', 'MtrSb2'],
        cancelled: ['MtrEnd'],
        upcoming: ['MtrNxt']
      }
    })
    // Never started that one, or cancelled one.
    expect(first).toEqual({
      condition_groups: [
        ...['MtrSub', 'MtrSb2'].map((id) => ({
          conditions: [rule(id, 'equals'), rule('MtrEnd', 'greater-than')]
        })),
        {
          conditions: [
            rule('MtrNxt', 'equals', {
              operator: 'in-the-last',
              quantity: 35,
              unit: 'day'
            })
          ]
        },
        agreed
      ]
    })
    for (const subscription of [
      { started: ['a/b'], cancelled: [], upcoming: [] },
      { started: ['MtrSub'], cancelled: ['MtrSub'], upcoming: [] }
    ])
      expect(() => who({ subscription })).toThrow('Not a journey flow')
  })

  it('does not trust a test, whose other versions it does not read', async () => {
    const flow = await readBack((d) => {
      const definition = JSON.parse(d)
      const email = definition.actions[1]
      definition.actions[1] = {
        id: email.id,
        type: 'ab-test',
        links: email.links,
        data: { status: 'draft', main_action: { ...email, links: {} } }
      }
      return JSON.stringify(definition)
    })
    expect(flow.actions.get('gros-email-1')).toMatchObject({ kind: 'message' })
    expect(onlyWhoAgreed(flow)).toBe(false)
  })

  /** The flow as Klaviyo gives it back, read by GROS's own reader. */
  const readBack = (change: (definition: string) => string = (d) => d) => {
    const { definition } = journeyFlowBody(input).data.attributes
    const text = JSON.stringify(definition).replaceAll('temporary_id', 'id')
    return readFlowDefinition(
      {
        get: async () => ({
          data: {
            type: 'flow',
            id: 'Flw1',
            attributes: { name: 'x', definition: JSON.parse(change(text)) }
          }
        })
      } as unknown as KlaviyoClient,
      'Flw1'
    )
  }

  it('knows its own rule again, also with what Klaviyo adds to it', async () => {
    expect(onlyWhoAgreed(await readBack())).toBe(true)
    expect(
      onlyWhoAgreed(
        await readBack((d) =>
          d.replaceAll(
            '"subscription":"subscribed"',
            '"filters":null,"subscription":"subscribed"'
          )
        )
      )
    ).toBe(true)
  })

  it.each([
    [
      'one email without the rule',
      (d: string) => d.replace('"additional_filters"', '"x"')
    ],
    [
      'everyone Klaviyo may write to',
      (d: string) => d.replaceAll('"subscribed"', '"any"')
    ],
    ['no emails', (d: string) => d.replaceAll('"send-email"', '"send-sms"')],
    [
      'a test it cannot read',
      (d: string) => d.replace('"time-delay"', '"ab-test"')
    ]
  ])('does not take %s for that', async (_what, change) => {
    expect(onlyWhoAgreed(await readBack(change))).toBe(false)
  })

  it('waits after an order and stops on the next one (FLOW-111)', () => {
    const away = {
      ...input,
      start: { type: 'metric' as const, id: 'MtrOrd' },
      stopMetricIds: ['MtrOrd'],
      reentryDays: 0,
      emails: [
        { ...input.emails[0]!, afterHours: 4320 },
        { ...input.emails[1]!, afterHours: 4656 }
      ]
    }
    const { definition } = journeyFlowBody(away).data.attributes
    expect(definition.reentry_criteria).toEqual({ duration: 0, unit: 'day' })
    expect(definition.actions[0]!.data).toEqual({ unit: 'days', value: 180 })
    expect(definition.actions[2]!.data).toEqual({ unit: 'days', value: 14 })
    for (const over of [
      // A second order would end the wait and start no other.
      { reentryDays: 30 },
      { reentryDays: null },
      // The first email would go to the order that starts the flow.
      { emails: [{ ...input.emails[0]!, afterHours: 0 }] },
      { emails: [{ ...input.emails[0]!, afterHours: 5041 }] },
      { emails: [{ ...input.emails[0]!, afterHours: 5040, afterMinutes: 1 }] },
      { emails: [{ ...input.emails[0]!, afterMinutes: 60 }] },
      { emails: [{ ...input.emails[0]!, afterMinutes: 0.5 }] },
      {
        emails: [
          { ...input.emails[0]!, afterMinutes: 30 },
          { ...input.emails[1]!, afterHours: 1, afterMinutes: 30 }
        ]
      },
      { stopMetricIds: [], recentStops: { metricIds: ['MtrOrd'], days: 30 } }
    ])
      expect(() => journeyFlowBody({ ...away, ...over })).toThrow(
        'Not a journey flow'
      )
  })

  it.each([
    ['another name', { name: 'My flow' }],
    [
      'a start that is not an id',
      { start: { type: 'metric' as const, id: '../lists' } }
    ],
    [
      'a start of another type',
      { start: { type: 'segment' as unknown as 'list', id: 'SegOne' } }
    ],
    ['a stop that is the start', { stopMetricIds: ['MtrCart'] }],
    [
      'a recent stop that is a stop already',
      { recentStops: { metricIds: ['MtrOrd'], days: 2 } }
    ],
    [
      'recent days that end before the last email',
      { recentStops: { metricIds: ['MtrNew'], days: 1 } }
    ],
    ['a stop named twice', { stopMetricIds: ['MtrOrd', 'MtrOrd'] }],
    ['fewer than no days', { reentryDays: -1 }],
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

describe('turning a journey flow on or off (FLOW-104)', () => {
  it('builds Klaviyo’s Update Flow Status for one flow, live or draft only', () => {
    expect(journeyFlowStatusBody('Flw1', 'live')).toEqual({
      data: { type: 'flow', id: 'Flw1', attributes: { status: 'live' } }
    })
    expect(journeyFlowStatusBody('Flw1', 'draft')).toEqual({
      data: { type: 'flow', id: 'Flw1', attributes: { status: 'draft' } }
    })
    expect(() => journeyFlowStatusBody('Flw1', 'manual' as never)).toThrow()
    expect(() => journeyFlowStatusBody('a/b', 'live')).toThrow()
    expect(journeyFlowStatusPath('Flw1')).toBe('/api/flows/Flw1')
    expect(() => journeyFlowStatusPath('../metrics')).toThrow()
    expect(journeyFlowNowPath('Flw1')).toBe(
      '/api/flows/Flw1?fields[flow]=name,status,archived,trigger_type'
    )
    expect(() => journeyFlowNowPath('Flw1?x=1')).toThrow()
  })

  it('sends exactly that once writing is unlocked', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await c.setJourneyFlowStatus!('Flw1', 'live')
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'PATCH https://a.klaviyo.com/api/flows/Flw1'
    ])
    expect(JSON.parse(sent[0]!.body!)).toEqual(
      journeyFlowStatusBody('Flw1', 'live')
    )
  })

  it('changes nothing while locked, for another status, or through write()', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(c.setJourneyFlowStatus!('Flw1', 'live')).rejects.toMatchObject(
      { kind: 'write_locked' }
    )
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    await expect(
      c.setJourneyFlowStatus!('Flw1', 'manual' as never)
    ).rejects.toMatchObject({ kind: 'rejected' })
    await expect(c.setJourneyFlowStatus!('a/b', 'live')).rejects.toMatchObject({
      kind: 'rejected'
    })
    await expect(
      c.write(
        'PATCH',
        '/api/flows/Flw1',
        journeyFlowStatusBody('Flw1', 'live'),
        'flows:write'
      )
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(sent).toEqual([])
  })
})

describe('texts in a journey flow (FLOW-115)', () => {
  const body = flowTextBody(
    'Your cart is still here',
    "{{ event.URL|default:'https://store.example' }}"
  )
  const mixed: JourneyFlowInput = {
    ...input,
    emails: [
      { ...input.emails[0]!, afterHours: 0 },
      { ...input.emails[1]!, afterHours: 24 }
    ],
    texts: [
      { afterHours: 0, afterMinutes: 30, body },
      { afterHours: 25, afterMinutes: 15, body }
    ]
  }
  const actions = (over: Partial<JourneyFlowInput> = {}) =>
    journeyFlowBody({ ...mixed, ...over }).data.attributes.definition.actions

  it('puts each text at its own time between the emails', () => {
    expect(
      actions().map((a) => [
        a.temporary_id,
        a.type,
        (a.links as { next: string | null }).next
      ])
    ).toEqual([
      ['gros-email-1', 'send-email', 'gros-wait-2'],
      ['gros-wait-2', 'time-delay', 'gros-text-1'],
      ['gros-text-1', 'send-sms', 'gros-wait-3'],
      ['gros-wait-3', 'time-delay', 'gros-email-2'],
      ['gros-email-2', 'send-email', 'gros-wait-4'],
      ['gros-wait-4', 'time-delay', 'gros-text-2'],
      ['gros-text-2', 'send-sms', null]
    ])
    expect(
      actions()
        .filter((a) => a.type === 'time-delay')
        .map((a) => a.data)
    ).toEqual([
      { unit: 'minutes', value: 30 },
      { unit: 'hours', value: 23, secondary_value: 30 },
      { unit: 'hours', value: 1, secondary_value: 15 }
    ])
  })

  it('is a draft for people who agreed to texts, with quiet hours and the way out', () => {
    const sms = actions({
      textSmartSending: false,
      recentStops: { metricIds: ['MtrNew'], days: 3 }
    }).find((a) => a.type === 'send-sms')!
    expect(sms.data).toMatchObject({
      status: 'draft',
      message: {
        name: 'Text 1',
        body: "Your cart is still here\n{{ event.URL|default:'https://store.example' }}",
        add_org_prefix: true,
        add_opt_out_language: true,
        sms_quiet_hours_enabled: true,
        smart_sending_enabled: false,
        transactional: false,
        additional_filters: {
          condition_groups: [
            {
              conditions: [
                {
                  consent: {
                    ...agreed.conditions[0]!.consent,
                    channel: 'sms'
                  }
                }
              ]
            }
          ]
        }
      }
    })
    // Klaviyo refuses an id on a new text.
    expect(sms.data).not.toHaveProperty('message.id')
    // The emails keep their own rule and their own Smart Sending.
    expect(actions({ textSmartSending: false })[0]!.data).toMatchObject({
      message: {
        smart_sending_enabled: true,
        additional_filters: { condition_groups: [agreed] }
      }
    })
  })

  it('leaves a flow of emails exactly as it was', () => {
    expect(journeyFlowBody({ ...input, texts: [] })).toEqual(
      journeyFlowBody(input)
    )
    expect(JSON.stringify(journeyFlowBody(input))).not.toMatch(/sms|gros-text/)
  })

  it.each([
    ['a text at the time of an email', [{ afterHours: 24, body }]],
    ['a whole hour in minutes', [{ afterHours: 1, afterMinutes: 60, body }]],
    ['half a minute', [{ afterHours: 1, afterMinutes: 0.5, body }]],
    ['less than no time', [{ afterHours: -1, body }]],
    ['a text without a link', [{ afterHours: 1, body: 'Hi there' }]],
    [
      'words with a tag',
      [{ afterHours: 1, body: `{{ x }}\nhttps://a.example` }]
    ],
    [
      'a link that is not https',
      [{ afterHours: 1, body: 'Hi\nhttp://a.example' }]
    ],
    [
      'another tag as the link',
      [{ afterHours: 1, body: 'Hi\n{{ person.email }}' }]
    ],
    [
      'more than six messages',
      [1, 2, 3, 4, 5].map((afterHours) => ({ afterHours, body }))
    ],
    [
      'recent days that end before the last text',
      [{ afterHours: 80, body }],
      { recentStops: { metricIds: ['MtrNew'], days: 3 } }
    ],
    [
      'a text before the product is back',
      [{ afterHours: 0, body }],
      {
        restock: true,
        emails: [{ ...input.emails[0]!, afterHours: 1 }]
      }
    ]
  ] as [string, JourneyFlowInput['texts'], Partial<JourneyFlowInput>?][])(
    'refuses %s',
    (_what, texts, over = {}) => {
      expect(() => journeyFlowBody({ ...mixed, ...over, texts })).toThrow(
        'Not a journey flow'
      )
    }
  )

  const readBack = (change: (definition: string) => string = (d) => d) => {
    const { definition } = journeyFlowBody(mixed).data.attributes
    const text = JSON.stringify(definition).replaceAll('temporary_id', 'id')
    return readFlowDefinition(
      {
        get: async () => ({
          data: {
            type: 'flow',
            id: 'Flw1',
            attributes: { name: 'x', definition: JSON.parse(change(text)) }
          }
        })
      } as unknown as KlaviyoClient,
      'Flw1'
    )
  }
  it('asks each text for its own consent before a flow is turned on', async () => {
    expect(onlyWhoAgreed(await readBack())).toBe(true)
    // Agreeing to emails is not agreeing to texts, and the other way round.
    expect(
      onlyWhoAgreed(
        await readBack((d) => d.replace('"channel":"sms"', '"channel":"email"'))
      )
    ).toBe(false)
    expect(
      onlyWhoAgreed(
        await readBack((d) => d.replace('"channel":"email"', '"channel":"sms"'))
      )
    ).toBe(false)
    expect(
      onlyWhoAgreed(
        await readBack((d) => {
          const flow = JSON.parse(d)
          flow.profile_filter.condition_groups.push(agreed)
          for (const a of flow.actions)
            delete a.data.message?.additional_filters
          return JSON.stringify(flow)
        })
      )
    ).toBe(false)
  })
})
