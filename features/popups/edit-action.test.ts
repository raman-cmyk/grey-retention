import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  read: vi.fn(),
  setup: vi.fn(),
  run: vi.fn(),
  service: vi.fn(),
  brand: vi.fn(),
  ai: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.db }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
vi.mock('@/features/ai/run', () => ({ runAi: m.ai }))
vi.mock('@/features/ai/setup', () => ({
  aiSetup: m.setup,
  cappedAiEnv: vi.fn()
}))
vi.mock('@/features/agents/runtime', () => ({ runAgent: m.run }))
vi.mock('./data', () => ({
  readBrandPopup: m.read,
  readBrandInputs: m.brand,
  readPhotoChecks: async () => new Map()
}))
vi.mock('@/features/onboarding/photo-library', () => ({
  readPhotoLibrary: async () => []
}))
vi.mock('@/features/onboarding/brand-fonts', () => ({
  brandFonts: async () => []
}))
import { editPopup } from './edit-action'

const id = '00000000-0000-4000-8000-000000000010'
const request = () => ({
  id,
  expected: 1,
  step: 'signup',
  request: 'Improve the headline',
  content: {}
})
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ tenantRole: 'owner', tenantId: id })
  m.db.mockResolvedValue({})
  m.read.mockResolvedValue({
    popup: { id, status: 'draft', revision: 1 },
    version: { compiled: { boundSlots: [], interaction: { kind: 'none' } } }
  })
  m.brand.mockResolvedValue({ brandName: 'Meadow', logo: null })
  m.service.mockReturnValue({
    rpc: vi.fn().mockResolvedValue({ data: 'reservation', error: null })
  })
  m.setup.mockReturnValue({ ready: true, provider: 'fake' })
})
describe('popup AI authorization', () => {
  it('uses the registered optimization prompt and rejects an unselected patch', async () => {
    m.setup.mockReturnValue({ ready: true, provider: 'gemini' })
    const output = {
      message: 'Clearer button.',
      values: { submitLabel: 'Join the list' },
      display: {},
      design: {},
      questions: null
    }
    m.run.mockResolvedValue({ ok: true, provider: 'gemini', output })
    expect(
      await editPopup({ ...request(), intent: 'optimize', areas: ['cta'] })
    ).toMatchObject({ content: { values: { submitLabel: 'Join the list' } } })
    expect(m.run.mock.calls[0]![0].name).toBe('popup-optimization-preview')
    expect(
      await editPopup({ ...request(), intent: 'optimize', areas: ['headline'] })
    ).toHaveProperty('error')
    const calls = m.run.mock.calls.length
    expect(
      await editPopup({ ...request(), intent: 'optimize' })
    ).toHaveProperty('error')
    expect(m.run.mock.calls.length).toBe(calls)
  })
  it('routes display recommendations through the registered agent and rejects scope expansion', async () => {
    m.setup.mockReturnValue({ ready: true, provider: 'gemini' })
    const output = {
      message: 'Wait for browsing.',
      values: {},
      display: { delaySeconds: 9 },
      design: {},
      questions: null
    }
    m.run.mockResolvedValue({ ok: true, provider: 'gemini', output })
    expect(await editPopup({ ...request(), intent: 'display' })).toMatchObject({
      content: { display: { delaySeconds: 9 } }
    })
    expect(m.run.mock.calls[0]![0].name).toBe('popup-display-optimizer')
    m.run.mockResolvedValue({
      ok: true,
      provider: 'gemini',
      output: { ...output, display: { exclude: [] } }
    })
    expect(await editPopup({ ...request(), intent: 'display' })).toHaveProperty(
      'error'
    )
    m.run.mockResolvedValue({
      ok: true,
      provider: 'gemini',
      output: { ...output, display: { delaySeconds: 999 } }
    })
    expect(await editPopup({ ...request(), intent: 'display' })).toHaveProperty(
      'error'
    )
  })
  it('uses the service connection only for authorized AI metering and memory', async () => {
    m.setup.mockReturnValue({ ready: true, provider: 'gemini' })
    m.run.mockResolvedValue({
      ok: true,
      provider: 'gemini',
      output: {
        message: 'Updated.',
        values: { heading: 'Welcome' },
        display: {},
        design: {},
        questions: null
      }
    })
    expect(await editPopup(request())).toMatchObject({
      content: { values: { heading: 'Welcome' } }
    })
    const context = m.run.mock.calls[0]![2]
    await context.ai({ purpose: 'copy' })
    const ledger = m.ai.mock.calls[0]![1].ledger
    await ledger.reserve({
      tenantId: id,
      operationId: 'test',
      feature: 'copy',
      estimateMicro: 1
    })
    expect(m.service.mock.results[0]!.value.rpc).toHaveBeenCalledWith(
      'reserve_ai_usage',
      expect.objectContaining({ t: id })
    )
    expect(m.read).toHaveBeenCalledWith({}, id, id)
  })
  it('returns a clear error when server-only metering is unavailable', async () => {
    m.setup.mockReturnValue({ ready: true, provider: 'gemini' })
    m.service.mockReturnValue(null)
    expect(await editPopup(request())).toMatchObject({
      error: expect.stringContaining('temporarily unavailable')
    })
    expect(m.run).not.toHaveBeenCalled()
  })
  it('denies staff before any database or AI access', async () => {
    m.context.mockResolvedValue({ tenantRole: 'staff', tenantId: id })
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.db).not.toHaveBeenCalled()
    expect(m.service).not.toHaveBeenCalled()
    expect(m.run).not.toHaveBeenCalled()
  })
  it('reads the popup only under the authenticated tenant and denies missing resources', async () => {
    m.read.mockResolvedValue(null)
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.read).toHaveBeenCalledWith({}, id, id)
    expect(m.run).not.toHaveBeenCalled()
  })
  it('refuses stale and archived drafts before spending AI', async () => {
    m.read
      .mockResolvedValueOnce({
        popup: { revision: 2, status: 'draft' },
        version: {}
      })
      .mockResolvedValueOnce({
        popup: { revision: 1, status: 'archived' },
        version: {}
      })
    expect(await editPopup(request())).toHaveProperty('error')
    expect(await editPopup(request())).toHaveProperty('error')
    expect(m.run).not.toHaveBeenCalled()
  })
  it('refuses invalid input and does not present fake AI as a real edit', async () => {
    expect(
      await editPopup({ ...request(), request: 'x'.repeat(2001) })
    ).toHaveProperty('error')
    expect(m.read).not.toHaveBeenCalled()
    expect(await editPopup(request())).toMatchObject({
      error: expect.stringContaining('not connected')
    })
    expect(m.run).not.toHaveBeenCalled()
  })
})
