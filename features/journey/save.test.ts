import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  klaviyoClient,
  type KlaviyoResponse,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import type { BuiltFlow } from './built'
import { strangeTags, tagCartBlock } from './cart-block'
import { cartEventFields } from './cart-fields'
import type { SignalKey } from './map'
import { recipes, type FlowKind } from './recipes'
import {
  saveFlowToKlaviyo,
  savePorts,
  saveProblem,
  type SavePorts,
  type SaveResult
} from './save'

const flowId = '1a2b3c4d-0000-4000-8000-000000000901'
const name = 'GROS · Left a cart (1a2b3c4d)'
const picture = 'https://app.example/api/client-design/assets/a1'
const logo = 'https://app.example/api/client-design/assets/logo.png'
const footer = `<p>{{ organization.name }}<br>{{ organization.full_address }}<br>{% unsubscribe "Unsubscribe" %} {% manage_preferences "Preferences" %} {% web_view "View in browser" %}</p>`
const email = `<table><tr><td>
<img src="${logo}" alt="Sample Store" width="120">
<a data-gros-cart="link" href="https://store.example/products/bench-mat?utm_source=klaviyo"><img data-gros-cart="image" src="${picture}" alt="Bench mat on a bench" width="300"></a>
<p>You left <span data-gros-cart="name">Bench mat</span> behind.</p>
<p data-gros-cart="price">$48.00</p>
<a data-gros-cart="link" href="https://store.example/products/bench-mat?utm_source=klaviyo">Back to your cart</a>
${footer}
</td></tr></table>`
const site = 'https://store.example'
const fields = {
  name: 'AddedItemProductName',
  image: 'AddedItemImageURL',
  price: 'AddedItemPrice',
  link: 'AddedItemURL'
}
const cartEvent = {
  AddedItemProductName: 'Trail bottle',
  AddedItemImageURL: 'https://cdn.store.example/bottle.jpg',
  AddedItemPrice: 24,
  AddedItemURL: 'https://store.example/products/trail-bottle',
  $value: 24
}

const built = (over: Partial<BuiltFlow> = {}): BuiltFlow => ({
  id: flowId,
  kind: 'cart',
  name: 'Left a cart',
  ready: 2,
  save: null,
  emails: [1, 24].map((waitHours, i) => ({
    position: i + 1,
    waitHours,
    job: `00000000-0000-4000-8000-00000000091${i}`,
    state: 'ready' as const,
    title: `Email ${i + 1}`,
    subject: i ? 'Questions before you order' : 'Still thinking it over?',
    preview: 'Your cart is saved',
    problem: null,
    html: email
  })),
  ...over
})

/** The save row, with the database's own rules. */
function row() {
  const state = {
    state: null as null | 'saving' | 'paused' | 'failed' | 'saved',
    token: '',
    flow: null as string | null,
    note: '',
    progress: {} as Record<string, unknown>,
    claims: 0,
    /** What the click read, and what the owner changed it to since. */
    shown: [] as BuiltFlow['emails'],
    changed: null as BuiltFlow['emails'] | null
  }
  const ports: SavePorts = {
    async claim() {
      if (state.state === 'saving' || state.state === 'saved') return null
      state.state = 'saving'
      state.token = `tok-${++state.claims}`
      return { token: state.token, progress: structuredClone(state.progress) }
    },
    async current() {
      return state.changed ?? state.shown
    },
    async note(token, step) {
      if (state.state !== 'saving' || state.token !== token) return false
      // As note_journey_flow_save: every value is an object, merged into
      // the one already there.
      for (const [key, value] of Object.entries(step))
        if (value)
          state.progress[key] = {
            ...(state.progress[key] as object),
            ...value
          }
      return true
    },
    async finish(token, outcome, flow, note) {
      if (state.state !== 'saving' || state.token !== token) return false
      state.state = outcome
      state.flow ??= flow
      state.note = note
      return true
    }
  }
  return { state, ports }
}

type Sent = { method: string; path: string; body: unknown }
/** A made-up Klaviyo account that keeps what is made in it. */
function account(
  over: {
    flows?: {
      id: string
      name: string
      metric: string
      archived?: boolean
      /** What it does; none: only its trigger is known. */
      actions?: Record<string, unknown>[]
      /** Who gets it. */
      profile_filter?: unknown
    }[]
    /** Text messaging in this account: set up, switched off, or not readable. */
    sms?: 'active' | 'disabled'
    /** What Klaviyo answers about text messaging instead: busy, or a dead key. */
    smsFails?: 401 | 429 | 503
    /** Events the store does not send. */
    without?: string[]
    /** More events the store sends. */
    more?: [string, string, string][]
    events?: Record<string, unknown>[]
    /** Answers before the account's own, by "METHOD /path". */
    first?: (sent: Sent) => KlaviyoResponse | 'lost' | 'odd' | null
  } = {}
) {
  const made = {
    flows: [...(over.flows ?? [])],
    templates: [] as { id: string; name: string; html: string }[],
    images: [] as string[]
  }
  const sent: Sent[] = []
  const json = (status: number, body: unknown): KlaviyoResponse => ({
    status,
    headers: {},
    body: JSON.stringify(body)
  })
  const transport: KlaviyoTransport = async (request) => {
    const url = new URL(request.url)
    const path = decodeURIComponent(url.pathname + url.search)
    const body = request.body ? JSON.parse(request.body) : null
    const call = { method: request.method, path, body }
    sent.push(call)
    const early = over.first?.(call) ?? null
    const lost = early === 'lost'
    const odd = early === 'odd'
    if (early && !lost && !odd) return early
    const answer = (): KlaviyoResponse => {
      const at = `${request.method} ${url.pathname}`
      if (at === 'GET /api/metrics')
        return json(200, {
          data: [
            ['MtrCart', 'Added to Cart', 'API'],
            ['MtrChk', 'Checkout Started', 'Shopify'],
            ['MtrOrd', 'Placed Order', 'Shopify'],
            ['MtrRcv', 'Received Email', 'Klaviyo'],
            ...(over.more ?? [])
          ]
            .filter(([id]) => !over.without?.includes(id!))
            .map(([id, metric, from]) => ({
              type: 'metric',
              id,
              attributes: { name: metric, integration: { name: from } }
            })),
          links: { next: null }
        })
      const one = /^\/api\/flows\/(\w+)$/.exec(url.pathname)
      const flow = made.flows.find((f) => f.id === one?.[1])
      if (request.method === 'GET' && flow)
        return json(200, {
          data: {
            type: 'flow',
            id: flow.id,
            attributes: {
              name: flow.name,
              status: 'draft',
              definition: {
                triggers: [
                  {
                    type: flow.metric.startsWith('Lst') ? 'list' : 'metric',
                    id: flow.metric
                  }
                ],
                profile_filter: flow.profile_filter ?? null,
                entry_action_id: flow.actions?.[0]?.id ?? null,
                actions: flow.actions ?? []
              }
            }
          }
        })
      if (at === 'GET /api/lists')
        return json(200, {
          data: [
            ['LstNews', 'Newsletter'],
            ['LstVip', 'VIP']
          ]
            .filter(
              ([id]) => url.searchParams.get('filter') === `equals(id,"${id}")`
            )
            .map(([id, list]) => ({
              type: 'list',
              id,
              attributes: { name: list, opt_in_process: 'single_opt_in' }
            })),
          links: { next: null }
        })
      const started = /^\/api\/(?:metrics|lists)\/(\w+)\/flow-triggers$/.exec(
        url.pathname
      )
      if (request.method === 'GET' && started)
        return json(200, {
          data: made.flows
            .filter((f) => f.metric === started[1])
            .map((f) => ({
              type: 'flow',
              id: f.id,
              attributes: {
                name: f.name,
                status: 'draft',
                archived: !!f.archived
              }
            }))
        })
      if (at === 'GET /api/flows') {
        const wanted = /equals\(name,"([^"]*)"\)/.exec(
          url.searchParams.get('filter') ?? ''
        )?.[1]
        return json(200, {
          data: made.flows
            .filter((f) => f.name === wanted)
            .map((f) => ({
              type: 'flow',
              id: f.id,
              attributes: {
                name: f.name,
                status: 'draft',
                archived: !!f.archived
              }
            }))
        })
      }
      if (at === 'GET /api/events')
        return json(200, {
          data: (over.events ?? [cartEvent, cartEvent]).map((props, i) => ({
            type: 'event',
            id: `Ev${i}`,
            attributes: {
              datetime: '2026-12-27T10:00:00+00:00',
              event_properties: props
            }
          })),
          links: { next: null }
        })
      if (at === 'POST /api/images') {
        made.images.push(body.data.attributes.import_from_url)
        return json(201, {
          data: {
            type: 'image',
            id: `Img${made.images.length}`,
            attributes: {
              image_url: `https://d3k81ch9hvuctc.cloudfront.net/img${made.images.length}.png`
            }
          }
        })
      }
      if (at === 'GET /api/templates')
        return json(200, {
          data: made.templates.map((t) => ({
            type: 'template',
            id: t.id,
            attributes: { name: t.name }
          }))
        })
      if (at === 'POST /api/templates') {
        const id = `Tpl${made.templates.length + 1}`
        made.templates.push({ id, ...body.data.attributes })
        return json(201, { data: { type: 'template', id } })
      }
      if (at === 'GET /api/accounts')
        return json(200, {
          data: [
            {
              id: 'Acc1',
              attributes: {
                contact_information: {
                  default_sender_email: 'hello@shop.example.com',
                  default_sender_name: 'Sample Store'
                }
              }
            }
          ]
        })
      if (at.startsWith('GET /api/text-messaging') && over.smsFails)
        return json(over.smsFails, { errors: [{ code: 'no' }] })
      if (at === 'GET /api/text-messaging-configurations/Acc1' && over.sms)
        return json(200, {
          data: {
            id: 'Acc1',
            attributes: {
              status: over.sms,
              org_prefix: 'Sample Store',
              opt_out_language: 'Reply STOP to opt out'
            }
          }
        })
      if (at === 'GET /api/text-messaging-senders')
        return json(200, {
          data: [
            {
              id: 'Snd1',
              attributes: {
                status: 'active',
                sender_details: { country: 'US' },
                sender_identifier: '+15550100'
              },
              relationships: {
                'text-messaging-sender-registration': { data: { id: 'Reg1' } }
              }
            }
          ],
          included: [
            {
              type: 'text-messaging-sender-registration',
              id: 'Reg1',
              attributes: { status: 'approved' }
            }
          ]
        })
      if (at === 'POST /api/flows') {
        const id = `Flw${made.flows.length + 1}`
        made.flows.push({
          id,
          name: body.data.attributes.name,
          metric: body.data.attributes.definition.triggers[0].id
        })
        return json(201, { data: { type: 'flow', id } })
      }
      return json(404, { errors: [{ code: 'not_found' }] })
    }
    const real = answer()
    // The request arrived and was done, but its answer never came back.
    if (lost) return json(503, { errors: [{ code: 'unavailable' }] })
    // Done, and answered with something that is not a flow.
    return odd ? json(201, { data: { type: 'thing' } }) : real
  }
  const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
    transport,
    maxWaits: 0
  })
  const writes = () =>
    sent.filter((s) => s.method !== 'GET').map((s) => `${s.method} ${s.path}`)
  return { client, made, sent, writes }
}

const save = (
  a: ReturnType<typeof account>,
  r: ReturnType<typeof row>,
  over: Partial<Parameters<typeof saveFlowToKlaviyo>[0]> = {}
) => {
  const flow = over.flow ?? built()
  r.state.shown = flow.emails
  return saveFlowToKlaviyo({
    store: { site },
    client: a.client,
    ports: r.ports,
    ...over,
    flow
  })
}

beforeEach(() => vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked'))
afterEach(() => vi.unstubAllEnvs())

describe('the product fields of a store’s own cart event', () => {
  it('uses a field only when every recent event carries a usable value', () => {
    expect(
      cartEventFields([{ props: cartEvent }, { props: cartEvent }])
    ).toEqual(fields)
    expect(
      cartEventFields([
        { props: cartEvent },
        {
          props: { ...cartEvent, AddedItemImageURL: 'http://plain.example/a' }
        },
        { props: { ...cartEvent, AddedItemPrice: 'free' } }
      ])
    ).toEqual({ name: fields.name, link: fields.link })
    expect(cartEventFields([])).toEqual({})
    expect(cartEventFields([{ props: { something: 'else' } }])).toEqual({})
  })

  it('knows the other names stores use', () => {
    expect(
      cartEventFields([
        {
          props: {
            'Product Name': 'Trail bottle',
            ImageURL: 'https://cdn.store.example/b.jpg',
            URL: 'https://store.example/p/b',
            Price: '24.00'
          }
        }
      ])
    ).toEqual({
      name: 'Product Name',
      image: 'ImageURL',
      link: 'URL',
      price: 'Price'
    })
  })

  // FLOW-108
  const line = {
    title: 'Trail bottle',
    price: '24.00',
    product: { images: [{ src: 'https://cdn.store.example/b.jpg' }] }
  }
  const checkout = {
    checkout_url: 'https://store.example/checkouts/abc/recover?key=1',
    line_items: [line, { title: 'Bench mat', price: '48.00' }]
  }
  const checkoutFields = {
    name: 'extra.line_items.0.title',
    image: 'extra.line_items.0.product.images.0.src',
    link: 'extra.checkout_url'
  }

  // No price: it is a number in the shopper's own currency (FLOW-110).
  it('finds the first product and the way back inside a checkout', () => {
    expect(
      cartEventFields([{ props: { extra: checkout } }], 'checkout')
    ).toEqual(checkoutFields)
    // Klaviyo's API may name the same part `$extra`; the tag stays `extra`.
    expect(
      cartEventFields([{ props: { $extra: checkout } }], 'checkout')
    ).toEqual(checkoutFields)
    // Klaviyo's guide for a store that sends its own events.
    expect(
      cartEventFields(
        [
          {
            props: {
              CheckoutURL: 'https://store.example/checkout',
              Items: [
                {
                  ProductName: 'Trail bottle',
                  ImageURL: 'https://cdn.store.example/b.jpg',
                  ItemPrice: 24
                }
              ]
            }
          }
        ],
        'checkout'
      )
    ).toEqual({
      name: 'Items.0.ProductName',
      image: 'Items.0.ImageURL',
      link: 'CheckoutURL'
    })
    // A cart event is never read as a checkout, nor the other way around.
    expect(cartEventFields([{ props: { extra: checkout } }], 'cart')).toEqual(
      {}
    )
    expect(cartEventFields([{ props: cartEvent }], 'checkout')).toEqual({})
  })

  it('finds the first product of an order, with no price and no way back to a checkout', () => {
    expect(cartEventFields([{ props: { extra: checkout } }], 'order')).toEqual({
      name: checkoutFields.name,
      image: checkoutFields.image
    })
    expect(
      cartEventFields(
        [
          {
            props: {
              Items: [
                {
                  ProductName: 'Trail bottle',
                  ProductURL: 'https://store.example/p/b',
                  ItemPrice: 24
                }
              ]
            }
          }
        ],
        'order'
      )
    ).toEqual({ name: 'Items.0.ProductName', link: 'Items.0.ProductURL' })
  })

  it('never puts two products of a checkout together', () => {
    // One list has the name, another list only a picture and a price.
    expect(
      cartEventFields(
        [
          {
            props: {
              extra: { line_items: [{ title: 'Trail bottle' }] },
              Items: [
                { ImageURL: 'https://cdn.store.example/m.jpg', ItemPrice: 48 }
              ]
            }
          }
        ],
        'checkout'
      )
    ).toEqual({ name: 'extra.line_items.0.title' })
    // An event with an empty list, or a list that is not one.
    for (const line_items of [[], null, 'x'])
      expect(
        cartEventFields([{ props: { extra: { line_items } } }], 'checkout')
      ).toEqual({})
  })

  it('takes a price that is already written out as it is', () => {
    const viewed = {
      Name: 'Bench mat',
      URL: 'https://store.example/products/bench-mat',
      Price: '$1,048.00'
    }
    const found = { name: 'Name', link: 'URL', priceText: 'Price' }
    expect(cartEventFields([{ props: viewed }], 'browse')).toEqual(found)
    expect(
      cartEventFields([{ props: { ...viewed, Price: '48,00 €' } }], 'browse')
    ).toEqual(found)
    for (const Price of ['$0.00', 'free', '<b>$4</b>', '{{ x }}4', ''])
      expect(
        cartEventFields([{ props: { ...viewed, Price } }], 'browse')
      ).toEqual({ name: 'Name', link: 'URL' })
    const html = tagCartBlock(email, {
      fields: found,
      name: 'your item',
      link: site
    })!
    expect(html).toContain(
      `{% if event|lookup:'Price' %}<p data-gros-cart="price">{{ event|lookup:'Price' }}</p>{% endif %}`
    )
    expect(strangeTags(html, found)).toEqual([])
  })

  it('writes and knows a tag for a place inside the event', () => {
    const placed = { ...checkoutFields, price: 'extra.line_items.0.price' }
    const html = tagCartBlock(email, {
      fields: placed,
      name: 'your item',
      link: site
    })!
    expect(html).toContain(
      `href="{{ event.extra.checkout_url|default:'https://store.example' }}"`
    )
    expect(html).toContain(
      `{% if event.extra.line_items.0.product.images.0.src %}<a data-gros-cart="link"`
    )
    expect(html).toContain(
      `\${{ event.extra.line_items.0.price|floatformat:2 }}`
    )
    expect(html).not.toMatch(/Bench mat|bench-mat|48\.00|assets\/a1/)
    expect(strangeTags(html, placed)).toEqual([])
    // The dots are dots, not "any character".
    expect(
      strangeTags('{{ eventXextra.checkout_url }}', checkoutFields)
    ).toHaveLength(1)
    for (const bad of [
      'extra.__class__',
      'extra..x',
      'extra.x|safe',
      "extra.x'",
      'extra.x }}'
    ])
      expect(
        tagCartBlock(email, {
          fields: { name: bad },
          name: 'your item',
          link: site
        })
      ).toBeNull()
  })
})

describe('the email as it is saved in Klaviyo', () => {
  it('writes the reader’s own product at the marked places only', () => {
    const html = tagCartBlock(email, { fields, name: 'your item', link: site })!
    expect(html).toContain(
      `{% if event|lookup:'AddedItemImageURL' %}<a data-gros-cart="link" href="{{ event|lookup:'AddedItemURL'|default:'https://store.example' }}"><img data-gros-cart="image" src="{{ event|lookup:'AddedItemImageURL' }}" alt="{{ event|lookup:'AddedItemProductName'|default:'your item' }}" width="300"></a>{% endif %}`
    )
    expect(html).toContain(
      `<span data-gros-cart="name">{{ event|lookup:'AddedItemProductName'|default:'your item' }}</span>`
    )
    expect(html).toContain(
      `{% if event|lookup:'AddedItemPrice' %}<p data-gros-cart="price">\${{ event|lookup:'AddedItemPrice'|floatformat:2 }}</p>{% endif %}`
    )
    // Nothing of the stand-in is left, and the rest is untouched.
    expect(html).not.toMatch(/Bench mat|bench-mat|48\.00|assets\/a1/)
    expect(html).toContain(`<img src="${logo}" alt="Sample Store" width="120">`)
    expect(html).toContain(footer)
    expect(strangeTags(html, fields)).toEqual([])
  })

  it('uses the plain version of a part whose field the store does not send', () => {
    const html = tagCartBlock(email, {
      fields: { name: fields.name },
      name: 'your item',
      link: site
    })!
    expect(html).not.toContain('<img data-gros-cart')
    expect(html).not.toContain('data-gros-cart="price"')
    expect(html).toContain(
      '<a data-gros-cart="link" href="https://store.example">Back to your cart</a>'
    )
    expect(strangeTags(html, { name: fields.name })).toEqual([])
    const none = tagCartBlock(email, {
      fields: {},
      name: 'your item',
      link: site
    })!
    expect(none).toContain('<span data-gros-cart="name">your item</span>')
    expect(none).not.toContain('event|')
  })

  it('keeps a condition whole when two swapped parts touch', () => {
    const html = tagCartBlock(
      `<img data-gros-cart="image" src="${picture}" alt="x"><p data-gros-cart="price">48,00 €</p><span data-gros-cart="name">Bench mat</span>`,
      { fields, name: 'your item', link: site }
    )!
    expect(html).toBe(
      `{% if event|lookup:'AddedItemImageURL' %}<img data-gros-cart="image" src="{{ event|lookup:'AddedItemImageURL' }}" alt="{{ event|lookup:'AddedItemProductName'|default:'your item' }}">{% endif %}{% if event|lookup:'AddedItemPrice' %}<p data-gros-cart="price">{{ event|lookup:'AddedItemPrice'|floatformat:2 }} €</p>{% endif %}<span data-gros-cart="name">{{ event|lookup:'AddedItemProductName'|default:'your item' }}</span>`
    )
  })

  it('writes no tag from a field name, a name or a link that could end one', () => {
    for (const bad of [
      {
        fields: { name: "x'}}{% include 'y' %}" },
        name: 'your item',
        link: site
      },
      { fields, name: "it'}}", link: site },
      { fields, name: 'your item', link: "https://a.example/'}}" },
      { fields, name: 'your item', link: 'http://a.example' }
    ])
      expect(tagCartBlock(email, bad)).toBeNull()
  })

  it('does not save an email with a marked part it cannot rewrite', () => {
    // The stand-in would be shown to every reader.
    for (const part of [
      '<span data-gros-cart="name">Bench <b>mat</b></span>',
      '<a data-gros-cart="link">Back</a>',
      '<td data-gros-cart="image">x</td>'
    ])
      expect(
        tagCartBlock(`<table><tr><td>${part}</td></tr></table>`, {
          fields,
          name: 'your item',
          link: site
        })
      ).toBeNull()
  })

  it('names a comment tag and a tag that never closes', () => {
    expect(strangeTags('a {# hidden #} b', fields)).toHaveLength(1)
    expect(strangeTags(`${footer}<p>{{ person.email</p>`, fields)).toHaveLength(
      1
    )
    expect(strangeTags('{% if x', fields)).toHaveLength(1)
  })

  it('names every tag that is neither the footer’s nor its own', () => {
    expect(
      strangeTags(`${footer}{{ person.email }}{% include 'x' %}`, fields)
    ).toEqual(['{{ person.email }}', "{% include 'x' %}"])
    // A field the store was not found to send is not GROS's tag either.
    expect(
      strangeTags(`{{ event|lookup:'AddedItemURL' }}`, { name: fields.name })
    ).toHaveLength(1)
  })
})

describe('what stops a save before anything is asked of Klaviyo', () => {
  it.each([
    ['an email is not ready', built({ ready: 1 }), site, 'Not every email'],
    ['the store has no site', built(), null, 'website'],
    [
      'a subject holds a tag',
      built({
        emails: built().emails.map((e) => ({ ...e, subject: 'Hi {{ x }}' }))
      }),
      site,
      'reads as code'
    ],
    [
      'an email holds another tag',
      built({
        emails: built().emails.map((e) => ({
          ...e,
          html: `${email}{{ person.email }}`
        }))
      }),
      site,
      'code GROS does not allow'
    ],
    [
      'the footer is missing',
      built({
        emails: built().emails.map((e) => ({
          ...e,
          html: email.replace(footer, '')
        }))
      }),
      site,
      'Email 1 cannot be saved'
    ]
  ])('%s', (_what, flow, store, words) => {
    expect(saveProblem(flow, { site: store })).toContain(words)
  })

  it('refuses times that are not this flow, before anything is claimed (FLOW-118)', () => {
    const late = built()
    late.emails[1]!.waitHours = 30 * 24
    expect(saveProblem(late, { site })).toContain('within 30 days')
  })

  it('sends an email after minutes when the owner chose that (FLOW-118)', async () => {
    const soon = built()
    Object.assign(soon.emails[0]!, { waitHours: 0, waitMinutes: 30 })
    const a = account({ events: [cartEvent] })
    expect((await save(a, row(), { flow: soon })).state).toBe('saved')
    const body = JSON.stringify(a.sent.find((s) => s.path === '/api/flows'))
    expect(body).toContain('{"unit":"minutes","value":30}')
    expect(body).toContain('{"unit":"hours","value":23,"secondary_value":30}')
  })

  it.each([
    ['the design', { html: '<p>Before</p>' }],
    ['only the subject', { subject: 'The subject from before' }],
    ['only the preview', { preview: 'The preview from before' }],
    ['a change asked for just now', { state: 'waiting' as const }],
    ['the time it goes out (FLOW-118)', { waitHours: 48 }]
  ])(
    'writes nothing when %s changed after the click',
    async (_what, change) => {
      const a = account({ events: [cartEvent] })
      const r = row()
      r.state.changed = built().emails.map((e) =>
        e.position === 2 ? { ...e, ...change } : e
      )
      expect(await save(a, r)).toMatchObject({
        state: 'paused',
        note: 'An email changed while you clicked. Click Save again.'
      })
      expect(a.made.templates).toEqual([])
      expect(a.made.flows).toEqual([])
    }
  )

  it('claims nothing then', async () => {
    const a = account()
    const r = row()
    const result = await save(a, r, { store: { site: null } })
    expect(result.state).toBe('refused')
    expect(r.state.claims).toBe(0)
    expect(a.sent).toEqual([])
  })
})

describe('saving a built flow in Klaviyo as a draft (FLOW-103)', () => {
  it('saves the flow with the store’s Smart Sending choice, on unless told otherwise', async () => {
    const smart = async (over: { smartSending?: boolean }) => {
      const a = account()
      expect((await save(a, row(), over)).state).toBe('saved')
      const body = JSON.stringify(
        a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!.body
      )
      return [...body.matchAll(/"smart_sending_enabled":(true|false)/g)].map(
        (m) => m[1]
      )
    }
    expect(await smart({})).toEqual(['true', 'true'])
    expect(await smart({ smartSending: false })).toEqual(['false', 'false'])
  })

  it('moves the pictures, makes one template per email, then one draft flow, and records it', async () => {
    const a = account()
    const r = row()
    const result = await save(a, r)
    expect(result).toEqual({ state: 'saved', flowId: 'Flw1', note: '' })
    expect(r.state).toMatchObject({ state: 'saved', flow: 'Flw1' })
    expect(a.writes()).toEqual([
      'POST /api/images',
      'POST /api/templates',
      'POST /api/templates',
      'POST /api/flows'
    ])
    // The reader's own picture is never moved: Klaviyo fills it per reader.
    expect(a.made.images).toEqual([logo])
    // Each template is named for exactly the HTML it holds.
    expect(a.made.templates.map((t) => t.name.slice(0, -13))).toEqual([
      'GROS Left a cart 1a2b3c4d email 1',
      'GROS Left a cart 1a2b3c4d email 2'
    ])
    for (const t of a.made.templates)
      expect(t.name).toMatch(/^[A-Za-z0-9 ]+ [0-9a-f]{12}$/)
    // Only the newest few events are asked for.
    expect(
      a.sent.find((x) => x.path.startsWith('/api/events'))!.path
    ).toContain('page[size]=10')
    const html = a.made.templates[0]!.html
    expect(html).toContain('https://d3k81ch9hvuctc.cloudfront.net/img1.png')
    expect(html).toContain(
      "{{ event|lookup:'AddedItemProductName'|default:'your item' }}"
    )
    expect(html).not.toMatch(/Bench mat|app\.example/)
    const flow = a.sent.find((s) => s.path === '/api/flows')!.body as {
      data: {
        attributes: {
          name: string
          definition: {
            triggers: unknown
            profile_filter: { condition_groups: unknown[] }
            reentry_criteria: unknown
            actions: { type: string; data: { status?: string } }[]
          }
        }
      }
    }
    const { definition } = flow.data.attributes
    expect(flow.data.attributes.name).toBe(name)
    expect(definition.triggers).toEqual([{ type: 'metric', id: 'MtrCart' }])
    expect(definition.profile_filter.condition_groups).toMatchObject([
      {
        conditions: [
          {
            metric_id: 'MtrOrd',
            timeframe_filter: { operator: 'flow-start' }
          }
        ]
      },
      // In the checkout flow already: not in this one too (FLOW-108).
      {
        conditions: [
          {
            metric_id: 'MtrChk',
            timeframe_filter: { operator: 'in-the-last', quantity: 2 }
          }
        ]
      }
    ])
    expect(definition.reentry_criteria).toEqual({ duration: 30, unit: 'day' })
    expect(
      definition.actions.filter((x) => x.type === 'send-email')
    ).toHaveLength(2)
    expect(JSON.stringify(flow)).not.toContain('"live"')
  })

  it('saves both versions of an A/B test in one flow (ABT-001)', async () => {
    const html = email.replace('</p>', '</p><p>15% off with BACK15</p>')
    const flow = built()
    flow.emails = flow.emails.map((e) => ({ ...e, html }))
    const change = {
      kind: 'offer' as const,
      from: { code: 'BACK15', percent: 15 },
      to: { code: 'BACK10', percent: 10 }
    }
    const a = account()
    const r = row()
    r.ports.test = async () => change
    expect(await save(a, r, { flow })).toMatchObject({ state: 'saved' })
    expect(a.made.templates).toHaveLength(4)
    expect(
      a.made.templates.map((t) => [
        t.html.includes('15% off with BACK15'),
        t.html.includes('10% off with BACK10')
      ])
    ).toEqual([
      [true, false],
      [true, false],
      [false, true],
      [false, true]
    ])
    const body = JSON.stringify(a.sent.find((s) => s.path === '/api/flows'))
    expect(body.match(/profile-sample/g)).toHaveLength(1)
    expect(body.match(/"type":"send-email"/g)).toHaveLength(4)
    expect(body).not.toContain('"live"')
  })

  it('adopts the flow Klaviyo made, also when a code ended since (ABT-001)', async () => {
    const a = account({ flows: [{ id: 'Flw9', name, metric: 'MtrCart' }] })
    const r = row()
    r.state.progress.asked = { flow: '2026-12-01T00:00:00.000Z' }
    r.ports.test = async () => ({ problem: 'The code BACK10 no longer fits.' })
    expect(await save(a, r)).toMatchObject({ state: 'saved', flowId: 'Flw9' })
    expect(a.writes()).toEqual([])
  })

  it('makes nothing when version B cannot be made (ABT-001)', async () => {
    const a = account()
    const r = row()
    r.ports.test = async () => ({ problem: 'The code BACK10 no longer fits.' })
    const result = await save(a, r)
    expect(result).toMatchObject({ note: 'The code BACK10 no longer fits.' })
    expect(a.made.flows).toHaveLength(0)
    expect(r.state.state).not.toBe('saved')
  })

  it('saves Left checkout with the reader’s own checkout link (FLOW-108)', async () => {
    const extra = {
      checkout_url: 'https://store.example/checkouts/abc/recover?key=secret',
      line_items: [
        {
          title: 'Trail bottle',
          price: '24.00',
          product: { images: [{ src: 'https://cdn.store.example/b.jpg' }] }
        }
      ]
    }
    const a = account({ events: [{ extra }, { extra }] })
    const r = row()
    const flow = built({ kind: 'checkout', name: 'Left checkout' })
    expect(await save(a, r, { flow })).toEqual({
      state: 'saved',
      flowId: 'Flw1',
      note: ''
    })
    const { name: called, definition } = (
      a.sent.find((s) => s.path === '/api/flows' && s.method === 'POST')!
        .body as {
        data: {
          attributes: {
            name: string
            definition: {
              triggers: unknown
              profile_filter: {
                condition_groups: { conditions: { metric_id: string }[] }[]
              }
            }
          }
        }
      }
    ).data.attributes
    expect(called).toBe('GROS · Left checkout (1a2b3c4d)')
    expect(definition.triggers).toEqual([{ type: 'metric', id: 'MtrChk' }])
    // Only an order stops it: starting checkout is what started it.
    expect(
      definition.profile_filter.condition_groups.map(
        (g) => g.conditions[0]!.metric_id
      )
    ).toEqual(['MtrOrd'])
    for (const t of a.made.templates)
      expect(t.html).toContain('{{ event.extra.checkout_url|default:')
    // Field names are kept, never a customer's own checkout link.
    expect(JSON.stringify([r.state, a.made])).not.toContain('secret')
  })

  it('two quick clicks leave exactly one draft flow', async () => {
    const a = account()
    const r = row()
    const results = await Promise.all([save(a, r), save(a, r)])
    expect(results.map((x) => x.state).sort()).toEqual(['busy', 'saved'])
    expect(a.made.flows).toHaveLength(1)
    expect(a.made.templates).toHaveLength(2)
    // And a third click, later, makes nothing either.
    expect((await save(a, r)).state).toBe('busy')
    expect(a.made.flows).toHaveLength(1)
  })

  it('a lost answer leaves exactly one draft flow: it is looked up by its exact name', async () => {
    const a = account({
      first: (s) =>
        s.method === 'POST' && s.path === '/api/flows' ? 'lost' : null
    })
    const r = row()
    expect(await save(a, r)).toEqual({
      state: 'saved',
      flowId: 'Flw1',
      note: ''
    })
    expect(a.made.flows).toHaveLength(1)
    expect(a.writes().filter((w) => w.endsWith('/api/flows'))).toHaveLength(1)
  })

  it('a lost answer that cannot be looked up yet waits, then adopts the flow on the next click', async () => {
    let lose = true
    let hide = true
    const a = account({
      first: (s) => {
        if (s.method === 'POST' && s.path === '/api/flows' && lose) {
          lose = false
          return 'lost'
        }
        // Klaviyo does not list the new flow at once, under its event or
        // by its name.
        if (hide && s.method === 'GET' && !lose && /flow/.test(s.path))
          return { status: 200, headers: {}, body: '{"data":[]}' }
        return null
      }
    })
    const r = row()
    const first = await save(a, r)
    expect(first.state).toBe('paused')
    expect(r.state.state).toBe('paused')
    hide = false
    const second = await save(a, r)
    expect(second).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(a.made.flows).toHaveLength(1)
    expect(a.made.templates).toHaveLength(2)
    expect(a.made.images).toHaveLength(1)
  })

  it('asks again only after Klaviyo had time, when the flow is nowhere', async () => {
    let now = Date.parse('2026-12-27T12:00:00Z')
    let fail = true
    const a = account({
      first: (s) => {
        if (s.method === 'POST' && s.path === '/api/flows' && fail) {
          fail = false
          return { status: 503, headers: {}, body: '{}' }
        }
        return null
      }
    })
    const r = row()
    expect((await save(a, r, { now: () => now })).state).toBe('paused')
    now += 30_000
    const soon = await save(a, r, { now: () => now })
    expect(soon).toMatchObject({ state: 'paused' })
    expect(a.made.flows).toHaveLength(0)
    now += 3 * 60_000
    expect((await save(a, r, { now: () => now })).state).toBe('saved')
    expect(a.made.flows).toHaveLength(1)
    expect(a.made.templates).toHaveLength(2)
  })

  it('finds a template whose answer was lost instead of making it twice', async () => {
    let lose = true
    const a = account({
      first: (s) => {
        if (s.method === 'POST' && s.path === '/api/templates' && lose) {
          lose = false
          return 'lost'
        }
        return null
      }
    })
    const r = row()
    expect((await save(a, r)).state).toBe('paused')
    expect((await save(a, r)).state).toBe('saved')
    expect(a.made.templates).toHaveLength(2)
    expect(a.made.images).toHaveLength(1)
  })

  it('stops when the cart event already starts another flow, whatever its name', async () => {
    const a = account({
      flows: [{ id: 'FlwOld', name: 'cart reminders v2', metric: 'MtrCart' }]
    })
    const r = row()
    const result = await save(a, r)
    expect(result).toMatchObject({ state: 'failed' })
    expect((result as { note: string }).note).toContain('“cart reminders v2”')
    expect(a.writes()).toEqual([])
    // An archived one, or a flow another event starts, does not stop it.
    const b = account({
      flows: [
        { id: 'FlwGone', name: 'old', metric: 'MtrCart', archived: true },
        { id: 'FlwChk', name: 'Checkout reminder', metric: 'MtrChk' }
      ]
    })
    expect((await save(b, row())).state).toBe('saved')
  })

  it('saves the plain version and says so when the event carries no product details', async () => {
    const a = account({ events: [{ $value: 12 }] })
    const result = await save(a, row())
    expect(result).toMatchObject({ state: 'saved' })
    expect((result as { note: string }).note).toContain('without them')
    expect(a.made.templates[0]!.html).toContain(
      '<span data-gros-cart="name">your item</span>'
    )
    expect(a.made.templates[0]!.html).not.toContain('event|')
  })

  it('goes on where it stopped when time runs out', async () => {
    let now = 0
    const a = account({
      first: () => {
        now += 7_000
        return null
      }
    })
    const r = row()
    const first = await save(a, r, { now: () => now, budgetMs: 40_000 })
    expect(first.state).toBe('paused')
    expect(a.made.flows).toHaveLength(0)
    let results: SaveResult[] = []
    for (let i = 0; i < 6 && r.state.state !== 'saved'; i++) {
      now += 5 * 60_000
      results = [
        ...results,
        await save(a, r, { now: () => now, budgetMs: 40_000 })
      ]
    }
    expect(results.at(-1)!.state).toBe('saved')
    expect(a.made.flows).toHaveLength(1)
    expect(a.made.templates).toHaveLength(2)
    expect(a.made.images).toHaveLength(1)
  })

  it.each([
    ['the key may not make flows', 403, 'failed', 'write permission'],
    ['Klaviyo is busy', 429, 'paused', 'busy'],
    ['Klaviyo refuses', 400, 'failed', 'refused'],
    ['the key stopped working', 401, 'failed', 'Connect Klaviyo again']
  ])('says so in plain words when %s', async (_what, how, state, words) => {
    const a = account({
      first: (s) =>
        s.method === 'POST'
          ? {
              status: how,
              headers: { 'retry-after': '120' },
              body: '{"errors":[{"code":"nope"}]}'
            }
          : null
    })
    const r = row()
    const result = await save(a, r)
    expect(result.state).toBe(state)
    expect((result as { note: string }).note).toContain(words)
    expect(r.state.note).toContain(words)
    expect(a.made.flows).toHaveLength(0)
    expect(a.made.templates).toHaveLength(0)
  })

  it('claims nothing and reads nothing of the store while the write lock is on', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const a = account()
    const r = row()
    const result = await save(a, r)
    expect(result.state).toBe('refused')
    expect((result as { note: string }).note).toContain('switched off')
    expect(r.state.claims).toBe(0)
    expect(a.sent).toEqual([])
  })

  it('saves only for the store whose key the lock is released for', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_AAAAA:0000')
    const other = account()
    expect((await save(other, row())).state).toBe('refused')
    expect(other.sent).toEqual([])
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_00000:0000')
    const own = account()
    expect((await save(own, row())).state).toBe('saved')
    expect(own.made.flows).toHaveLength(1)
  })

  it('never takes an answer it cannot read as "no flow yet"', async () => {
    // GROS's own flow is there, but Klaviyo's list of it has another shape.
    const a = account({
      flows: [{ id: 'FlwMine', name, metric: 'MtrCart' }],
      first: (s) =>
        s.path.includes('/flow-triggers')
          ? { status: 200, headers: {}, body: '{"data":{"flows":[]}}' }
          : null
    })
    const r = row()
    const result = await save(a, r)
    expect(result.state).not.toBe('saved')
    expect(a.writes()).toEqual([])
    expect(a.made.flows).toHaveLength(1)
    // A record that is not a flow is not skipped quietly either.
    const b = account({
      first: (s) =>
        s.path.includes('/flow-triggers')
          ? {
              status: 200,
              headers: {},
              body: '{"data":[{"type":"flow","id":"bad id"}]}'
            }
          : null
    })
    expect(await save(b, row())).toMatchObject({ state: 'paused' })
    expect(b.writes()).toEqual([])
  })

  it('reads every page of the flows the cart event starts', async () => {
    const a = account({
      first: (s) => {
        if (!s.path.includes('/flow-triggers')) return null
        const second = s.path.includes('page[cursor]')
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            data: [
              {
                type: 'flow',
                id: second ? 'FlwB' : 'FlwA',
                attributes: {
                  name: second ? 'Cart saver' : 'old one',
                  status: 'live',
                  archived: !second
                }
              }
            ],
            links: {
              next: second
                ? null
                : 'https://a.klaviyo.com/api/metrics/MtrCart/flow-triggers?page[cursor]=p2'
            }
          })
        }
      }
    })
    const result = await save(a, row())
    expect(result.state).toBe('failed')
    expect((result as { note: string }).note).toContain('“Cart saver”')
    expect(a.writes()).toEqual([])
  })

  it('a flow Klaviyo made but answered unreadably is adopted, never called refused', async () => {
    const a = account({
      first: (s) =>
        s.method === 'POST' && s.path === '/api/flows' ? 'odd' : null
    })
    const r = row()
    expect(await save(a, r)).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(a.made.flows).toHaveLength(1)
    // And when Klaviyo cannot be asked about it right away, the save waits:
    // it is not "failed", so the flow is not deleted from GROS alone.
    let hidden = true
    const b = account({
      first: (s) => {
        if (s.method === 'POST' && s.path === '/api/flows') return 'odd'
        if (hidden && b.made.flows.length && s.method === 'GET')
          return { status: 503, headers: {}, body: '{}' }
        return null
      }
    })
    const rb = row()
    const first = await save(b, rb)
    expect(first.state).toBe('paused')
    expect(rb.state.state).toBe('paused')
    expect((rb.state.progress.asked as { flow: string }).flow).not.toBe('')
    hidden = false
    expect(await save(b, rb)).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(b.made.flows).toHaveLength(1)
  })

  it('a clear no from Klaviyo ends the doubt, so the next click tries at once', async () => {
    let refuse = true
    const a = account({
      first: (s) =>
        refuse && s.method === 'POST' && s.path === '/api/flows'
          ? {
              status: 400,
              headers: {},
              body: '{"errors":[{"code":"invalid"}]}'
            }
          : null
    })
    const r = row()
    expect((await save(a, r)).state).toBe('failed')
    expect((r.state.progress.asked as { flow: string }).flow).toBe('')
    refuse = false
    expect((await save(a, r)).state).toBe('saved')
    expect(a.made.flows).toHaveLength(1)
    expect(a.made.templates).toHaveLength(2)
  })

  it('does not record "failed" over a flow it could not record as saved', async () => {
    const a = account()
    const r = row()
    const ends: string[] = []
    const ports: SavePorts = {
      ...r.ports,
      finish: async (_token, outcome) => {
        ends.push(outcome)
        throw new Error('database away')
      }
    }
    expect((await save(a, r, { ports })).state).toBe('busy')
    expect(ends).toEqual(['saved'])
    // The next click, once the claim is free again, finds it by its name.
    r.state.state = 'paused'
    expect(await save(a, r)).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(a.made.flows).toHaveLength(1)
  })

  it('makes a new template when an email changed after a paused save', async () => {
    let busy = true
    const a = account({
      first: (s) =>
        busy && s.method === 'POST' && s.path === '/api/flows'
          ? { status: 429, headers: { 'retry-after': '60' }, body: '{}' }
          : null
    })
    const r = row()
    expect((await save(a, r)).state).toBe('paused')
    expect(a.made.templates).toHaveLength(2)
    busy = false
    const changed = built({
      emails: built().emails.map((e) =>
        e.position === 1
          ? { ...e, html: email.replace('behind.', 'in your cart.') }
          : e
      )
    })
    expect((await save(a, r, { flow: changed })).state).toBe('saved')
    expect(a.made.templates).toHaveLength(3)
    const sent = a.sent.find(
      (s) =>
        s.method === 'POST' && s.path === '/api/flows' && a.made.flows.length
    )
    const used = JSON.stringify(
      a.sent
        .filter((s) => s.method === 'POST' && s.path === '/api/flows')
        .at(-1)!.body
    )
    expect(sent).toBeTruthy()
    expect(used).toContain('"Tpl3"')
    expect(used).not.toContain('"Tpl1"')
    expect(a.made.templates[2]!.html).toContain('in your cart.')
  })

  it('moves a background picture too, and refuses a picture it cannot see', async () => {
    const background = 'https://app.example/api/client-design/assets/bg.png'
    const withBackground = email.replace(
      '<table>',
      `<table style="background-image:url(${background})">`
    )
    const a = account()
    const result = await save(a, row(), {
      flow: built({
        emails: built().emails.map((e) => ({ ...e, html: withBackground }))
      })
    })
    expect(result.state).toBe('saved')
    expect(a.made.images).toEqual(expect.arrayContaining([logo, background]))
    for (const t of a.made.templates) {
      expect(t.html).not.toContain('app.example')
      expect(t.html).toMatch(
        /background-image:url\(https:\/\/d3k81ch9hvuctc\.cloudfront\.net\/img\d\.png\)/
      )
    }
    expect(
      saveProblem(
        built({
          emails: built().emails.map((e) => ({
            ...e,
            html: email.replace(`src="${logo}"`, `src=${logo}`)
          }))
        }),
        { site }
      )
    ).toContain('cannot take one of its pictures')
  })

  it('does not make the flow without its sender when Klaviyo is busy', async () => {
    let busy = true
    const a = account({
      first: (s) =>
        busy && s.path.startsWith('/api/accounts')
          ? { status: 429, headers: { 'retry-after': '60' }, body: '{}' }
          : null
    })
    const r = row()
    expect((await save(a, r)).state).toBe('paused')
    expect(a.made.flows).toHaveLength(0)
    busy = false
    expect((await save(a, r)).state).toBe('saved')
    expect(JSON.stringify(a.sent.at(-1)!.body)).toContain(
      'hello@shop.example.com'
    )
  })

  it('saves the plain version when the key may not read events', async () => {
    const a = account({
      first: (s) =>
        s.path.startsWith('/api/events')
          ? {
              status: 403,
              headers: {},
              body: '{"errors":[{"code":"permission_denied"}]}'
            }
          : null
    })
    const result = await save(a, row())
    expect(result).toMatchObject({ state: 'saved' })
    expect(a.made.templates[0]!.html).not.toContain('event|')
  })

  it('makes nothing when what it made so far cannot be read', async () => {
    const a = account()
    const r = row()
    r.state.progress = { images: 'oops' }
    expect(await save(a, r)).toMatchObject({ state: 'paused' })
    expect(a.sent).toEqual([])
  })

  it('makes nothing more once its claim is lost', async () => {
    const a = account()
    const r = row()
    const lost: SavePorts = { ...r.ports, note: async () => false }
    expect((await save(a, r, { ports: lost })).state).toBe('busy')
    expect(a.writes()).toEqual([])
  })
})

describe('the save row in the database', () => {
  const tenant = '00000000-0000-4000-8000-000000000101'
  const token = '00000000-0000-4000-8000-0000000000aa'
  const db = (answers: { data?: unknown; error?: object | null }[]) => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: null,
      ...answers.shift()
    }))
    return { rpc }
  }
  const ports = (mine: object, service: object) =>
    savePorts(mine as never, service as never, tenant, flowId)

  it('claims as the owner and records as the server, with the functions’ own argument names', async () => {
    const mine = db([{ data: { token, progress: { images: {} } } }])
    const service = db([{ data: true }, { data: true }])
    const p = ports(mine, service)
    expect(await p.claim()).toEqual({ token, progress: { images: {} } })
    expect(mine.rpc).toHaveBeenCalledWith('claim_journey_flow_save', {
      t: tenant,
      flow: flowId
    })
    expect(await p.note(token, { templates: { '1:abc': 'Tpl1' } })).toBe(true)
    expect(service.rpc).toHaveBeenCalledWith('note_journey_flow_save', {
      t: tenant,
      flow: flowId,
      token,
      made: { templates: { '1:abc': 'Tpl1' } }
    })
    expect(await p.finish(token, 'saved', 'Flw1', '')).toBe(true)
    expect(service.rpc).toHaveBeenLastCalledWith('finish_journey_flow_save', {
      t: tenant,
      flow: flowId,
      token,
      outcome: 'saved',
      klaviyo_flow: 'Flw1',
      note: ''
    })
    // The owner's own session never records.
    expect(mine.rpc).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ code: '42501' }, 'Only the workspace owner can do this.'],
    [
      { code: 'PT409', message: 'Not every email is ready' },
      'Not every email is ready yet.'
    ],
    [
      { code: 'PT409', message: 'This flow was deleted' },
      'This flow changed. Reload the page.'
    ],
    [{ code: 'XX000' }, 'The flow could not be saved. Try again.']
  ])('says why a claim was refused (%o)', async (error, words) => {
    expect(await ports(db([{ error }]), db([])).claim()).toEqual({
      error: words
    })
  })

  it('takes no token as "someone else is saving it"', async () => {
    expect(await ports(db([{ data: null }]), db([])).claim()).toBeNull()
  })

  it('tries a failed record once more before it counts the claim as lost', async () => {
    const service = db([{ error: { code: '08006' } }, { data: true }])
    expect(await ports(db([]), service).note(token, { images: {} })).toBe(true)
    expect(service.rpc).toHaveBeenCalledTimes(2)
    const down = db([
      { error: { code: '08006' } },
      { error: { code: '08006' } }
    ])
    expect(await ports(db([]), down).finish(token, 'paused', null, 'x')).toBe(
      false
    )
    // A lost claim is an answer, not an error: it is not asked twice.
    const lost = db([{ data: false }])
    expect(await ports(db([]), lost).note(token, { images: {} })).toBe(false)
    expect(lost.rpc).toHaveBeenCalledTimes(1)
  })
})

describe('a flow that starts from a list (FLOW-109)', () => {
  const welcomeName = 'GROS · Welcome (1a2b3c4d)'
  const hello = `<table><tr><td><img src="${logo}" alt="Sample Store" width="120"><p>Good to have you here.</p><a href="${site}">Visit the store</a>${footer}</td></tr></table>`
  const welcome = () =>
    built({
      kind: 'welcome',
      name: 'Welcome',
      ready: 3,
      emails: [0, 48, 96].map((waitHours, i) => ({
        ...built().emails[0]!,
        position: i + 1,
        waitHours,
        job: `00000000-0000-4000-8000-00000000092${i}`,
        html: hello
      }))
    })
  const go = (
    a: ReturnType<typeof account>,
    r: ReturnType<typeof row>,
    list: string | null = 'LstNews',
    now?: () => number
  ) => save(a, r, { flow: welcome(), list, ...(now ? { now } : {}) })
  const definitionOf = (a: ReturnType<typeof account>) =>
    (
      a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!
        .body as {
        data: { attributes: { definition: Record<string, unknown> } }
      }
    ).data.attributes.definition

  it('starts when someone joins the chosen list, once, and skips new customers', async () => {
    const a = account()
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(a.made.flows).toEqual([
      { id: 'Flw1', name: welcomeName, metric: 'LstNews' }
    ])
    const definition = definitionOf(a)
    expect(definition.triggers).toEqual([{ type: 'list', id: 'LstNews' }])
    expect(definition.reentry_criteria).toEqual({
      duration: 1,
      unit: 'alltime'
    })
    // Someone who ordered in the last days is a customer already.
    expect(JSON.stringify(definition.profile_filter)).toContain('MtrOrd')
    expect(r.state.note).toBe('It starts when someone joins “Newsletter”.')
    // A list carries no product, so no customer events are read.
    expect(a.sent.some((s) => s.path.startsWith('/api/events'))).toBe(false)
  })

  it('needs a list before anything is claimed or asked of Klaviyo', async () => {
    const a = account()
    const r = row()
    expect(await go(a, r, null)).toMatchObject({
      state: 'refused',
      note: 'Choose the list that starts this flow.'
    })
    expect(r.state.claims).toBe(0)
    expect(a.sent).toEqual([])
  })

  it('never uses a list that Klaviyo does not show', async () => {
    const a = account()
    const r = row()
    expect(await go(a, r, 'LstGone')).toMatchObject({ state: 'failed' })
    expect(r.state.note).toContain('no longer in your Klaviyo')
    expect(a.writes()).toEqual([])
    // Another list can be chosen after that.
    expect(await go(a, r, 'LstVip')).toMatchObject({ state: 'saved' })
    expect(a.made.flows[0]!.metric).toBe('LstVip')
  })

  it('does not call a list gone when its answer cannot be read', async () => {
    const a = account({
      first: (s) =>
        s.path.startsWith('/api/lists?')
          ? {
              status: 200,
              headers: {},
              body: JSON.stringify({ data: [{ type: 'list' }] })
            }
          : null
    })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'paused' })
    expect(a.writes()).toEqual([])
  })

  it('leaves a flow this list already starts alone', async () => {
    const a = account({
      flows: [
        {
          id: 'FlwTheirs',
          name: 'Hello series',
          metric: 'LstNews',
          actions: [
            { id: 'm', type: 'send-email', data: {}, links: { next: null } }
          ]
        }
      ]
    })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'failed' })
    expect(r.state.note).toContain('someone joins this list: “Hello series”')
    expect(a.writes()).toEqual([])
  })

  /** A create that was done, while Klaviyo answers nothing after it. */
  const cutOff = (over: Parameters<typeof account>[0] = {}) => {
    const net = { cut: true }
    const a = account({
      first: (s) => {
        if (s.method === 'POST' && s.path === '/api/flows') return 'lost'
        return net.cut && a.made.flows.length > 0 && s.method === 'GET'
          ? { status: 503, headers: {}, body: '{}' }
          : (over.first?.(s) ?? null)
      }
    })
    return { a, net }
  }

  it('keeps the list of a flow it already made, and says so when another is chosen', async () => {
    const { a, net } = cutOff()
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'paused' })
    expect(a.made.flows).toHaveLength(1)
    net.cut = false
    expect(await go(a, r, 'LstVip')).toMatchObject({
      state: 'saved',
      flowId: 'Flw1'
    })
    expect(a.made.flows).toHaveLength(1)
    expect(r.state.note).toContain('already made this flow with another list')
    expect(r.state.note).toContain('joins “Newsletter”')
    // Turning it on later compares with the list it really has.
    expect(r.state.progress.list).toEqual({ id: 'LstNews' })
  })

  it('names the list when it finds its flow again under the same one', async () => {
    const { a, net } = cutOff()
    const r = row()
    await go(a, r)
    net.cut = false
    expect(await go(a, r)).toMatchObject({ state: 'saved', flowId: 'Flw1' })
    expect(r.state.note).toBe('It starts when someone joins “Newsletter”.')
  })

  it('goes on when the first list was deleted after an answer was lost', async () => {
    const { a, net } = cutOff({
      first: (s) =>
        s.path === '/api/lists/LstNews/flow-triggers'
          ? { status: 404, headers: {}, body: '{"errors":[{}]}' }
          : null
    })
    const r = row()
    // The first look, before the create, still finds the list.
    r.state.progress = {
      asked: { flow: '2026-12-27T10:00:00.000Z' },
      list: { id: 'LstNews' }
    }
    net.cut = false
    expect(
      await go(a, r, 'LstVip', () => Date.parse('2026-12-27T11:00:00Z'))
    ).toMatchObject({ state: 'saved' })
    expect(a.made.flows.map((f) => f.metric)).toEqual(['LstVip'])
  })

  it('finds by name a flow Klaviyo shows late under an earlier list', async () => {
    const a = account({
      flows: [{ id: 'FlwLate', name: welcomeName, metric: 'LstNews' }]
    })
    const r = row()
    r.state.progress = { list: { id: 'LstNews' } }
    expect(await go(a, r, 'LstVip')).toMatchObject({
      state: 'saved',
      flowId: 'FlwLate'
    })
    expect(a.writes()).toEqual([])
  })

  it('says it when the store sends no orders, so nobody is skipped', async () => {
    const a = account({
      first: (s) =>
        s.path.startsWith('/api/metrics?')
          ? {
              status: 200,
              headers: {},
              body: JSON.stringify({ data: [], links: { next: null } })
            }
          : null
    })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'saved' })
    expect(r.state.note).toContain('sends no orders to Klaviyo')
  })
})

describe('a flow that starts with an order (FLOW-110)', () => {
  const orderName = 'GROS · Thank you (1a2b3c4d)'
  const line = {
    title: 'Trail bottle',
    price: '24.00',
    product: { images: [{ src: 'https://cdn.store.example/b.jpg' }] }
  }
  const cancelled: [string, string, string] = [
    'MtrCan',
    'Cancelled Order',
    'Shopify'
  ]
  const refunded: [string, string, string] = ['MtrRef', 'Order Refunded', 'API']
  const thanks = () =>
    built({
      kind: 'order',
      name: 'Thank you',
      ready: 3,
      emails: [0, 96, 336].map((waitHours, i) => ({
        ...built().emails[0]!,
        position: i + 1,
        waitHours,
        job: `00000000-0000-4000-8000-00000000093${i}`,
        html: email.replace('<p data-gros-cart="price">$48.00</p>', '')
      }))
    })
  const go = (a: ReturnType<typeof account>, r: ReturnType<typeof row>) =>
    save(a, r, { flow: thanks() })
  const orders = {
    events: [{ extra: { line_items: [line] } }],
    more: [cancelled, refunded]
  }
  /** Another flow of the store: its first email after so many days. */
  const after = (days: number, over: object = {}) => ({
    id: `Flw${days}`,
    name: `Day ${days} flow`,
    metric: 'MtrOrd',
    actions: [
      {
        id: 'w',
        type: 'time-delay',
        data: { unit: 'days', value: days },
        links: { next: 'm' }
      },
      {
        id: 'm',
        type: 'send-email',
        data: { status: 'draft', message: { name: 'Email 1' } },
        links: { next: null }
      }
    ],
    ...over
  })

  it('starts with the order, stops on a cancelled one, and shows what was bought', async () => {
    const a = account(orders)
    const r = row()
    expect(await go(a, r)).toEqual({
      state: 'saved',
      flowId: 'Flw1',
      note: ''
    })
    const { definition, name: called } = (
      a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!
        .body as {
        data: {
          attributes: { name: string; definition: Record<string, unknown> }
        }
      }
    ).data.attributes
    expect(called).toBe(orderName)
    expect(definition.triggers).toEqual([{ type: 'metric', id: 'MtrOrd' }])
    expect(definition.profile_filter).toEqual({
      condition_groups: [
        {
          conditions: [
            expect.objectContaining({
              metric_id: 'MtrCan',
              timeframe_filter: { type: 'date', operator: 'flow-start' }
            })
          ]
        },
        { conditions: [expect.objectContaining({ metric_id: 'MtrRef' })] },
        // First orders only (FLOW-114).
        {
          conditions: [
            expect.objectContaining({
              metric_id: 'MtrOrd',
              measurement_filter: {
                type: 'numeric',
                operator: 'equals',
                value: 1
              },
              timeframe_filter: { type: 'date', operator: 'alltime' }
            })
          ]
        }
      ]
    })
    expect(a.made.templates[0]!.html).toContain(
      "event.extra.line_items.0.title|default:'your item'"
    )
    // Shopify sends no product page: the links lead to the store.
    expect(a.made.templates[0]!.html).toContain(`href="${site}"`)
  })

  it('says so when the store sends no cancelled orders', async () => {
    const r = row()
    expect(await go(account({ ...orders, more: [] }), r)).toMatchObject({
      state: 'saved'
    })
    expect(r.state.note).toContain('people who cancel get these emails too')
    expect(r.state.note).toContain('no refunds')
  })

  it('stands beside the store’s next order and win back flows', async () => {
    const a = account({
      ...orders,
      flows: [
        after(10),
        after(90),
        // It only adds a tag: nobody gets an email from it.
        after(0, {
          actions: [{ id: 'p', type: 'update-profile', links: { next: null } }]
        })
      ]
    })
    expect(await go(a, row())).toMatchObject({ state: 'saved' })
    expect(a.made.flows.at(-1)!.name).toBe(orderName)
  })

  /** A split: Yes gets an email after some days, No right away. */
  const split = after(14, {
    name: 'Split flow',
    actions: [
      {
        id: 's',
        type: 'conditional-split',
        data: {},
        links: { next_if_true: 'w', next_if_false: 'n' }
      },
      {
        id: 'w',
        type: 'time-delay',
        data: { unit: 'days', value: 14 },
        links: { next: 'm' }
      },
      ...['m', 'n'].map((id) => ({
        id,
        type: 'send-email',
        data: { status: 'draft', message: { name: id } },
        links: { next: null }
      }))
    ]
  })
  it.each([
    ['a thank you of its own', after(2)],
    ['one that says it on one path of a split', split],
    [
      'one that tests two messages GROS cannot read',
      after(0, {
        name: 'Test flow',
        actions: [
          { id: 'x', type: 'ab-test', data: {}, links: { next: 'w' } },
          {
            id: 'w',
            type: 'time-delay',
            data: { unit: 'days', value: 14 },
            links: { next: null }
          }
        ]
      })
    ]
  ])('does not make a second one beside %s', async (_w, there) => {
    const a = account({ ...orders, flows: [after(90), there] })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'failed' })
    expect(r.state.note).toContain(`“${there.name}”`)
    expect(a.writes()).toEqual([])
  })

  const step = (id: string, type: string, next: string | null, data = {}) => ({
    id,
    type,
    data,
    links: { next }
  })
  it.each([
    ['has no steps GROS can read', [{}]],
    ['has a step GROS does not know', [step('x', 'new-thing', null)]],
    ['goes on to a step that is not there', [step('x', 'code', 'gone')]]
  ])('waits, and names the flow, when it %s', async (_w, actions) => {
    const a = account({
      ...orders,
      flows: [after(90), after(3, { name: 'Odd flow', actions })]
    })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'paused' })
    expect(r.state.note).toContain('“Odd flow”')
    expect(a.writes()).toEqual([])
  })

  it('is not stopped by an empty flow, or by a step it does not know after the days of a thank you', async () => {
    const a = account({
      ...orders,
      flows: [
        after(3, { name: 'Empty draft', actions: [] }),
        after(60, {
          actions: [
            step('w', 'time-delay', 'x', { unit: 'days', value: 60 }),
            step('x', 'new-thing', null)
          ]
        })
      ]
    })
    expect(await go(a, row())).toMatchObject({ state: 'saved' })
  })

  it('passes over a flow that was deleted a moment ago', async () => {
    const a = account({
      ...orders,
      flows: [after(2)],
      first: (s) =>
        s.path.startsWith('/api/flows/Flw2')
          ? { status: 404, headers: {}, body: '{"errors":[{}]}' }
          : null
    })
    expect(await go(a, row())).toMatchObject({ state: 'saved' })
  })

  it('names the flow whose answer it cannot read', async () => {
    const a = account({
      ...orders,
      flows: [after(90)],
      first: (s) =>
        s.path.startsWith('/api/flows/Flw90')
          ? { status: 200, headers: {}, body: '{"data":{}}' }
          : null
    })
    const r = row()
    expect(await go(a, r)).toMatchObject({ state: 'paused' })
    expect(r.state.note).toContain('“Day 90 flow”')
  })

  it('waits when another flow cannot be read', async () => {
    const a = account({
      ...orders,
      flows: [after(90)],
      first: (s) =>
        s.path.startsWith('/api/flows/Flw90')
          ? { status: 503, headers: {}, body: '{"errors":[{}]}' }
          : null
    })
    expect(await go(a, row())).toMatchObject({ state: 'paused' })
    expect(a.writes()).toEqual([])
  })

  it('makes no reminder flow that would not stop for people who buy', async () => {
    const a = account({ without: ['MtrOrd'] })
    const r = row()
    expect(await save(a, r)).toMatchObject({ state: 'failed' })
    expect(r.state.note).toContain('does not send orders')
    expect(a.writes()).toEqual([])
  })
})

describe('flows for customers who stayed away (FLOW-111)', () => {
  const flowOf = (kind: 'winback' | 'lasttry', name: string, days: number[]) =>
    built({
      kind,
      name,
      ready: 2,
      emails: days.map((day, i) => ({
        ...built().emails[0]!,
        position: i + 1,
        waitHours: day * 24,
        job: `00000000-0000-4000-8000-00000000094${i}`,
        html: `<p>Good to see you again</p><img src="${logo}" alt="Store"><a href="${site}">Look around</a>${footer}`
      }))
    })
  const winback = flowOf('winback', 'Win back', [90, 97])
  const lasttry = flowOf('lasttry', 'Last try', [180, 194])
  /** Another flow of the store: its first email after so many days. */
  const after = (days: number) => ({
    id: `Flw${days}`,
    name: `Day ${days} flow`,
    metric: 'MtrOrd',
    actions: [
      {
        id: 'w',
        type: 'time-delay',
        data: { unit: 'days', value: days },
        links: { next: 'm' }
      },
      { id: 'm', type: 'send-email', data: {}, links: { next: null } }
    ]
  })

  it.each([
    [winback, [90, 7]],
    [lasttry, [180, 14]]
  ])(
    'waits after an order, stops on the next one, and counts every order',
    async (flow, waits) => {
      const a = account()
      const r = row()
      expect(await save(a, r, { flow })).toEqual({
        state: 'saved',
        flowId: 'Flw1',
        note: ''
      })
      const { definition } = (
        a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!
          .body as {
          data: {
            attributes: {
              definition: {
                triggers: unknown
                profile_filter: unknown
                reentry_criteria: unknown
                actions: { type: string; data: unknown }[]
              }
            }
          }
        }
      ).data.attributes
      expect(definition.triggers).toEqual([{ type: 'metric', id: 'MtrOrd' }])
      expect(definition.profile_filter).toEqual({
        condition_groups: [
          {
            conditions: [
              expect.objectContaining({
                metric_id: 'MtrOrd',
                timeframe_filter: { type: 'date', operator: 'flow-start' }
              })
            ]
          }
        ]
      })
      expect(definition.reentry_criteria).toEqual({ duration: 0, unit: 'day' })
      expect(
        definition.actions
          .filter((x) => x.type === 'time-delay')
          .map((x) => x.data)
      ).toEqual(waits.map((value) => ({ unit: 'days', value })))
      // The email is about the brand: no customer's order is read for it.
      expect(a.sent.some((s) => s.path.startsWith('/api/events'))).toBe(false)
    }
  )

  it('leave out who has a running subscription (FLOW-113)', async () => {
    const save1 = async (more: [string, string, string][]) => {
      const a = account({ more })
      const r = row()
      expect(await save(a, r, { flow: winback })).toMatchObject({
        state: 'saved'
      })
      const { actions } = (
        a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!
          .body as {
          data: {
            attributes: {
              definition: {
                actions: {
                  type: string
                  data: {
                    message: {
                      additional_filters: {
                        condition_groups: {
                          conditions: { metric_id?: string }[]
                        }[]
                      }
                    }
                  }
                }[]
              }
            }
          }
        }
      ).data.attributes.definition
      const emails = actions.filter((x) => x.type === 'send-email')
      const who = emails.map((e) =>
        e.data.message.additional_filters.condition_groups.map((g) =>
          g.conditions.map((c) => c.metric_id ?? 'agreed').join(' or ')
        )
      )
      expect(who[1]).toEqual(who[0])
      return [who[0], r.state.note]
    }
    const from = 'Recharge'
    const started: [string, string, string] = [
      'MtrSub',
      'Subscription started on Recharge',
      from
    ]
    expect(
      await save1([
        started,
        ['MtrEnd', 'Subscription cancelled on Recharge', from]
      ])
    ).toEqual([['MtrSub or MtrEnd', 'agreed'], ''])
    expect(await save1([started])).toEqual([
      ['MtrSub', 'agreed'],
      expect.stringContaining('nobody who ever subscribed')
    ])
    // Only the next box says that there is a subscription.
    expect(
      await save1([['MtrNxt', 'Order upcoming on Recharge', from]])
    ).toEqual([['MtrNxt', 'agreed'], ''])
  })

  it('stand beside a thank you and each other, not beside a second of their own', async () => {
    const save1 = async (flow: BuiltFlow, days: number[]) => {
      const r = row()
      const a = account({ flows: days.map(after) })
      const { state } = await save(a, r, { flow })
      return [state, r.state.note]
    }
    expect(await save1(winback, [0, 10, 180])).toEqual(['saved', ''])
    expect(await save1(lasttry, [0, 10, 90])).toEqual(['saved', ''])
    expect(await save1(winback, [60])).toEqual([
      'failed',
      expect.stringContaining('“Day 60 flow”')
    ])
    expect(await save1(lasttry, [200])).toEqual([
      'failed',
      expect.stringContaining('“Day 200 flow”')
    ])
  })

  it.each([
    ['until a date', { id: 'w', type: 'target-date', data: {} }],
    ['a countdown', { id: 'w', type: 'countdown-delay', data: {} }],
    [
      'in a unit GROS does not know',
      { id: 'w', type: 'time-delay', data: { unit: 'months', value: 3 } }
    ]
  ])(
    'pause beside a flow that waits %s: it can write on any day',
    async (_w, wait) => {
      const there = after(90)
      const a = account({
        flows: [
          {
            ...there,
            name: 'Date flow',
            actions: [{ ...wait, links: { next: 'm' } }, there.actions[1]!]
          }
        ]
      })
      const r = row()
      expect(await save(a, r, { flow: winback })).toMatchObject({
        state: 'paused'
      })
      expect(r.state.note).toContain('“Date flow”')
      expect(a.writes()).toEqual([])
    }
  )

  it('say so when orders come in from two places', async () => {
    const a = account({ more: [['MtrTwo', 'Placed Order', 'API']] })
    const r = row()
    expect(await save(a, r, { flow: winback })).toMatchObject({
      state: 'saved'
    })
    expect(r.state.note).toContain('gets orders from 2 places')
  })

  it('are not made when the store sends no orders', async () => {
    const a = account({ without: ['MtrOrd'] })
    expect(await save(a, row(), { flow: winback })).toMatchObject({
      state: 'failed'
    })
    expect(a.writes()).toEqual([])
  })
})

describe('the flows for every other place (FLOW-114)', () => {
  type Event = [string, string, string]
  const [shopify, app] = ['Shopify', 'Recharge']
  const events: Partial<Record<SignalKey, Event>> = {
    active: ['MtrAct', 'Active on Site', 'API'],
    viewed: ['MtrVwd', 'Viewed Product', 'API'],
    shipped: ['MtrShp', 'Fulfilled Order', shopify],
    delivered: ['MtrDlv', 'Shipment Delivered', shopify],
    backInStock: ['MtrBis', 'Subscribed to Back in Stock', 'Klaviyo'],
    subStarted: ['MtrSub', 'Subscription started on Recharge', app],
    subUpcoming: ['MtrNxt', 'Order upcoming on Recharge', app],
    subSkipped: ['MtrSkp', 'Order skipped on Recharge', app],
    subFailed: ['MtrFld', 'Charge failed on Recharge', app],
    subCancelled: ['MtrEnd', 'Subscription cancelled on Recharge', app]
  }
  const refunded: Event = ['MtrRef', 'Refunded Order', shopify]
  const all = [...Object.values(events), refunded]
  const flowOf = (kind: FlowKind) => {
    const { name, steps, reader } = recipes[kind]
    return built({
      kind,
      name,
      ready: steps.length,
      emails: steps.map(({ waitHours }, i) => ({
        ...built().emails[0]!,
        position: i + 1,
        waitHours,
        job: `00000000-0000-4000-8000-00000000095${i}`,
        html:
          reader.product === null
            ? `<p>Hello</p><img src="${logo}" alt="Store"><a href="${site}">Look around</a>${footer}`
            : email.replace('<p data-gros-cart="price">$48.00</p>', '')
      }))
    })
  }
  const go = async (
    kind: FlowKind,
    over: Parameters<typeof account>[0] = {}
  ) => {
    const a = account({ more: all, ...over })
    const r = row()
    const ending = await save(a, r, {
      flow: flowOf(kind),
      ...(recipes[kind].starts === null ? { list: 'LstNews' } : {})
    })
    const sent = a.sent.find(
      (s) => s.method === 'POST' && s.path === '/api/flows'
    )
    const definition = (
      sent?.body as
        | {
            data: {
              attributes: {
                definition: {
                  triggers: { type: string; id: string }[]
                  profile_filter?: {
                    condition_groups: { conditions: Rule[] }[]
                  }
                  reentry_criteria: unknown
                  actions: { type: string }[]
                }
              }
            }
          }
        | undefined
    )?.data.attributes.definition
    return { a, r, state: ending.state, note: r.state.note, definition }
  }
  type Rule = {
    metric_id: string
    measurement_filter: { operator: string; value: number }
    timeframe_filter: { operator: string }
  }
  /** Who stays in, in a few words. */
  const rules = (d: Awaited<ReturnType<typeof go>>['definition']) =>
    (d?.profile_filter?.condition_groups ?? []).map(({ conditions: [c] }) =>
      [
        c!.metric_id,
        c!.measurement_filter.operator,
        c!.measurement_filter.value,
        c!.timeframe_filter.operator
      ].join(' ')
    )
  const never = (id: string) => `${id} equals 0 flow-start`
  const once = { duration: 1, unit: 'alltime' }
  const days = (duration: number) => ({ duration, unit: 'day' })

  it.each([
    [
      'visit',
      'MtrAct',
      [
        never('MtrOrd'),
        ...['MtrCart', 'MtrChk', 'MtrVwd'].map(
          (id) => `${id} equals 0 in-the-last`
        )
      ],
      days(30)
    ],
    // Two products asked for in one week: both waits count.
    ['restock', 'MtrBis', [], days(0)],
    ['firstproduct', 'LstNews', ['MtrOrd equals 0 alltime'], once],
    ['shipped', 'MtrShp', [], days(30)],
    ['delivered', 'MtrDlv', [never('MtrRef')], days(30)],
    ['checkin', 'MtrShp', [never('MtrRef')], days(180)],
    ['again', 'MtrOrd', [never('MtrOrd')], days(0)],
    ['second', 'MtrOrd', ['MtrOrd equals 2 alltime'], once],
    ['best', 'MtrOrd', ['MtrOrd greater-than 2 alltime'], days(180)],
    ['substart', 'MtrSub', [never('MtrEnd')], days(30)],
    ['subcheckin', 'MtrSub', [never('MtrEnd')], days(30)],
    ['subupcoming', 'MtrNxt', [], days(0)],
    ['subskipped', 'MtrSkp', [never('MtrEnd')], days(30)],
    ['subfailed', 'MtrFld', [never('MtrOrd'), never('MtrEnd')], days(14)],
    ['subcancelled', 'MtrEnd', [never('MtrSub')], days(90)]
  ] as const)(
    '%s starts with %s, and says who stays in and who comes back',
    async (kind, start, stays, again) => {
      const { state, definition, note } = await go(kind)
      expect({ state, note }).toMatchObject({ state: 'saved' })
      expect(definition!.triggers).toEqual([
        expect.objectContaining({ id: start })
      ])
      expect(rules(definition).sort()).toEqual([...stays].sort())
      expect(definition!.reentry_criteria).toEqual(again)
      expect(definition!.actions[0]!.type).toBe(
        kind === 'restock'
          ? 'back-in-stock-delay'
          : recipes[kind].steps[0]!.waitHours
            ? 'time-delay'
            : 'send-email'
      )
    }
  )

  it('say what the store does not send', async () => {
    const without = async (kind: FlowKind, id: string) =>
      (await go(kind, { without: [id] })).note
    expect(await without('delivered', 'MtrRef')).toContain('sends no refunds')
    expect(await without('substart', 'MtrEnd')).toContain(
      'no cancelled subscriptions'
    )
    expect(await without('subcancelled', 'MtrSub')).toContain(
      'no new subscriptions'
    )
  })

  it('are not made when GROS could not tell buyers apart', async () => {
    for (const kind of ['firstproduct', 'again', 'visit'] as const) {
      const { a, state } = await go(kind, { without: ['MtrOrd'] })
      expect([kind, state]).toEqual([kind, 'failed'])
      expect(a.writes()).toEqual([])
    }
  })

  const mail = { id: 'm', type: 'send-email', data: {}, links: { next: null } }
  /** Another flow of the store that an order starts, right away. */
  const thanks = (name: string, operator?: string, value?: number) => ({
    id: `Flw${name.length}`,
    name,
    metric: 'MtrOrd',
    actions: [mail],
    ...(operator
      ? {
          profile_filter: {
            condition_groups: [
              {
                conditions: [
                  {
                    type: 'profile-metric',
                    metric_id: 'MtrOrd',
                    measurement: 'count',
                    measurement_filter: { type: 'numeric', operator, value },
                    timeframe_filter: { type: 'date', operator: 'alltime' }
                  }
                ]
              }
            ]
          }
        }
      : {})
  })
  it.each([
    ['order', thanks('For first orders', 'equals', 1), 'failed'],
    ['order', thanks('For later orders', 'greater-than', 1), 'saved'],
    ['second', thanks('For first orders', 'equals', 1), 'saved'],
    ['second', thanks('For later orders', 'greater-than', 1), 'failed'],
    ['second', thanks('For everyone'), 'failed'],
    ['best', thanks('For second orders', 'equals', 2), 'saved'],
    ['best', thanks('For everyone'), 'failed']
  ] as const)(
    'nobody gets two thank yous: %s beside “$name”',
    async (kind, there, ending) => {
      const { a, state, note } = await go(kind, { flows: [there] })
      expect(state).toBe(ending)
      if (ending === 'saved') return
      expect(note).toContain(`“${there.name}”`)
      expect(a.writes()).toEqual([])
    }
  )

  it('stand beside a flow with the same start and another job', async () => {
    const after = (id: string, metric: string, value: number) => ({
      id,
      name: `Day ${value} flow`,
      metric,
      actions: [
        {
          id: 'w',
          type: 'time-delay',
          data: { unit: 'days', value },
          links: { next: 'm' }
        },
        mail
      ]
    })
    const beside = async (kind: FlowKind, metric: string, value: number) =>
      (await go(kind, { flows: [after('FlwOld', metric, value)] })).state
    expect(await beside('checkin', 'MtrShp', 0)).toBe('saved')
    expect(await beside('checkin', 'MtrShp', 14)).toBe('failed')
    expect(await beside('shipped', 'MtrShp', 14)).toBe('saved')
    expect(await beside('firstproduct', 'LstNews', 0)).toBe('saved')
    expect(await beside('firstproduct', 'LstNews', 10)).toBe('failed')
    expect(await beside('subcheckin', 'MtrSub', 1)).toBe('saved')
    expect(await beside('again', 'MtrOrd', 90)).toBe('saved')
    expect(await beside('again', 'MtrOrd', 20)).toBe('failed')
  })

  it('start with the whole order and the skipped box, not a part or a pause', async () => {
    const first = (kind: FlowKind, more: Event[]) =>
      go(kind, { more: [...more, ...all] })
    const shipped = await first('shipped', [
      ['MtrPrt', 'Fulfilled Partial Order', shopify]
    ])
    expect(shipped.definition!.triggers[0]!.id).toBe('MtrShp')
    const skipped = await first('subskipped', [
      ['MtrPau', 'Subscription paused on Recharge', app]
    ])
    expect(skipped.definition!.triggers[0]!.id).toBe('MtrSkp')
    expect(skipped.note).toContain('“Order skipped on Recharge” only')
  })

  it('start with a cancel, not with a subscription that ended by itself', async () => {
    const { definition, note } = await go('subcancelled', {
      more: [
        ['MtrExp', 'Subscription expired on ReCharge', app] as Event,
        ...all
      ]
    })
    expect(definition!.triggers[0]!.id).toBe('MtrEnd')
    expect(note).toContain('“Subscription cancelled on Recharge” only')
  })

  it('back in stock needs one request to see how the store names a product', async () => {
    const { a, state, note } = await go('restock', { events: [] })
    expect(state).toBe('failed')
    expect(note).toContain('Ask for a sold-out product')
    expect(a.writes()).toEqual([])
  })

  it('counts of another order event never say that a flow is harmless', async () => {
    // One purchase can be order two here and order one there.
    const there = {
      ...thanks('For first orders', 'equals', 1),
      metric: 'MtrOr2'
    }
    there.profile_filter!.condition_groups[0]!.conditions[0]!.metric_id =
      'MtrOr2'
    const { a, state } = await go('second', {
      more: [['MtrOr2', 'Placed Order', 'API'] as Event, ...all],
      flows: [there]
    })
    expect(state).toBe('failed')
    expect(a.writes()).toEqual([])
  })

  it('never stop on the event that starts them', async () => {
    const both: Event = [
      'MtrOdd',
      'Subscription cancelled: payment failed',
      app
    ]
    for (const kind of ['subfailed', 'subcancelled'] as const)
      expect((await go(kind, { more: [both] })).state).not.toBe('paused')
  })
})

describe('saving a flow with texts (FLOW-115)', () => {
  const words = 'You left something in your cart. It is still there.'
  const withTexts = (over: object = {}): BuiltFlow => {
    const [first, second] = built().emails
    return built({
      texts: true,
      ready: 3,
      emails: [
        first!,
        {
          position: 2,
          channel: 'text',
          waitHours: 4,
          waitMinutes: 0,
          job: '00000000-0000-4000-8000-000000000919',
          state: 'ready',
          title: 'A short reminder',
          subject: null,
          preview: null,
          problem: null,
          html: null,
          text: words,
          ...over
        },
        { ...second!, position: 3 }
      ]
    })
  }
  const flowMade = (a: ReturnType<typeof account>) =>
    (
      a.sent.find((s) => s.method === 'POST' && s.path === '/api/flows')!
        .body as {
        data: {
          attributes: {
            definition: {
              actions: { type: string; data: { message: never } }[]
            }
          }
        }
      }
    ).data.attributes.definition.actions

  it('makes one template per email, and the text with the reader’s own link', async () => {
    const a = account({ sms: 'active' })
    expect(
      await save(a, row(), { flow: withTexts(), textSmartSending: false })
    ).toMatchObject({ state: 'saved' })
    expect(a.made.templates).toHaveLength(2)
    const actions = flowMade(a)
    expect(actions.map((x) => x.type)).toEqual([
      'time-delay',
      'send-email',
      'time-delay',
      'send-sms',
      'time-delay',
      'send-email'
    ])
    expect(actions[3]!.data.message).toMatchObject({
      body: `${words}\n{{ event|lookup:'AddedItemURL'|default:'https://store.example' }}`,
      smart_sending_enabled: false
    })
    expect(actions[1]!.data.message).toMatchObject({
      smart_sending_enabled: true
    })
  })

  it('asks about recent stops up to the last text', async () => {
    const a = account({ sms: 'active' })
    // The latest a text about a cart may go out (FLOW-118).
    const text = withTexts({ waitHours: 48 })
    const flow = {
      ...text,
      emails: [
        text.emails[0]!,
        { ...text.emails[2]!, position: 2 },
        { ...text.emails[1]!, position: 3 }
      ]
    }
    expect((await save(a, row(), { flow })).state).toBe('saved')
    expect(
      JSON.stringify(a.sent.find((s) => s.path === '/api/flows' && s.body))
    ).toContain('"quantity":3')
  })

  it.each([
    ['switched off', 'disabled' as const, 'not set up to send texts yet'],
    ['not readable', undefined, 'could not see in Klaviyo']
  ])('makes nothing when text messaging is %s', async (_what, sms, why) => {
    const a = account({ sms })
    const result = await save(a, row(), { flow: withTexts() })
    expect(result).toMatchObject({
      state: 'paused',
      note: expect.stringContaining(why)
    })
    expect(a.writes()).toEqual([])
  })

  it.each([
    [429 as const, 'Klaviyo is busy'],
    [503 as const, 'Klaviyo is busy'],
    [401 as const, 'key no longer works']
  ])('never says to delete the flow after a %s', async (smsFails, why) => {
    const a = account({ sms: 'active', smsFails })
    const result = await save(a, row(), { flow: withTexts() })
    expect(result).toMatchObject({
      state: 'paused',
      note: expect.stringContaining(why)
    })
    expect(JSON.stringify(result)).not.toMatch(/delete|set up/i)
    expect(a.writes()).toEqual([])
  })

  it('never asks about texts for a flow of emails', async () => {
    const a = account()
    expect((await save(a, row())).state).toBe('saved')
    expect(a.sent.some((s) => s.path.includes('text-messaging'))).toBe(false)
  })

  it.each([
    ['code', { text: 'Hi {{ first_name }}' }],
    ['no words', { text: null }]
  ])('refuses a text with %s before anything is claimed', async (_w, over) => {
    const r = row()
    const result = await save(account({ sms: 'active' }), r, {
      flow: withTexts(over)
    })
    expect(result).toMatchObject({ state: 'refused' })
    expect(JSON.stringify(result)).toContain('Text 1 cannot be saved')
    expect(r.state.claims).toBe(0)
  })

  it('writes nothing when the words changed after the click', async () => {
    const a = account({ sms: 'active' })
    const r = row()
    r.state.changed = withTexts({ text: 'Other words' }).emails
    expect(await save(a, r, { flow: withTexts() })).toMatchObject({
      state: 'paused',
      note: 'A message changed while you clicked. Click Save again.'
    })
    expect(a.writes()).toEqual([])
  })
})
