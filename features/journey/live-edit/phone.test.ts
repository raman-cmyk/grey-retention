import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  klaviyoClient,
  type KlaviyoResponse
} from '@/lib/providers/klaviyo/client'
import { previewSendBody } from '@/lib/providers/klaviyo/preview-send'
import { clearPhoneTemplates, phoneTemplateName, sendToPhone } from './phone'

type Sent = { method: string; path: string; body: unknown }
const answer = (status: number, body: unknown = {}): KlaviyoResponse => ({
  status,
  headers: {},
  body: JSON.stringify(body)
})
function account(first: (it: Sent) => KlaviyoResponse | null = () => null) {
  const sent: Sent[] = []
  const client = klaviyoClient(`pk_${'a'.repeat(34)}`, {
    maxWaits: 0,
    transport: async (request) => {
      const it = {
        method: request.method,
        path: new URL(request.url).pathname,
        body: request.body ? (JSON.parse(request.body) as unknown) : null
      }
      sent.push(it)
      return (
        first(it) ??
        (it.path === '/api/templates'
          ? answer(201, { data: { type: 'template', id: 'Tpl1' } })
          : answer(202, {
              data: { type: 'template-preview-send-job', id: 'Job1' }
            }))
      )
    }
  })
  return { client, sent }
}

beforeEach(() => {
  vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('Send to my phone', () => {
  it('makes a template of its own and sends that once, to the one address', async () => {
    const { client, sent } = account()
    const result = await sendToPhone(client, '<p>Hi</p>', 'me@shop.example')
    expect(result.message).toContain('me@shop.example')
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/templates',
        body: {
          data: {
            type: 'template',
            attributes: {
              name: phoneTemplateName,
              editor_type: 'CODE',
              html: '<p>Hi</p>'
            }
          }
        }
      },
      {
        method: 'POST',
        path: '/api/template-preview-send-jobs',
        body: {
          data: {
            type: 'template-preview-send-job',
            attributes: { recipients: ['me@shop.example'] },
            relationships: {
              template: { data: { type: 'template', id: 'Tpl1' } }
            }
          }
        }
      }
    ])
  })

  it('sends only for the store whose key the lock is released for', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_00000:aaaa')
    const other = account()
    const no = await sendToPhone(other.client, '<p>Hi</p>', 'me@shop.example')
    expect(no.error).toContain('switched off')
    expect(other.sent).toEqual([])
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'only:pk_aaaaa:aaaa')
    const own = account()
    const yes = await sendToPhone(own.client, '<p>Hi</p>', 'me@shop.example')
    expect(yes.error).toBeUndefined()
  })

  it('asks Klaviyo nothing while the write lock is on', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', undefined)
    const { client, sent } = account()
    const result = await sendToPhone(client, '<p>Hi</p>', 'me@shop.example')
    expect(result.error).toContain('switched off')
    await expect(
      client.sendTemplatePreview!('Tpl1', 'me@shop.example')
    ).rejects.toMatchObject({ kind: 'write_locked' })
    expect(sent).toEqual([])
  })

  it.each([
    [500, '/api/template-preview-send-jobs', 'Look in your inbox'],
    [429, '/api/template-preview-send-jobs', 'Nothing was sent'],
    [400, '/api/template-preview-send-jobs', 'Klaviyo said no'],
    [500, '/api/templates', 'Nothing was sent'],
    [403, '/api/templates', 'permission for Templates']
  ])('after a %i from %s it never tries again', async (status, path, words) => {
    const { client, sent } = account((it) =>
      it.path === path ? answer(status) : null
    )
    const result = await sendToPhone(client, '<p>Hi</p>', 'me@shop.example')
    expect(result.error).toContain(words)
    expect(sent.filter((it) => it.path === path)).toHaveLength(1)
  })

  it('refuses anything that is not one address', () => {
    for (const to of ['', 'me', 'a@shop.example,b@shop.example'])
      expect(() => previewSendBody('Tpl1', to)).toThrow()
    expect(() => previewSendBody('../lists', 'me@shop.example')).toThrow()
  })

  it('takes away only its own old templates', async () => {
    const it = (id: string, name: string, created: string) => ({
      id,
      attributes: { name, created }
    })
    const { client, sent } = account((request) =>
      request.method === 'GET'
        ? answer(200, {
            data: [
              it('Old1', phoneTemplateName, '2026-12-29T10:00:00+00:00'),
              it('New1', phoneTemplateName, '2026-12-29T11:50:00+00:00'),
              it('Shop', 'Welcome 1', '2026-01-01T10:00:00+00:00'),
              it('Odd1', phoneTemplateName, 'no time')
            ]
          })
        : { status: 204, headers: {}, body: '' }
    )
    await clearPhoneTemplates(client, new Date('2026-12-29T12:00:00Z'))
    expect(sent.filter((s) => s.method !== 'GET').map((s) => s.path)).toEqual([
      '/api/templates/Old1'
    ])
  })
})
