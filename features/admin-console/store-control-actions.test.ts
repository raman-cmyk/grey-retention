import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  client: vi.fn(),
  rpc: vi.fn(),
  set: vi.fn(),
  redirect: vi.fn(),
  refresh: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context,
  activeTenantCookieName: 'active-tenant'
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.client }))
vi.mock('next/cache', () => ({ revalidatePath: m.refresh }))
vi.mock('next/headers', () => ({ cookies: async () => ({ set: m.set }) }))
vi.mock('next/navigation', () => ({ redirect: m.redirect }))
import {
  addStoreNote,
  openStoreTool,
  saveStoreLimits
} from './store-control-actions'

const store = '00000000-0000-4000-8000-000000000101'
const cycle = '00000000-0000-4000-8000-0000000000c1'
const form = (values: Record<string, string>) => {
  const f = new FormData()
  Object.entries(values).forEach(([k, v]) => f.set(k, v))
  return f
}
const limits = () =>
  form({
    store,
    cycle,
    allocation: '25.50',
    daily: '2.00',
    emails: '',
    shownAllocation: '20000000',
    shownDaily: '2000000',
    shownEmails: '',
    reason: 'Customer support adjustment'
  })
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ kind: 'admin', adminRole: 'super_admin' })
  m.client.mockResolvedValue({ rpc: m.rpc })
  m.rpc.mockResolvedValue({ data: null, error: null })
})

describe('store control authorization and actions', () => {
  it('requires an admin before database access and refuses ordinary admins changing limits', async () => {
    m.context.mockRejectedValueOnce(new Error('Sign in'))
    await expect(
      addStoreNote({}, form({ store, note: 'Follow up' }))
    ).rejects.toThrow('Sign in')
    expect(m.client).not.toHaveBeenCalled()
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    expect(await saveStoreLimits({}, limits())).toHaveProperty('error')
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('converts dollars exactly and carries the shown cycle values to the database', async () => {
    expect(await saveStoreLimits({}, limits())).toHaveProperty('message')
    expect(m.rpc).toHaveBeenCalledWith('admin_set_store_limits', {
      store,
      cycle,
      allocation: 25500000,
      daily: 2000000,
      email_limit: null,
      shown_allocation: 20000000,
      shown_daily: 2000000,
      shown_email_limit: null,
      reason: 'Customer support adjustment'
    })
    expect(m.refresh).toHaveBeenCalledWith(`/admin/clients/${store}`)
  })
  it('rejects invalid money, out-of-range caps and missing reasons without making a write', async () => {
    for (const [key, value] of [
      ['allocation', '1.001'],
      ['allocation', 'NaN'],
      ['daily', '1001'],
      ['daily', '30'],
      ['emails', '0'],
      ['reason', '']
    ]) {
      const f = limits()
      f.set(key!, value!)
      expect(await saveStoreLimits({}, f)).toHaveProperty('error')
    }
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('preserves database conflict and spent-usage errors without claiming saved', async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PT409',
        message: 'The limits changed elsewhere. Reload before saving.'
      }
    })
    expect(await saveStoreLimits({}, limits())).toEqual({
      error: 'The limits changed elsewhere. Reload before saving.'
    })
    expect(m.refresh).not.toHaveBeenCalled()
  })
  it('saves a trimmed internal note to the requested store only', async () => {
    m.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    expect(
      await addStoreNote({}, form({ store, note: '  Follow up tomorrow  ' }))
    ).toHaveProperty('message')
    expect(m.rpc).toHaveBeenCalledWith('admin_add_store_note', {
      store,
      note: 'Follow up tomorrow'
    })
  })
  it('never switches to a different store returned by a fallback context', async () => {
    m.rpc.mockResolvedValue({
      data: [{ tenant_id: '00000000-0000-4000-8000-000000000102' }],
      error: null
    })
    expect(
      await openStoreTool({}, form({ store, tool: 'brand' }))
    ).toHaveProperty('error')
    expect(m.set).not.toHaveBeenCalled()
    expect(m.redirect).not.toHaveBeenCalled()
  })
  it('opens only an allowlisted tool through an existing store context', async () => {
    m.rpc.mockResolvedValue({ data: [{ tenant_id: store }], error: null })
    await openStoreTool({}, form({ store, tool: 'offers' }))
    expect(m.set).toHaveBeenCalledWith(
      'active-tenant',
      store,
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' })
    )
    expect(m.redirect).toHaveBeenCalledWith('/settings?section=campaigns')
    vi.clearAllMocks()
    expect(
      await openStoreTool(
        {},
        form({ store, tool: 'https://untrusted.example' })
      )
    ).toHaveProperty('error')
    expect(m.rpc).not.toHaveBeenCalled()
  })
})
