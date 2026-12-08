// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ source: vi.fn(), service: vi.fn() }))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: m.source
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: m.service }))
import { replicaReview } from './review'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
const id = '00000000-0000-4000-8000-000000000001'
const db = {} as SupabaseClient<Database>
const service = { role: 'server' }
beforeEach(() => {
  vi.clearAllMocks()
  m.service.mockReturnValue(service)
})
describe('saved replica reference comparison', () => {
  it('uses the privileged reader after the saved-work privacy gate, including niche eligibility', async () => {
    m.source.mockResolvedValue({
      html: '<p>Authorized reference</p><script>unsafe()</script>'
    })
    const result = await replicaReview(db, 'session-tenant', {
      chat: id,
      proposal: { content: `Reference: library ${id}` }
    })
    expect(m.source).toHaveBeenCalledWith(
      service,
      'session-tenant',
      id,
      expect.any(Number)
    )
    expect(result?.html).toContain('Authorized reference')
    expect(result?.html).not.toContain('<script')
  })
  it('does not expose a reference that is no longer eligible', async () => {
    m.source.mockResolvedValue(null)
    expect(
      await replicaReview(db, 'session-tenant', {
        chat: id,
        proposal: { content: `Reference: library ${id}` }
      })
    ).toBeNull()
  })
  it('does not perform a privileged read for ordinary saved work', async () => {
    expect(
      await replicaReview(db, 'session-tenant', {
        chat: id,
        proposal: { content: 'A saved email without a reference' }
      })
    ).toBeNull()
    expect(m.service).not.toHaveBeenCalled()
  })
})
