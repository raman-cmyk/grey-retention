// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  service: vi.fn(),
  user: vi.fn(),
  connect: vi.fn(),
  check: vi.fn(),
  env: { AUTH_MODE: 'supabase' }
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.user }))
vi.mock('@/lib/env/server', () => ({ getServerEnvironment: () => m.env }))
vi.mock('./connect', async (actual) => ({
  ...(await actual<typeof import('./connect')>()),
  connectStoreKey: m.connect
}))
vi.mock('./check', () => ({ checkStore: m.check }))
import {
  checkShopifyNow,
  connectShopifyKey,
  disconnectShopifyStore
} from './actions'

const form = (over: Record<string, string> = {}) => {
  const data = new FormData()
  for (const [name, value] of Object.entries({
    shop: 'https://cedar-lane.myshopify.com/admin',
    clientId: ` ${'b'.repeat(32)} `,
    clientSecret: 'shpss_not_a_real_secret_0000',
    ...over
  }))
    data.set(name, value)
  return data
}
const rpc = vi.fn()
beforeEach(() => {
  vi.stubEnv('SHOPIFY_MODE', 'live')
  m.env.AUTH_MODE = 'supabase'
  m.context.mockResolvedValue({
    tenantId: 't',
    userId: 'u',
    tenantRole: 'owner'
  })
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: { domain: 'www.x.example' } })
  }
  rpc.mockResolvedValue({ data: null, error: null })
  m.service.mockReturnValue({ from: () => chain, rpc })
  m.user.mockResolvedValue({ rpc })
  m.connect.mockResolvedValue({ message: 'Shopify connected: Cedar.' })
  m.check.mockResolvedValue({
    state: 'checked',
    products: 1,
    codes: 1,
    whole: true
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('connecting Shopify in Settings', () => {
  it('checks what was pasted, connects, and checks the codes at once', async () => {
    expect(await connectShopifyKey({}, form())).toEqual({
      message: 'Shopify connected: Cedar.'
    })
    expect(m.connect.mock.calls[0]![1]).toMatchObject({
      tenantId: 't',
      userId: 'u',
      mode: 'live',
      website: 'www.x.example',
      key: { domain: 'cedar-lane.myshopify.com', clientId: 'b'.repeat(32) }
    })
    expect(m.check).toHaveBeenCalledOnce()
  })
  it('checks no codes yet in what may be another brand’s store', async () => {
    m.connect.mockResolvedValue({ message: 'Connected. Wrong?', other: true })
    expect(await connectShopifyKey({}, form())).toEqual({
      message: 'Connected. Wrong?'
    })
    expect(m.check).not.toHaveBeenCalled()
  })
  it('sends nothing for a wrong address or key', async () => {
    for (const over of [
      { shop: 'evil.example' },
      { clientId: '12345' },
      { clientSecret: 'shpat_0000000000000000' }
    ] as Record<string, string>[])
      expect((await connectShopifyKey({}, form(over))).error).toBeTruthy()
    expect(m.connect).not.toHaveBeenCalled()
  })
  it('is only for the owner, and only while the switch is on', async () => {
    for (const role of ['admin', 'staff']) {
      m.context.mockResolvedValue({ tenantId: 't', tenantRole: role })
      for (const act of [
        () => connectShopifyKey({}, form()),
        checkShopifyNow,
        disconnectShopifyStore
      ])
        expect((await act()).error).toContain('Only the workspace owner')
    }
    m.context.mockResolvedValue({
      tenantId: 't',
      userId: 'u',
      tenantRole: 'owner'
    })
    vi.stubEnv('SHOPIFY_MODE', '')
    expect((await connectShopifyKey({}, form())).error).toContain('not set up')
    expect((await checkShopifyNow()).error).toContain('not set up')
    expect(m.connect).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('says what "Check now" found', async () => {
    expect((await checkShopifyNow()).message).toContain('up to date')
    m.check.mockResolvedValueOnce({ state: 'checked', whole: false })
    expect((await checkShopifyNow()).message).toContain('in part')
    for (const [state, words] of [
      ['expired', 'stopped accepting'],
      ['none', 'Connect your store first'],
      ['failed', 'could not reach']
    ] as const) {
      m.check.mockResolvedValue({ state })
      expect((await checkShopifyNow()).error).toContain(words)
    }
    m.check.mockClear()
    rpc.mockResolvedValue({ data: null, error: { code: 'PT409' } })
    expect((await checkShopifyNow()).error).toContain('Wait 15 minutes')
    expect(m.check).not.toHaveBeenCalled()
  })
  it('lets the owner disconnect even with the switch off', async () => {
    vi.stubEnv('SHOPIFY_MODE', '')
    expect((await disconnectShopifyStore()).message).toContain('disconnected')
    expect(rpc).toHaveBeenCalledWith('disconnect_shopify', { t: 't' })
    rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    expect((await disconnectShopifyStore()).error).toContain('could not be')
  })
})
