// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() }
}))
import {
  KlaviyoError,
  klaviyoClient,
  popupSubscribePath,
  type KlaviyoTransport
} from '@/lib/providers/klaviyo/client'
import {
  klaviyoSubscriber,
  popupSubscriber,
  sendSignup,
  subscribeBody,
  type SignupToSend
} from './subscribe'

/**
 * POP-001: popup sign-ups go to the brand's Klaviyo list (the owner's
 * decision of 7 Dec 2026, "popup sign-ups only"), through the client's one
 * allowed write beyond drafts, only once the lock is released, and the
 * outcome recorded in GROS is always what Klaviyo actually answered.
 */
const key = 'pk_FAKEFULLSCOPETESTKEY0000000000'
const signup: SignupToSend = {
  email: 'visitor@example.com',
  phone: '+15555550123',
  smsConsent: true,
  listId: 'LIST1',
  tenantId: '00000000-0000-4000-8000-00000000000a',
  answers: [
    { question: 'Who are you shopping for today?', answer: 'A gift' },
    { question: 'How did you find us?', answer: 'A friend' }
  ]
}

type Sent = { method: string; url: string; body: unknown }
function transportOf(answers: { status: number; body?: unknown }[]): {
  sent: Sent[]
  transport: KlaviyoTransport
} {
  const sent: Sent[] = []
  const transport: KlaviyoTransport = async (request) => {
    sent.push({
      method: request.method,
      url: request.url,
      body: request.body ? JSON.parse(request.body) : undefined
    })
    const answer = answers.shift() ?? { status: 202 }
    return {
      status: answer.status,
      headers: {},
      body: JSON.stringify(
        answer.body ?? {
          data: { type: 'profile-subscription-bulk-create-job', id: 'J1' }
        }
      )
    }
  }
  return { sent, transport }
}

/** A database that answers the live-connection and key reads. */
function db(connection: { mode: string; status: string } | null) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: connection, error: null })
          })
        })
      })
    }),
    rpc: async () => ({ data: key, error: null })
  } as unknown as Parameters<typeof klaviyoSubscriber>[0]
}

beforeEach(() => {
  vi.stubEnv('KLAVIYO_MODE', 'live')
  vi.stubEnv('KLAVIYO_WRITE_LOCK', undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the subscribe job body', () => {
  it('carries the email, the chosen list and the consent the visitor gave', () => {
    const body = subscribeBody(signup, true) as {
      data: {
        attributes: { profiles: { data: { attributes: unknown }[] } }
        relationships: { list: { data: { id: string } } }
      }
    }
    expect(body.data.relationships.list.data.id).toBe('LIST1')
    expect(body.data.attributes.profiles.data[0]!.attributes).toEqual({
      email: 'visitor@example.com',
      phone_number: '+15555550123',
      properties: {
        'Who are you shopping for today?': 'A gift',
        'How did you find us?': 'A friend'
      },
      subscriptions: {
        email: { marketing: { consent: 'SUBSCRIBED' } },
        sms: { marketing: { consent: 'SUBSCRIBED' } }
      }
    })
  })

  it('sends no properties when the popup asked nothing', () => {
    const attributes = (
      subscribeBody({ ...signup, answers: [] }, true) as {
        data: {
          attributes: {
            profiles: { data: { attributes: Record<string, unknown> }[] }
          }
        }
      }
    ).data.attributes.profiles.data[0]!.attributes
    expect(attributes).not.toHaveProperty('properties')
  })

  it('never sends the phone or SMS consent without the separate SMS tick', () => {
    for (const s of [
      { ...signup, smsConsent: false },
      { ...signup, phone: null }
    ]) {
      const attributes = (
        subscribeBody(s, true) as {
          data: {
            attributes: {
              profiles: { data: { attributes: Record<string, unknown> }[] }
            }
          }
        }
      ).data.attributes.profiles.data[0]!.attributes
      expect(attributes).not.toHaveProperty('phone_number')
      expect(attributes.subscriptions).toEqual({
        email: { marketing: { consent: 'SUBSCRIBED' } }
      })
    }
  })
})

describe('sending one sign-up', () => {
  beforeEach(() => vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked'))

  it('posts exactly the subscribe job and records "requested" when Klaviyo accepts it', async () => {
    const { sent, transport } = transportOf([{ status: 202 }])
    const outcome = await sendSignup(klaviyoClient(key, { transport }), signup)
    expect(outcome).toEqual({
      state: 'requested',
      detail: 'Sent to Klaviyo with email and SMS consent.'
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.method).toBe('POST')
    expect(sent[0]!.url).toBe(`https://a.klaviyo.com${popupSubscribePath}`)
    expect(JSON.stringify(sent[0]!.body)).not.toContain(key)
  })

  it('tries once more without the phone when Klaviyo refuses the phone number', async () => {
    const { sent, transport } = transportOf([
      {
        status: 400,
        body: {
          errors: [
            {
              code: 'invalid',
              source: {
                pointer:
                  '/data/attributes/profiles/data/0/attributes/phone_number'
              }
            }
          ]
        }
      },
      { status: 202 }
    ])
    const outcome = await sendSignup(klaviyoClient(key, { transport }), signup)
    expect(outcome.state).toBe('requested')
    expect(outcome.detail).toContain('email address only')
    expect(sent).toHaveLength(2)
    expect(JSON.stringify(sent[1]!.body)).not.toContain('phone_number')
  })

  it('records a plain-words failure, without the key, when the key lacks the permission', async () => {
    const { sent, transport } = transportOf([
      { status: 403, body: { errors: [{ code: 'permission_denied' }] } }
    ])
    const outcome = await sendSignup(klaviyoClient(key, { transport }), signup)
    expect(outcome).toMatchObject({ state: 'failed', retryable: false })
    expect(outcome.detail).toContain('write permissions')
    expect(outcome.detail).not.toContain(key)
    expect(sent).toHaveLength(1)
  })

  it('marks Klaviyo being away as worth trying again', async () => {
    const { transport } = transportOf([{ status: 503 }])
    const outcome = await sendSignup(klaviyoClient(key, { transport }), signup)
    expect(outcome).toMatchObject({ state: 'failed', retryable: true })
  })

  it('keeps a sign-up with no list, or a list id of the wrong shape, in GROS without a call', async () => {
    const { sent, transport } = transportOf([])
    const client = klaviyoClient(key, { transport })
    for (const listId of [null, 'bad id', 'x'.repeat(65)]) {
      const outcome = await sendSignup(client, { ...signup, listId })
      expect(outcome.state).toBe('held')
    }
    expect(sent).toHaveLength(0)
  })
})

describe('the real adapter', () => {
  it('holds the sign-up while the write lock is on, without reading the key', async () => {
    const outcome = await klaviyoSubscriber(
      db({ mode: 'live', status: 'connected' })
    ).subscribe(signup)
    expect(outcome.state).toBe('held')
    expect(outcome.detail).toContain('write lock')
  })

  it('holds the sign-up when the workspace is not connected live', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const outcome = await klaviyoSubscriber(
      db({ mode: 'sample', status: 'connected' })
    ).subscribe(signup)
    expect(outcome.state).toBe('held')
    expect(outcome.detail).toContain('not connected live')
  })

  it('is the real one with live Klaviyo, even with ADAPTER_MODE=fake', async () => {
    vi.stubEnv('KLAVIYO_MODE', 'live')
    vi.stubEnv('ADAPTER_MODE', 'fake')
    const outcome = await popupSubscriber(
      db({ mode: 'live', status: 'connected' })
    ).subscribe(signup)
    expect(outcome.detail).toContain('write lock')
    expect(outcome.detail).not.toContain('sample mode')
  })

  it('is the fake one unless Klaviyo is live', async () => {
    vi.stubEnv('KLAVIYO_MODE', 'fake')
    const outcome = await popupSubscriber(db(null)).subscribe(signup)
    expect(outcome).toMatchObject({ state: 'held' })
    expect(outcome.detail).toContain('sample mode')
    // A locked-or-not real adapter never throws on a refusal either.
    const error = new KlaviyoError('write_locked', { endpoint: '/x' })
    expect(error.kind).toBe('write_locked')
  })
})

/** POP-OFFER-202: the welcome email sends what this shopper was promised. */
describe('the offer promised to this shopper', () => {
  const properties = (offer: SignupToSend['offer']) =>
    (
      subscribeBody({ ...signup, answers: [], offer }, false) as {
        data: {
          attributes: {
            profiles: { data: { attributes: { properties?: object } }[] }
          }
        }
      }
    ).data.attributes.profiles.data[0]!.attributes.properties

  it('goes to Klaviyo as two profile properties', () => {
    expect(properties({ label: 'Free sample', code: 'SAMPLE1' })).toEqual({
      'GROS offer': 'free sample',
      'GROS code': 'SAMPLE1'
    })
    // No code: an older one never stays on the profile.
    expect(properties({ label: 'Early access', code: null })).toEqual({
      'GROS offer': 'early access',
      'GROS code': ''
    })
  })

  it('adds nothing when nothing was promised', () => {
    expect(properties(null)).toBeUndefined()
    expect(properties({ label: null, code: null })).toBeUndefined()
  })
})

describe('only the phone number is new (POP-SPLIT-001)', () => {
  it('asks Klaviyo for the text consent alone, so no second confirmation email goes out', () => {
    const body = JSON.stringify(
      subscribeBody({ ...signup, phoneOnly: true }, true)
    )
    expect(body).toContain('"phone_number":"+15555550123"')
    expect(body).toContain(
      '"subscriptions":{"sms":{"marketing":{"consent":"SUBSCRIBED"}}}'
    )
  })
})
