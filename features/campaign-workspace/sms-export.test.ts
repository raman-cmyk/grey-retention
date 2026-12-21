// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  read: vi.fn(),
  readiness: vi.fn(),
  verify: vi.fn(),
  create: vi.fn(),
  find: vi.fn()
}))
vi.mock('./sms-drafts', async (actual) => ({
  ...(await actual<typeof import('./sms-drafts')>()),
  readSmsDraft: m.read
}))
vi.mock('@/lib/providers/klaviyo/sms-readiness', () => ({
  readSmsReadiness: m.readiness
}))
vi.mock('@/lib/providers/klaviyo/sms-campaign-draft', () => ({
  verifySmsSegment: m.verify,
  createKlaviyoSmsDraft: m.create,
  findKlaviyoSmsDraft: m.find
}))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => true
}))
import { exportSmsDraft } from './sms-export'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import type { SetupDb } from './setup-store'

const id = '00000000-0000-4000-8000-000000000001'
const ready = {
  id,
  revision: 1,
  title: 'Spring launch',
  segment_id: 'SmsSegment',
  body: 'Spring is here.',
  klaviyo_draft_attempt: null,
  klaviyo_campaign_id: null
}
const pending = { ...ready, klaviyo_draft_attempt: id }
const request = { op: 'exportSms' as const, id, revision: 1 }
function testExport(op: 'exportSms' | 'checkSmsExport' = request.op) {
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null })
  const db = {} as SetupDb
  return {
    rpc,
    run: () =>
      exportSmsDraft(
        db,
        id,
        id,
        { ...request, op },
        {
          service: () => ({ rpc }) as unknown as SetupDb,
          client: async () => ({}) as KlaviyoClient
        }
      )
  }
}
beforeEach(() => {
  vi.resetAllMocks()
  m.read.mockResolvedValue(ready)
  m.readiness.mockResolvedValue({
    complete: true,
    configured: true,
    countries: ['AU', 'GB']
  })
  m.verify.mockResolvedValue(true)
  m.create.mockResolvedValue('Campaign01')
})
describe('SMS export ownership and recovery', () => {
  it('claims the exact revision before creating a draft and saves its receipt', async () => {
    const saved = { ...pending, klaviyo_campaign_id: 'Campaign01' }
    m.read.mockResolvedValueOnce(ready).mockResolvedValueOnce(saved)
    const s = testExport()
    await expect(s.run()).resolves.toEqual(saved)
    expect(s.rpc).toHaveBeenNthCalledWith(
      1,
      'begin_campaign_sms_klaviyo_draft',
      expect.objectContaining({ t: id, actor: id, target: id, expected: 1 })
    )
    expect(s.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      m.create.mock.invocationCallOrder[0]!
    )
    expect(s.rpc).toHaveBeenNthCalledWith(
      2,
      'finish_campaign_sms_klaviyo_draft',
      expect.objectContaining({ remote: 'Campaign01' })
    )
  })
  it('blocks native draft creation when no approved sender or active segment is verified', async () => {
    m.readiness.mockResolvedValue({
      complete: true,
      configured: false,
      countries: []
    })
    await expect(testExport().run()).rejects.toThrow('Verify the brand')
    m.readiness.mockResolvedValue({
      complete: true,
      configured: true,
      countries: ['GB']
    })
    m.verify.mockResolvedValue(false)
    await expect(testExport().run()).rejects.toThrow(
      'requires SMS marketing consent'
    )
    expect(m.create).not.toHaveBeenCalled()
  })
  it('only reconciles a previously claimed draft, even if the create button is retried', async () => {
    m.read.mockResolvedValue(pending)
    m.find.mockResolvedValue(null)
    const s = testExport()
    await expect(s.run()).resolves.toEqual(pending)
    expect(m.find).toHaveBeenCalledTimes(1)
    expect(s.rpc).not.toHaveBeenCalled()
    expect(m.create).not.toHaveBeenCalled()
  })
  it('leaves a lost response claimed rather than writing a second campaign', async () => {
    m.create.mockRejectedValue(new Error('Connection reset'))
    m.read.mockResolvedValueOnce(ready).mockResolvedValueOnce(pending)
    const s = testExport()
    await expect(s.run()).resolves.toEqual(pending)
    expect(s.rpc).toHaveBeenCalledTimes(1)
  })
  it('does not create from the status-only action or when another request claims the revision', async () => {
    await testExport('checkSmsExport').run()
    const s = testExport()
    s.rpc.mockResolvedValue({ data: false, error: null })
    await s.run()
    expect(m.create).not.toHaveBeenCalled()
  })
  it('rejects a revision changed during preflight without updating the client revision', async () => {
    const s = testExport()
    m.read
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce({ ...ready, revision: 2 })
    s.rpc.mockResolvedValue({ data: false, error: null })
    await expect(s.run()).rejects.toThrow('This SMS draft changed')
    expect(m.create).not.toHaveBeenCalled()
  })
})
