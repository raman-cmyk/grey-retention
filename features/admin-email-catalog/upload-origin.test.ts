// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), upload: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: f.auth
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    rpc: f.rpc,
    storage: { from: () => ({ upload: f.upload }) }
  })
}))
vi.mock('./worker', () => ({ runCatalogQueue: vi.fn() }))
import { submitCatalog } from './http'

const send = (origin?: string) => {
  const body = new FormData()
  body.set('file', new File(['x'], 'my-file.jpg'))
  if (origin !== undefined) body.set('origin', origin)
  return submitCatalog(
    new Request('https://gros.example/api', {
      method: 'POST',
      headers: { origin: 'https://gros.example' },
      body
    })
  )
}
const saved = () => f.rpc.mock.calls[0][1].entries[0].source_data

beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin',
    userId: '00000000-0000-4000-8000-000000000002'
  })
  f.upload.mockResolvedValue({ error: null })
  f.rpc.mockResolvedValue({ data: 1, error: null })
})

describe('the source picked at upload', () => {
  it('is stored with the email', async () => {
    expect((await send('milled')).status).toBe(200)
    expect(saved()).toEqual({ name: 'my-file.jpg', origin: 'milled' })
  })
  it('is left out when not picked, so the file name decides', async () => {
    expect((await send('')).status).toBe(200)
    expect(saved()).toEqual({ name: 'my-file.jpg' })
  })
  it('is refused when it is not on the list', async () => {
    expect((await send('pinterest')).status).toBe(400)
    expect(f.upload).not.toHaveBeenCalled()
  })
})
