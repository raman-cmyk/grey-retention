import type { KlaviyoResponse, KlaviyoTransport } from './client'
import { flowReportPath, flowsPath } from './history'
import { metricsPath } from './catalog'

/**
 * FLOW-101: a made-up store's flows and events (revision 2026-10-15 shapes)
 * for the sample mode and the tests. No real account is in here. The names
 * are odd on purpose: a flow is recognised by what starts it. "Post purchase
 * v3" has a split inside a split.
 */
const json = (status: number, body: unknown): KlaviyoResponse => ({
  status,
  headers: { 'content-type': 'application/vnd.api+json' },
  body: JSON.stringify(body)
})
const notFound = json(404, { errors: [{ status: 404, code: 'not_found' }] })

/** Metric id: its name, who sends it, and hours since it last arrived. */
const metrics: Record<string, [name: string, from: string, hours: number]> = {
  MtrView: ['Viewed Product', 'API', 1],
  MtrSite: ['Active on Site', 'API', 1],
  MtrCart: ['Added to Cart', 'API', 2],
  MtrChk: ['Checkout Started', 'Shopify', 3],
  MtrOrd: ['Placed Order', 'Shopify', 5],
  MtrShip: ['Fulfilled Order', 'Shopify', 1100],
  MtrSub: ['Subscription started on Recharge', 'Recharge', 20],
  MtrBox: ['Order upcoming on Recharge', 'Recharge', 9],
  MtrRcv: ['Received Email', 'Klaviyo', 1]
}

const wait = (id: string, value: number, unit: string, next: string) => ({
  id,
  type: 'time-delay',
  links: { next },
  data: { unit, value }
})
const email = (id: string, subject: string, next: string | null) => ({
  id,
  type: 'send-email',
  links: { next },
  data: {
    status: 'live',
    message: { id: `M${id}`, subject_line: subject, template_id: `T${id}` }
  }
})
const sms = (id: string, body: string, next: string | null) => ({
  id,
  type: 'send-sms',
  links: { next },
  data: { status: 'live', message: { id: `M${id}`, body } }
})
const event = (metricId: string, operator: string) => ({
  type: 'profile-metric',
  metric_id: metricId,
  measurement: 'count',
  measurement_filter: { type: 'numeric', operator, value: 0 },
  timeframe_filter: { type: 'date', operator: 'flow-start' }
})
const never = (metricId: string) => ({
  condition_groups: [{ conditions: [event(metricId, 'equals')] }]
})
const split = (
  id: string,
  condition: unknown,
  yes: string | null,
  no: string | null
) => ({
  id,
  type: 'conditional-split',
  links: { next_if_true: yes, next_if_false: no },
  data: {
    profile_filter: { condition_groups: [{ conditions: [condition] }] }
  }
})

type SampleFlow = {
  name: string
  status: string
  trigger: { type: string; id: string }
  filter?: unknown
  entry: string
  actions: { id: string }[]
}
const flows: Record<string, SampleFlow> = {
  FlwWel: {
    name: 'New subs 2025 FINAL',
    status: 'live',
    trigger: { type: 'list', id: 'LstNews' },
    entry: 'W1',
    actions: [
      email('W1', 'Welcome in. Here is 10% off', 'W2'),
      wait('W2', 2, 'days', 'W3'),
      email('W3', 'How our mats are made', null)
    ]
  },
  FlwChk: {
    name: 'Checkout reminder (Jan)',
    status: 'live',
    trigger: { type: 'metric', id: 'MtrChk' },
    filter: never('MtrOrd'),
    entry: 'C1',
    actions: [
      wait('C1', 30, 'minutes', 'C2'),
      sms('C2', 'You were almost done. Finish your order here: [link]', 'C3'),
      wait('C3', 3, 'hours', 'C4'),
      email('C4', 'Your order is waiting', 'C5'),
      wait('C5', 1, 'days', 'C6'),
      email('C6', 'Did something go wrong?', null)
    ]
  },
  FlwPost: {
    name: 'Post purchase v3',
    status: 'live',
    trigger: { type: 'metric', id: 'MtrOrd' },
    entry: 'P1',
    actions: [
      email('P1', 'Thank you for your order', 'P2'),
      wait('P2', 5, 'days', 'P3'),
      split(
        'P3',
        {
          type: 'metric-property',
          metric_id: 'MtrOrd',
          field: 'Items',
          filter: { type: 'list', operator: 'contains', value: 'Bench mat' }
        },
        'P4',
        'P9'
      ),
      email('P4', 'Set up your mat in two minutes', 'P5'),
      wait('P5', 9, 'days', 'P6'),
      email('P6', 'How is the mat holding up?', 'P7'),
      split('P7', event('MtrOrd', 'greater-than'), null, 'P8'),
      email('P8', 'Chalk goes well with your mat', null),
      email('P9', 'Get more from your gear', null)
    ]
  },
  FlwWin: {
    name: 'comeback test',
    status: 'draft',
    trigger: { type: 'metric', id: 'MtrOrd' },
    filter: never('MtrOrd'),
    entry: 'B1',
    actions: [
      wait('B1', 60, 'days', 'B2'),
      email('B2', 'It has been a while', null)
    ]
  },
  FlwVip: {
    name: 'VIP by country',
    status: 'manual',
    trigger: { type: 'segment', id: 'SegVip' },
    entry: 'V1',
    actions: [
      {
        id: 'V1',
        type: 'multi-branch-split',
        links: null,
        data: {
          name: 'Country',
          branches: [
            {
              branch_id: 'us',
              name: 'United States',
              order: 0,
              links: { next: 'V2' }
            },
            {
              branch_id: 'uk',
              name: 'United Kingdom',
              order: 1,
              links: { next: 'V3' }
            },
            {
              branch_id: 'else',
              is_else: true,
              order: 2,
              links: { next: 'V4' }
            }
          ]
        }
      } as { id: string },
      email('V2', 'Early access for you', null),
      email('V3', 'Early access, shipped from the UK', null),
      sms('V4', 'You are first in line: [link]', null)
    ]
  }
}

const design = (subject: string) =>
  `<html><body style="margin:0;background:#ffffff;font-family:Arial,sans-serif;color:#1c1c1c"><div style="max-width:600px;margin:0 auto;padding:40px 32px;text-align:center"><p style="font-size:18px;font-weight:bold;margin:0 0 28px">Sample store</p><div style="height:260px;background:#e8dac0;border-radius:8px"></div><h1 style="font-size:28px;line-height:1.2;margin:28px 0 12px">${subject}</h1><p style="font-size:16px;line-height:1.5;margin:0 0 24px">We picked this out for you.</p><p style="display:inline-block;background:#1c1c1c;color:#ffffff;padding:14px 28px;margin:0">Take a look</p></div></body></html>`

/** The sample store's results over 30 days: sent, clicked and sales. */
const results: [
  flow: string,
  message: string,
  channel: string,
  sent: number,
  clicked: number,
  sales: number
][] = [
  ['FlwWel', 'W1', 'email', 840, 118, 3120],
  ['FlwChk', 'C2', 'sms', 210, 46, 1480],
  ['FlwChk', 'C4', 'email', 264, 31, 2265.5],
  ['FlwChk', 'C6', 'email', 201, 12, 640],
  ['FlwPost', 'P1', 'email', 510, 61, 905],
  ['FlwPost', 'P4', 'email', 190, 34, 0],
  ['FlwPost', 'P9', 'email', 302, 29, 410]
]
/** Klaviyo's answer for the range asked; any other question finds nothing. */
function report(body: string | undefined) {
  const asked = JSON.parse(body ?? '{}') as {
    data?: {
      attributes?: {
        timeframe?: { key?: string }
        conversion_metric_id?: string
      }
    }
  }
  const { timeframe, conversion_metric_id } = asked.data?.attributes ?? {}
  const days = Number(/^last_(7|30|90)_days$/.exec(timeframe?.key ?? '')?.[1])
  const known = days > 0 && conversion_metric_id === 'MtrOrd'
  const of = (n: number) => Math.round((n * days) / 30)
  return {
    data: {
      type: 'flow-values-report',
      attributes: {
        results: known
          ? results.map(([flow, message, channel, sent, clicked, sales]) => ({
              groupings: {
                flow_id: flow,
                flow_message_id: `M${message}`,
                send_channel: channel
              },
              statistics: {
                recipients: of(sent),
                delivered: of(sent),
                clicks_unique: of(clicked),
                conversion_value: of(sales)
              }
            }))
          : []
      }
    }
  }
}

/** The sample store's sign-up forms: one popup is live, one is off. */
const formOf = (
  name: string,
  status: string,
  trigger: string,
  says: string
) => ({
  name,
  status,
  definition: {
    versions: [
      {
        type: 'popup',
        status,
        specialties: trigger === 'back_in_stock' ? ['BACK_IN_STOCK'] : [],
        triggers: [{ type: trigger }],
        steps: [
          {
            columns: [
              {
                rows: [
                  {
                    blocks: [
                      { type: 'image', properties: {} },
                      {
                        type: 'html_text',
                        properties: { content: `<h1><span>${says}</span></h1>` }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  }
})
const forms: Record<string, ReturnType<typeof formOf>> = {
  FrmPop: formOf('Popup new 2', 'live', 'delay', 'Get 10% off your first mat'),
  FrmBis: formOf(
    'Back in stock',
    'live',
    'back_in_stock',
    'Tell me when it is back'
  ),
  FrmOld: formOf('Summer popup', 'draft', 'delay', 'Summer sale')
}
const formNumbers: Record<string, [views: number, submits: number]> = {
  FrmPop: [6240, 287],
  FrmBis: [94, 11]
}

export function recordedFlowsTransport(now: () => Date): KlaviyoTransport {
  return async ({ method, url, body }) => {
    const u = new URL(url)
    if (method === 'POST' && u.pathname === flowReportPath)
      return json(200, report(body))
    if (method === 'POST' && u.pathname === '/api/form-values-reports')
      return json(200, {
        data: {
          type: 'form-values-report',
          attributes: {
            results: Object.entries(formNumbers).map(
              ([id, [views, submits]]) => ({
                groupings: { form_id: id },
                statistics: { viewed_form: views, submits }
              })
            )
          }
        }
      })
    if (method !== 'GET') return notFound
    if (u.pathname === '/api/forms')
      return json(200, {
        data: Object.entries(forms).map(([id, { name, status }]) => ({
          type: 'form',
          id,
          attributes: { name, status }
        }))
      })
    if (u.pathname.startsWith('/api/forms/')) {
      const formId = u.pathname.split('/')[3] ?? ''
      const form = forms[formId]
      return form
        ? json(200, {
            data: {
              type: 'form',
              id: formId,
              attributes: { definition: form.definition }
            }
          })
        : notFound
    }
    const path = decodeURIComponent(u.pathname + u.search)
    if (path === flowsPath)
      return json(200, {
        data: Object.entries(flows).map(([id, f]) => ({
          type: 'flow',
          id,
          attributes: { name: f.name, status: f.status }
        }))
      })
    if (path === metricsPath)
      return json(200, {
        data: Object.entries(metrics).map(([id, [name, from]]) => ({
          type: 'metric',
          id,
          attributes: { name, integration: { name: from } }
        }))
      })
    if (u.pathname === '/api/events') {
      const metric = metrics[/metric_id,"(\w+)"/.exec(path)?.[1] ?? '']
      return json(200, {
        data: metric
          ? [
              {
                type: 'event',
                id: 'e1',
                attributes: {
                  datetime: new Date(
                    now().getTime() - metric[2] * 3_600_000
                  ).toISOString()
                }
              }
            ]
          : []
      })
    }
    const id = u.pathname.split('/')[3] ?? ''
    if (u.pathname.startsWith('/api/templates/')) {
      const message = Object.values(flows)
        .flatMap((f) => f.actions)
        .find((a) => `T${a.id}` === id) as ReturnType<typeof email> | undefined
      return message
        ? json(200, {
            data: {
              type: 'template',
              id,
              attributes: {
                editor_type: 'CODE',
                html: design(message.data.message.subject_line),
                text: null,
                updated: now().toISOString()
              }
            }
          })
        : notFound
    }
    const flow = u.pathname.startsWith('/api/flows/') ? flows[id] : undefined
    return flow
      ? json(200, {
          data: {
            type: 'flow',
            id,
            attributes: {
              name: flow.name,
              status: flow.status,
              archived: false,
              definition: {
                triggers: [flow.trigger],
                profile_filter: flow.filter ?? null,
                entry_action_id: flow.entry,
                actions: flow.actions
              }
            }
          }
        })
      : notFound
  }
}
