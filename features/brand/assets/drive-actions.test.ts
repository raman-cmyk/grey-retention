// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const f = vi.hoisted(() => ({
  context: vi.fn(),
  client: vi.fn(),
  list: vi.fn(),
  download: vi.fn(),
  persist: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: f.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: f.client }))
vi.mock('next/cache', () => ({ revalidatePath: f.revalidate }))
vi.mock('./drive-live', () => ({
  livePublicDrive: { list: f.list, download: f.download }
}))
vi.mock('./intake', () => ({ persistPrivateAsset: f.persist }))
import { importDriveImages, previewDriveImages } from './drive-actions'
const link = 'https://drive.google.com/drive/folders/folder123456789'
const files = [
  { id: 'image123456789', name: 'one.png' },
  { id: 'image987654321', name: 'two.png' }
]
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AUTH_MODE', 'supabase')
  f.context.mockResolvedValue({
    userId: 'actor',
    tenantId: 'tenant-a',
    tenantRole: 'owner'
  })
  f.client.mockResolvedValue({ rpc: f.rpc })
  f.list.mockResolvedValue({ files, limited: false })
  f.download.mockImplementation(async (file) => ({
    ...file,
    bytes: new Uint8Array([1])
  }))
  f.persist.mockResolvedValue({ id: 'asset-a', duplicate: false })
  f.rpc.mockResolvedValue({ data: 'import-a', error: null })
})
afterEach(() => vi.unstubAllEnvs())
describe('Drive import actions', () => {
  it('authenticates before reading any Drive content', async () => {
    f.context.mockRejectedValue(new Error('sign in'))
    await expect(previewDriveImages(link)).rejects.toThrow('sign in')
    await expect(
      importDriveImages({ link, ids: [files[0]!.id] })
    ).rejects.toThrow('sign in')
    expect(f.list).not.toHaveBeenCalled()
    expect(f.persist).not.toHaveBeenCalled()
  })
  it('requires a real member session and refuses demo imports', async () => {
    vi.stubEnv('AUTH_MODE', 'demo')
    expect(await previewDriveImages(link)).toHaveProperty('error')
    expect(
      await importDriveImages({ link, ids: [files[0]!.id] })
    ).toHaveProperty('error')
    expect(f.list).not.toHaveBeenCalled()
  })
  it('validates batch size and folder URLs before fetching', async () => {
    expect(
      await importDriveImages({
        link,
        ids: ['image111111111', 'image222222222', 'image333333333']
      })
    ).toHaveProperty('error')
    expect(
      await importDriveImages({
        link: 'https://evil.test',
        ids: [files[0]!.id]
      })
    ).toHaveProperty('error')
    expect(f.list).not.toHaveBeenCalled()
  })
  it('rechecks folder membership and refuses a substituted public file', async () => {
    expect(
      await importDriveImages({ link, ids: ['unlisted123456'] })
    ).toHaveProperty('error')
    expect(f.download).not.toHaveBeenCalled()
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it('does not download when the tenant import is refused', async () => {
    f.rpc.mockResolvedValue({ error: { code: '42501' }, data: null })
    expect(
      await importDriveImages({ link, ids: [files[0]!.id] })
    ).toHaveProperty('error')
    expect(f.download).not.toHaveBeenCalled()
  })
  it('stores originals using the trusted tenant and actor, records duplicates and refreshes the gallery', async () => {
    f.persist
      .mockResolvedValueOnce({ id: 'asset-a', duplicate: false })
      .mockResolvedValueOnce({ id: 'asset-b', duplicate: true })
    const result = await importDriveImages({
      link,
      ids: files.map((f) => f.id),
      tenantId: 'tenant-b'
    })
    expect(result).toEqual({
      outcomes: [
        { ...files[0], status: 'stored' },
        { ...files[1], status: 'duplicate' }
      ]
    })
    expect(f.persist).toHaveBeenCalledWith(
      { rpc: f.rpc },
      'tenant-a',
      'actor',
      expect.objectContaining({ name: 'one.png' }),
      'upload'
    )
    expect(f.rpc).toHaveBeenCalledWith(
      'begin_asset_import',
      expect.objectContaining({ t: 'tenant-a', source: 'upload' })
    )
    expect(f.revalidate).toHaveBeenCalledWith('/brand')
  })
  it('keeps successful files when another download fails and records the failure', async () => {
    f.download.mockRejectedValueOnce(new Error('private file'))
    const result = await importDriveImages({
      link,
      ids: files.map((f) => f.id)
    })
    expect(result).toMatchObject({
      outcomes: [{ status: 'failed' }, { status: 'stored' }]
    })
    expect(f.rpc).toHaveBeenCalledWith(
      'record_import_item',
      expect.objectContaining({ status: 'failed', t: 'tenant-a' })
    )
  })
  it('uses the same idempotency key when selections are replayed in a different order', async () => {
    await importDriveImages({ link, ids: files.map((f) => f.id) })
    await importDriveImages({ link, ids: files.map((f) => f.id).reverse() })
    const starts = f.rpc.mock.calls.filter((c) => c[0] === 'begin_asset_import')
    expect(starts[0]![1].key).toBe(starts[1]![1].key)
  })
  it('does not claim completion when the import record cannot finish', async () => {
    f.rpc.mockImplementation(async (name) =>
      name === 'complete_asset_import'
        ? { error: { code: 'failed' } }
        : { data: 'import-a', error: null }
    )
    expect(
      await importDriveImages({ link, ids: [files[0]!.id] })
    ).toMatchObject({ error: expect.stringContaining('Saved images are kept') })
  })
})
