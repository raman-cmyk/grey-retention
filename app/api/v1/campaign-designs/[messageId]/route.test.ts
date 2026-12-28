// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  source: vi.fn(),
  read: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: mocks.context
}))
vi.mock('@/features/results/live', () => ({ resultsSourceFor: mocks.source }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/campaign-workspace/klaviyo-design', () => ({
  readKlaviyoDesign: mocks.read
}))
import { GET } from './route'

const ask = (messageId: string) =>
  GET(new Request('https://example.test/'), {
    params: Promise.resolve({ messageId })
  })
beforeEach(() => {
  vi.resetAllMocks()
  mocks.context.mockResolvedValue({ kind: 'client', tenantId: 'mine' })
  mocks.source.mockResolvedValue({ kind: 'live', client: 'my-client' })
  mocks.read.mockResolvedValue({ state: 'ready', html: '<p>Hi</p>' })
})

it('reads with the signed-in workspace’s own Klaviyo account', async () => {
  const response = await ask('Msg1')
  expect(await response.json()).toEqual({ state: 'ready', html: '<p>Hi</p>' })
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(mocks.source.mock.calls[0]![1]).toBe('mine')
  expect(mocks.read).toHaveBeenCalledWith('my-client', 'Msg1')
})
it('refuses a visitor who is not signed in, and a wrong id', async () => {
  expect((await ask('../accounts')).status).toBe(400)
  mocks.context.mockResolvedValue(null)
  expect((await ask('Msg1')).status).toBe(401)
  expect(mocks.source).not.toHaveBeenCalled()
})
it('says when Klaviyo is not connected', async () => {
  mocks.source.mockResolvedValue({ kind: 'off', reason: 'klaviyo_off' })
  expect(await (await ask('Msg1')).json()).toEqual({
    state: 'failed',
    reason: 'not_connected'
  })
  expect(mocks.read).not.toHaveBeenCalled()
})
