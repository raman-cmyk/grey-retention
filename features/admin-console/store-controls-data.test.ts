import { beforeEach, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  context: vi.fn(),
  client: vi.fn(),
  rpc: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: m.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: m.client }))
import { readStoreControls } from './store-controls-data'
const store = '00000000-0000-4000-8000-000000000101'
const snapshot = {
  storeId: store,
  brand: null,
  cycle: null,
  notes: [],
  jobs: []
}
beforeEach(() => {
  vi.clearAllMocks()
  m.context.mockResolvedValue({ kind: 'admin' })
  m.client.mockResolvedValue({ rpc: m.rpc })
  m.rpc.mockResolvedValue({ data: snapshot, error: null })
})
it('requires admin authorization before any database access', async () => {
  m.context.mockRejectedValueOnce(new Error('Sign in'))
  await expect(readStoreControls(store)).rejects.toThrow('Sign in')
  expect(m.client).not.toHaveBeenCalled()
})
it('requests only the selected store and validates its diagnostics', async () => {
  expect(await readStoreControls(store)).toEqual(snapshot)
  expect(m.rpc).toHaveBeenCalledWith('admin_store_controls', { store })
  expect(await readStoreControls('invalid')).toBeNull()
  expect(m.rpc).toHaveBeenCalledTimes(1)
})
it('never displays a snapshot from another store or a malformed response', async () => {
  for (const data of [
    null,
    {},
    { ...snapshot, storeId: '00000000-0000-4000-8000-000000000102' },
    { ...snapshot, cycle: { usedMicro: -1 } }
  ]) {
    m.rpc.mockResolvedValueOnce({ data, error: null })
    expect(await readStoreControls(store)).toBeNull()
  }
})
it('returns unavailable for database failures, preserving honest empty states', async () => {
  m.rpc.mockResolvedValueOnce({
    data: snapshot,
    error: { message: 'Unavailable' }
  })
  expect(await readStoreControls(store)).toBeNull()
  m.client.mockResolvedValueOnce(null)
  expect(await readStoreControls(store)).toBeNull()
})
