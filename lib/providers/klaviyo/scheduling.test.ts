// @vitest-environment node
import { afterEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { klaviyoClient } from './client'
const key = 'pk_FAKEFULLSCOPETESTKEY0000000000'
afterEach(() => vi.unstubAllEnvs())
describe('explicit future scheduling adapter', () => {
  it('keeps the global write lock authoritative for the new scheduling path', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'locked')
    const transport = vi.fn()
    await expect(
      klaviyoClient(key, { transport }).scheduleMessage!(
        'Message1',
        '2099-04-01T10:00:00Z'
      )
    ).rejects.toMatchObject({ kind: 'write_locked' })
    expect(transport).not.toHaveBeenCalled()
  })
  it('uses only the typed message schedule endpoint and an absolute future time', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const transport = vi.fn<import('./client').KlaviyoTransport>(async () => ({
      status: 201,
      headers: {},
      body: '{"data":{"id":"Schedule1"}}'
    }))
    const client = klaviyoClient(key, { transport })
    await client.scheduleMessage!('Message1', '2099-04-01T10:00:00Z')
    expect(transport.mock.calls[0]![0]).toMatchObject({
      method: 'POST',
      url: 'https://a.klaviyo.com/api/campaign-message-schedule'
    })
    const body = JSON.parse(transport.mock.calls[0]![0].body!)
    expect(body.data).toEqual({
      type: 'campaign-message-schedule',
      attributes: { send_time: '2099-04-01T10:00:00.000Z', strategy: 'static' },
      relationships: {
        'campaign-message': {
          data: { type: 'campaign-message', id: 'Message1' }
        }
      }
    })
    await expect(
      client.write(
        'POST',
        '/api/campaign-message-schedule',
        body,
        'campaigns:write'
      )
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it.each(['bad time', '2000-01-01T00:00:00Z'])(
    'refuses an invalid or past time before any network call',
    async (time) => {
      vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
      const transport = vi.fn()
      await expect(
        klaviyoClient(key, { transport }).scheduleMessage!('Message1', time)
      ).rejects.toMatchObject({ kind: 'rejected' })
      expect(transport).not.toHaveBeenCalled()
    }
  )
})
