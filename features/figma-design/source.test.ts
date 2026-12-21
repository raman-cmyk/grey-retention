// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ references: vi.fn(), visible: vi.fn() }))
vi.mock('@/features/email/build/reference-source', () => ({
  readReferenceRows: mocks.references,
  toReferences: mocks.visible
}))
import { readBrandReference, readBrandWorkspace } from './source'
const context: ClientRequestContext = {
  kind: 'client',
  userId: '11111111-1111-4111-8111-111111111111',
  tenantId: '22222222-2222-4222-8222-222222222222',
  tenantRole: 'owner',
  tenantName: 'Fixture',
  tenantSlug: 'fixture',
  timezone: 'UTC'
}
const db = {} as SupabaseClient<Database>
describe('Figma job source authorization', () => {
  it('refuses staff before any brand or reference data is read', async () => {
    const staff = { ...context, tenantRole: 'staff' as const }
    await expect(readBrandWorkspace(db, staff)).rejects.toThrow(
      'brand_editor_required'
    )
    await expect(
      readBrandReference(db, staff, '33333333-3333-4333-8333-333333333333')
    ).rejects.toThrow('brand_editor_required')
  })
  it('refuses hidden or unfollowed references before reading a private blueprint', async () => {
    mocks.references.mockResolvedValue({})
    mocks.visible.mockReturnValue({ emails: [] })
    const id = '33333333-3333-4333-8333-333333333333'
    await expect(readBrandReference(db, context, id, 0)).rejects.toThrow(
      'reference_not_available'
    )
    expect(mocks.references).toHaveBeenCalledWith(db, context.tenantId, 0, id)
  })
})
