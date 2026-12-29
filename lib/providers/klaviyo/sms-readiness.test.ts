// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { readSmsReadiness } from './sms-readiness'
import { KlaviyoError, type KlaviyoClient } from './client'
function fixture(status = 'active', registration = 'approved') {
  const get = vi.fn(async (path: string) =>
    path.startsWith('/api/accounts')
      ? { data: [{ id: 'Account01' }] }
      : path.startsWith('/api/text-messaging-configurations')
        ? {
            data: {
              id: 'Account01',
              attributes: {
                status: 'active',
                org_prefix: 'Example',
                opt_out_language: 'Reply STOP to opt out'
              }
            }
          }
        : {
            data: [
              {
                id: 'Sender01',
                attributes: {
                  status,
                  sender_identifier: '+18005550100',
                  sender_details: { country: 'US' }
                },
                relationships: {
                  'text-messaging-sender-registration': {
                    data: { id: 'Register01' }
                  }
                }
              }
            ],
            included: [
              {
                type: 'text-messaging-sender-registration',
                id: 'Register01',
                attributes: { status: registration }
              }
            ],
            links: { next: null }
          }
  )
  return { get, client: { get } as unknown as KlaviyoClient }
}
describe('read-only SMS sender readiness', () => {
  it('requires active configuration and matching approved sender registration', async () => {
    const s = fixture()
    expect(await readSmsReadiness(s.client)).toMatchObject({
      configured: true,
      countries: ['US'],
      complete: true
    })
    expect(s.get).toHaveBeenCalledWith(
      expect.stringContaining('/api/text-messaging-senders'),
      'sender-config:read'
    )
  })
  for (const [status, registration] of [
    ['pending_registration', 'approved'],
    ['active', 'in_review'],
    ['suspended', 'approved']
  ])
    it(`blocks ${status}/${registration}`, async () => {
      expect(
        (await readSmsReadiness(fixture(status, registration).client))
          .configured
      ).toBe(false)
    })
  it.each([
    ['alpha', null, true],
    ['long_code', null, true],
    ['toll_free', null, false],
    // Klaviyo does not speak of a registration at all: not known.
    ['alpha', undefined, false],
    [undefined, null, false]
  ])('a %s sender with registration %s', async (sender_type, data, ready) => {
    const s = fixture()
    const answer = s.get.getMockImplementation()!
    s.get.mockImplementation(async (path) => {
      const got = await answer(path)
      if (!path.startsWith('/api/text-messaging-senders')) return got
      return {
        data: [
          {
            id: 'Sender01',
            attributes: {
              status: 'active',
              sender_type,
              sender_identifier: 'EXAMPLE',
              sender_details: { country: 'GB' }
            },
            relationships:
              data === undefined
                ? {}
                : { 'text-messaging-sender-registration': { data } }
          }
        ]
      } as never
    })
    expect((await readSmsReadiness(s.client)).configured).toBe(ready)
  })
  it.each(['rate_limited', 'unavailable', 'bad_key'] as const)(
    'says when Klaviyo did not answer: %s',
    async (kind) => {
      const s = fixture()
      s.get.mockRejectedValue(new KlaviyoError(kind, { endpoint: '/api/x' }))
      expect(await readSmsReadiness(s.client)).toMatchObject({
        configured: false,
        complete: false,
        failure: kind
      })
    }
  )
  it('fails closed on missing scopes without provisioning a number', async () => {
    const s = fixture()
    s.get.mockRejectedValue(
      new KlaviyoError('missing_scope', {
        endpoint: '/api/text-messaging-senders',
        scope: 'sender-config:read'
      })
    )
    expect(await readSmsReadiness(s.client)).toMatchObject({
      configured: false,
      complete: false,
      reason: expect.stringContaining('sender-config:read')
    })
  })
  it('does not accept incomplete or cross-origin pagination', async () => {
    const s = fixture()
    s.get.mockImplementation(async (path) =>
      path.startsWith('/api/accounts')
        ? { data: [{ id: 'Account01' }] }
        : path.startsWith('/api/text-messaging-configurations')
          ? {
              data: {
                id: 'Account01',
                attributes: {
                  status: 'active',
                  org_prefix: 'Example',
                  opt_out_language: 'STOP'
                }
              }
            }
          : ({
              data: [],
              included: [],
              links: { next: 'https://other.test/api/text-messaging-senders' }
            } as never)
    )
    expect((await readSmsReadiness(s.client)).complete).toBe(false)
    expect(s.get).not.toHaveBeenCalledWith(
      expect.stringContaining('other.test'),
      expect.anything()
    )
  })
})
