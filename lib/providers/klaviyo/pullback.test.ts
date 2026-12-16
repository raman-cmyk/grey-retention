// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { klaviyoClient } from './client'
const key = 'pk_' + 'a'.repeat(34)
afterEach(() => vi.unstubAllEnvs())
describe('narrow Klaviyo pullback adapter', () => {
  it('writes only the verified revert body to the campaign send job', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const transport = vi
      .fn()
      .mockResolvedValue({ status: 204, body: '', headers: {} })
    await klaviyoClient(key, { transport }).revertCampaign!('Campaign01')
    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PATCH',
        url: 'https://a.klaviyo.com/api/campaign-send-jobs/Campaign01',
        body: JSON.stringify({
          data: {
            type: 'campaign-send-job',
            id: 'Campaign01',
            attributes: { action: 'revert' }
          }
        })
      })
    )
  })
  it('retains the global lock and rejects malformed identities before transport', async () => {
    const transport = vi.fn()
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'locked')
    await expect(
      klaviyoClient(key, { transport }).revertCampaign!('Campaign01')
    ).rejects.toMatchObject({ kind: 'write_locked' })
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    await expect(
      klaviyoClient(key, { transport }).revertCampaign!('../other')
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(transport).not.toHaveBeenCalled()
  })
})
