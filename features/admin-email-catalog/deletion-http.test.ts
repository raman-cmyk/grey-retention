// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), after: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: f.auth
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({ rpc: f.rpc })
}))
vi.mock('./worker', () => ({ runCatalogQueue: vi.fn() }))
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: f.after
}))
import { submitCatalog } from './http'

const id = '00000000-0000-4000-8000-000000000001'
const actor = '00000000-0000-4000-8000-000000000002'
const deletedAt = '2026-12-26T05:00:00.000Z'
const request = (body: object, origin = 'https://gros.example') =>
  new Request(
    'https://gros.example/api/v1/admin/library-crawl?feature=email-library',
    {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }
  )
beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin',
    userId: actor
  })
  f.rpc.mockResolvedValue({ data: { id, deletedAt }, error: null })
})

describe('catalog deletion authorization and input', () => {
  it.each([
    null,
    { kind: 'client' },
    { kind: 'designer' },
    { kind: 'admin', adminRole: 'admin' }
  ])('denies unauthorized actors (%j)', async (auth) => {
    f.auth.mockResolvedValue(auth)
    expect(
      (await submitCatalog(request({ action: 'delete', id }))).status
    ).toBe(403)
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it('rejects cross-origin deletion before calling the service', async () => {
    expect(
      (
        await submitCatalog(
          request({ action: 'delete', id }, 'https://other.example')
        )
      ).status
    ).toBe(403)
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it.each([
    { action: 'delete', id: 'bad' },
    { action: 'restore', id },
    { action: 'restore', id, deletedAt: 'bad' }
  ])('validates the target and Undo version (%j)', async (body) => {
    expect((await submitCatalog(request(body))).status).toBe(400)
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it('binds deletion to the authenticated actor and ignores an actor supplied by the browser', async () => {
    const response = await submitCatalog(
      request({ action: 'delete', id, actor: id })
    )
    expect(response.status).toBe(200)
    expect(f.rpc).toHaveBeenCalledWith('trash_admin_email_catalog', {
      entry: id,
      actor,
      restore_at: null
    })
    expect(await response.json()).toEqual({ id, deletedAt })
    expect(f.after).not.toHaveBeenCalled()
  })
  it('restores only the exact deletion version', async () => {
    f.rpc.mockResolvedValue({ data: { id, deletedAt: null }, error: null })
    expect(
      (await submitCatalog(request({ action: 'restore', id, deletedAt })))
        .status
    ).toBe(200)
    expect(f.rpc).toHaveBeenCalledWith('trash_admin_email_catalog', {
      entry: id,
      actor,
      restore_at: deletedAt
    })
  })
  it('reports a stale Undo without pretending to restore it', async () => {
    f.rpc.mockResolvedValue({ data: null, error: null })
    expect(
      (await submitCatalog(request({ action: 'restore', id, deletedAt })))
        .status
    ).toBe(409)
  })
  it('reports storage failure without claiming success', async () => {
    f.rpc.mockResolvedValue({ data: null, error: new Error('unavailable') })
    expect(
      (await submitCatalog(request({ action: 'delete', id }))).status
    ).toBe(503)
  })
})
