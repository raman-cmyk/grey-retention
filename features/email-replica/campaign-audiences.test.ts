// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ history: vi.fn() }))
vi.mock('@/features/brand/onboarding/history/read', () => ({
  readKlaviyoHistory: m.history
}))
import { campaignAudiences } from './campaign-checks'
const segment = {
  id: 'real90',
  name: 'Engaged 90 days',
  kind: 'segment',
  active: true,
  excludedOnly: false
}
beforeEach(() => vi.clearAllMocks())
describe('cached campaign audience readiness', () => {
  it.each([
    { segments: false, audiences: true },
    { segments: true, audiences: false }
  ])('refuses incomplete segment or exclusion data (%j)', async (parts) => {
    m.history.mockResolvedValue({
      live: true,
      history: { parts, audiences: [segment] }
    })
    expect(await campaignAudiences({} as never, 'tenant')).toEqual([])
  })
  it('preserves exact eligible identities and excludes lists, inactive and suppressed audiences', async () => {
    m.history.mockResolvedValue({
      live: true,
      history: {
        parts: { segments: true, audiences: true },
        audiences: [
          segment,
          { ...segment, id: 'inactive', active: false },
          { ...segment, id: 'excluded', excludedOnly: true },
          { ...segment, id: 'list', kind: 'list' },
          { ...segment, id: 'all', name: 'All subscribers' }
        ]
      }
    })
    expect(await campaignAudiences({} as never, 'tenant')).toEqual([
      { id: 'real90', label: 'Engaged 90 days' }
    ])
    expect(m.history).toHaveBeenCalledWith(expect.anything(), 'tenant')
  })
})
