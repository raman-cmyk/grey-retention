// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  createKlaviyoSmsDraft,
  findKlaviyoSmsDraft,
  verifySmsSegment
} from './sms-campaign-draft'
import type { KlaviyoClient } from './client'

const draft = {
  id: '00000000-0000-4000-8000-000000000001',
  revision: 2,
  title: 'Spring launch',
  audience: 'SmsSegment01',
  body: 'Discover our new collection.'
}

describe('native Klaviyo SMS drafts', () => {
  it('writes one draft with the saved audience and provider opt-out controls', async () => {
    const write = vi
      .fn()
      .mockResolvedValue({ data: { type: 'campaign', id: 'Campaign01' } })
    const client = { write } as unknown as KlaviyoClient
    await expect(createKlaviyoSmsDraft(client, draft)).resolves.toBe(
      'Campaign01'
    )
    expect(write).toHaveBeenCalledTimes(1)
    const [method, path, payload, scope] = write.mock.calls[0]!
    expect([method, path, scope]).toEqual([
      'POST',
      '/api/campaigns',
      'campaigns:write'
    ])
    const attributes = payload.data.attributes
    expect(attributes.definition).not.toHaveProperty('send_settings')
    expect(attributes.audiences).toEqual([
      { temporary_id: 'sms-audience', included: [draft.audience], excluded: [] }
    ])
    expect(
      attributes.messages[0].variations[0].definition.details
    ).toMatchObject({
      channel: 'sms',
      body: draft.body,
      add_org_prefix: true,
      add_opt_out_language: true,
      message_hierarchy: [
        { message_format: 'RCS', message: draft.body },
        { message_format: 'SMS', message: draft.body }
      ]
    })
    expect(JSON.stringify(payload)).not.toContain('send_at')
  })
  it('requires consent in its own AND group for the exact active segment', async () => {
    const sms = {
      type: 'profile-marketing-consent',
      consent: {
        channel: 'sms',
        can_receive_marketing: true,
        consent_status: { subscription: 'subscribed' }
      }
    }
    const engaged = { type: 'profile-metric' }
    const row = (
      id: string,
      conditions: unknown[][],
      is_processing = false
    ) => ({
      data: {
        type: 'segment',
        id,
        attributes: {
          is_active: true,
          is_processing,
          definition: {
            condition_groups: conditions.map((conditions) => ({ conditions }))
          }
        }
      }
    })
    const get = vi
      .fn()
      .mockResolvedValueOnce(row('WrongSegment', [[sms]]))
      .mockResolvedValueOnce(row(draft.audience, [[sms, engaged]]))
      .mockResolvedValueOnce(row(draft.audience, [[sms]], true))
      .mockResolvedValueOnce(row(draft.audience, [[sms], [engaged]]))
    const client = { get } as unknown as KlaviyoClient
    for (let i = 0; i < 3; i++)
      await expect(verifySmsSegment(client, draft.audience)).resolves.toBe(
        false
      )
    await expect(verifySmsSegment(client, draft.audience)).resolves.toBe(true)
  })
  it('reconciles one exact marker read without trusting a fuzzy hit or partial page', async () => {
    const marker = `GROS SMS ${draft.id} r2`
    const hit = {
      type: 'campaign',
      id: 'Campaign01',
      attributes: {
        definition: { name: `${draft.title} · ${marker}`, description: marker }
      }
    }
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          {
            ...hit,
            attributes: {
              definition: { name: 'Other campaign', description: marker }
            }
          },
          hit
        ]
      })
      .mockResolvedValueOnce({
        data: [hit],
        links: { next: 'https://a.klaviyo.com/api/campaigns?page[cursor]=next' }
      })
      .mockResolvedValueOnce({ data: [hit, { ...hit, id: 'Campaign02' }] })
    const write = vi.fn()
    const client = { get, write } as unknown as KlaviyoClient
    await expect(findKlaviyoSmsDraft(client, draft)).resolves.toBe('Campaign01')
    await expect(findKlaviyoSmsDraft(client, draft)).resolves.toBeNull()
    await expect(findKlaviyoSmsDraft(client, draft)).resolves.toBeNull()
    expect(write).not.toHaveBeenCalled()
  })
})
