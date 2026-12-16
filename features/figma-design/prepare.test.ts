// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
import { workerBrandContext } from './prepare'
const tenant = '11111111-1111-4111-8111-111111111111',
  actor = '22222222-2222-4222-8222-222222222222'
function client(profileStatus = 'active', role = 'owner') {
  const filters: unknown[][] = []
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: (...args: unknown[]) => {
        filters.push([table, ...args])
        return q
      },
      maybeSingle: async () => ({
        error: null,
        data:
          table === 'profiles'
            ? { status: profileStatus }
            : table === 'tenants'
              ? {
                  name: 'Fixture',
                  slug: 'fixture',
                  timezone: 'UTC',
                  status: 'active'
                }
              : { status: 'active', role }
      })
    }
    return q
  }
  return { db: { from } as unknown as SupabaseClient<Database>, filters }
}
describe('headless worker brand authorization', () => {
  it('binds both the active member and actor profile to the requested brand', async () => {
    const c = client()
    expect(await workerBrandContext(c.db, tenant, actor)).toMatchObject({
      tenantId: tenant,
      userId: actor,
      tenantRole: 'owner'
    })
    expect(c.filters).toContainEqual([
      'tenant_memberships',
      'tenant_id',
      tenant
    ])
    expect(c.filters).toContainEqual(['profiles', 'id', actor])
  })
  it('rejects disabled actors and staff even with an active tenant', async () => {
    await expect(
      workerBrandContext(client('disabled').db, tenant, actor)
    ).rejects.toThrow('Brand design access changed')
    await expect(
      workerBrandContext(client('active', 'staff').db, tenant, actor)
    ).rejects.toThrow('Brand design access changed')
  })
})
