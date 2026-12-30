// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ own: vi.fn(), ai: vi.fn(), swap: vi.fn() }))
const id = '00000000-0000-4000-8000-000000000001'
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: async () => ({
    kind: 'client',
    tenantRole: 'owner',
    tenantId: id,
    userId: id
  })
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: async () => null
}))
vi.mock('@/features/gros/work-worker', () => ({
  draftCreationEnabled: () => false
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('@/features/ai/run', () => ({ runAi: m.ai }))
vi.mock('./campaign-worker', () => ({ runReferenceCampaign: vi.fn() }))
vi.mock('./campaign-checks', () => ({
  campaignAudiences: async () => [],
  checkCampaignContent: vi.fn()
}))
vi.mock('./design-chat-context', () => ({
  designChatContext: async () => ({})
}))
vi.mock('./picture-swap', () => ({ proposePictureSwap: m.swap }))
vi.mock('./campaign-store', () => ({
  ownReferenceCampaign: m.own,
  campaignRpc: vi.fn(),
  campaignTable: vi.fn()
}))
import { suggestReferenceDraftRevision } from './campaign-actions'

const ask = () =>
  suggestReferenceDraftRevision({
    id,
    revision: 1,
    instruction: 'I dont like the last imag',
    history: []
  })
const answer = (next: string | null, changes: unknown[] = []) => ({
  ok: true,
  content: { reply: 'Okay.', changes, next }
})
const picture = { position: 0, to: 'https://shop.example/new.jpg', alt: 'New' }
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  m.own.mockResolvedValue({
    revision: 1,
    state: 'ready',
    reference_id: id,
    draft: {
      subject: 'S',
      preview: 'P',
      html: '<p data-gros-copy="a">Hello</p><img src="https://shop.example/a.jpg" alt="Jar">',
      links: []
    },
    edits: { images: [{ ...picture, to: 'https://shop.example/now.jpg' }] }
  })
})

describe('the chat in the Approve step', () => {
  it('passes a picture request on with the pictures he sees now', async () => {
    m.ai.mockResolvedValue(answer('picture'))
    m.swap.mockResolvedValue({ reply: 'New photo.', pictures: [picture] })
    expect(await ask()).toEqual({
      draftRevision: {
        reply: 'New photo.',
        changes: [],
        pictures: [picture],
        next: null
      }
    })
    expect(m.swap.mock.calls[0]![2].inEmail).toMatchObject([
      { src: 'https://shop.example/now.jpg' }
    ])
  })
  it('tries once more by itself before it reports a problem', async () => {
    m.ai
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce(answer(null))
    expect(await ask()).toMatchObject({ draftRevision: { reply: 'Okay.' } })
    m.ai.mockReset().mockResolvedValue({ ok: false, code: 'unavailable' })
    const failed = await ask()
    expect(m.ai).toHaveBeenCalledTimes(2)
    expect(failed).toHaveProperty(
      'error',
      expect.stringContaining('Your email is unchanged')
    )
    expect(JSON.stringify(failed)).not.toContain('specific')
  })
  it('does not try again without credits', async () => {
    m.ai.mockResolvedValue({ ok: false, code: 'cap_reached' })
    expect(await ask()).toHaveProperty(
      'error',
      expect.stringContaining('credits')
    )
    expect(m.ai).toHaveBeenCalledOnce()
  })
  it('keeps the words he asked for when the photos cannot be read', async () => {
    const change = { target: 'line', position: 0, text: 'Hi' }
    m.ai.mockResolvedValue(answer('picture', [change]))
    m.swap.mockRejectedValue(new Error('internal detail'))
    const reply = await ask()
    expect(reply).toMatchObject({ draftRevision: { changes: [change] } })
    expect(JSON.stringify(reply)).not.toContain('internal detail')
  })
})
