// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  context: vi.fn(),
  row: vi.fn(),
  download: vi.fn(),
  workspace: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('@/features/auth/application/request-context', () => ({
  resolveRequestContext: mock.context
}))
vi.mock('./data', () => ({ readCatalogItem: mock.row }))
vi.mock('@/features/onboarding/suggested-competitors', () => ({
  readWorkspaceNiche: mock.workspace
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ download: mock.download }) }
  })
}))

import { readCatalogSource } from './source'
import { originalPreviewPolicy } from '@/features/inbox/original-preview-html'

const id = '00000000-0000-4000-8000-000000000001'
const request = (extra = '&view=html') =>
  new Request(
    `https://gros.example/api/v1/admin/library-crawl?feature=email-library&id=${id}${extra}`
  )

beforeEach(() => {
  vi.resetAllMocks()
  mock.context.mockResolvedValue({ kind: 'admin' })
  mock.row.mockResolvedValue({
    id,
    title: 'Example.html',
    kind: 'upload',
    source_path: 'originals/example',
    source_data: { name: 'Example.html' }
  })
  mock.download.mockResolvedValue({
    data: new Blob([
      '<h1>Complete email</h1><img src="https://images.example/art.jpg"><script>alert(1)</script><a href="https://example.com/unsubscribe">Unsubscribe</a>'
    ]),
    error: null
  })
})

describe('catalog source previews', () => {
  it('does not serve archived source files or previews', async () => {
    mock.row.mockResolvedValue({
      deleted_at: '2026-12-26T05:00:00Z',
      source_path: 'originals/example'
    })
    expect((await readCatalogSource(request())).status).toBe(404)
    expect((await readCatalogSource(request(''))).status).toBe(404)
    expect(mock.download).not.toHaveBeenCalled()
  })
  it('renders an existing HTML source without a thumbnail, stripping active content', async () => {
    const response = await readCatalogSource(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('content-type')).toContain('application/json')
    const { html } = await response.json()
    expect(html).toContain('<h1>Complete email</h1>')
    expect(html).toContain('https://images.example/art.jpg')
    expect(html).toContain(originalPreviewPolicy)
    expect(html).not.toContain('<script')
    expect(html).not.toContain('href=')
  })

  it.each([null, { kind: 'client' }, { kind: 'designer' }])(
    'denies non-admin preview access (%j) before reading storage',
    async (context) => {
      mock.context.mockResolvedValue(context)
      expect((await readCatalogSource(request())).status).toBe(403)
      expect(mock.row).not.toHaveBeenCalled()
      expect(mock.download).not.toHaveBeenCalled()
    }
  )

  it('returns 404 when the source is missing', async () => {
    mock.download.mockResolvedValue({ error: new Error('missing'), data: null })
    expect((await readCatalogSource(request())).status).toBe(404)
  })

  it('decodes an EML upload into the same full-email preview', async () => {
    mock.row.mockResolvedValue({
      id,
      title: 'Example.eml',
      kind: 'upload',
      source_path: 'originals/example',
      source_data: { name: 'Example.eml' }
    })
    mock.download.mockResolvedValue({
      data: new Blob([
        'From: Example <hello@example.test>\r\nSubject: Example\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<h1>Full MIME email</h1>'
      ]),
      error: null
    })
    const response = await readCatalogSource(request())
    expect(response.status).toBe(200)
    expect((await response.json()).html).toContain('<h1>Full MIME email</h1>')
  })

  it('escapes text-only sources for the isolated preview', async () => {
    mock.row.mockResolvedValue({
      id,
      title: 'Example.txt',
      kind: 'upload',
      source_path: 'originals/example',
      source_data: { name: 'Example.txt' }
    })
    mock.download.mockResolvedValue({
      data: new Blob(['Hello <script>alert(1)</script>']),
      error: null
    })
    const { html } = await (await readCatalogSource(request())).json()
    expect(html).toContain('<pre')
    expect(html).not.toContain('<script')
  })

  it('keeps the original download unchanged', async () => {
    const response = await readCatalogSource(request(''))
    expect(response.headers.get('content-type')).toBe(
      'application/octet-stream'
    )
    expect(response.headers.get('content-disposition')).toContain('attachment;')
    expect(await response.text()).toContain('<script>alert(1)</script>')
  })
})
