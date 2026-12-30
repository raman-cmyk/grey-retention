// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ download: vi.fn() }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ download: m.download }) }
  })
}))
import { GET } from './route'

const get = (id: string) =>
  GET(new Request('https://gros.example'), { params: Promise.resolve({ id }) })
const id = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
afterEach(() => vi.resetAllMocks())

describe('a flow template’s design', () => {
  it('is served as a picture', async () => {
    m.download.mockResolvedValue({ data: new Blob(['webp']), error: null })
    const response = await get(id)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/webp')
    expect(m.download).toHaveBeenCalledWith(`${id}.webp`)
  })

  it('is not found for a wrong address or a missing file', async () => {
    expect((await get('../secret')).status).toBe(404)
    expect(m.download).not.toHaveBeenCalled()
    m.download.mockResolvedValue({ data: null, error: new Error('none') })
    expect((await get(id)).status).toBe(404)
  })
})
