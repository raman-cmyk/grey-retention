// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  gallery: vi.fn(),
  popups: vi.fn(),
  inputs: vi.fn(),
  version: vi.fn(),
  client: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('./data', () => ({
  readGallery: mocks.gallery,
  listBrandPopups: mocks.popups,
  readBrandInputs: mocks.inputs,
  readVersion: mocks.version,
  readPopupTests: async () => new Map(),
  readPopupAlerts: async () => [],
  approvedCodes: vi.fn(),
  readBrandPopup: vi.fn(),
  readPopupAnswers: vi.fn()
}))
import { compileTemplate } from './compile'
import { parseContent } from './content'
import { popupsPage } from './page-model'

const version = (number: number, heading: string) => ({
  version: number,
  sourceHtml: `<h2>${heading}</h2>`,
  sourceCss: '',
  compiled: compileTemplate({ html: `<h2>${heading}</h2>`, css: '' }).compiled
})
const context = {
  tenantId: 'tenant-1',
  tenantRole: 'owner',
  tenantName: 'Meadow',
  timezone: 'UTC'
} as Parameters<typeof popupsPage>[0]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.client.mockResolvedValue({})
  mocks.inputs.mockResolvedValue({
    brandName: 'Meadow',
    domain: null,
    logo: null,
    colors: [],
    fonts: [],
    photos: [],
    codes: [],
    maxDiscountPercent: null,
    lists: []
  })
  mocks.popups.mockResolvedValue([
    {
      popup: {
        id: 'popup-1',
        name: 'Welcome popup',
        templateId: 'style-1',
        templateVersion: 1,
        status: 'draft',
        revision: 1,
        publishedRevision: null,
        klaviyo: { formId: null },
        content: parseContent({}).content
      },
      stats: null
    }
  ])
})

describe('saved popup gallery preview fidelity', () => {
  it.each([true, false])(
    'retains a pinned preview when its template has a newer release=%s',
    async (inGallery) => {
      mocks.gallery.mockResolvedValue(
        inGallery
          ? [
              {
                template: {
                  id: 'style-1',
                  title: 'Welcome',
                  category: 'newsletter',
                  tags: [],
                  description: '',
                  coverUrl: null
                },
                version: version(2, 'Current template edition')
              }
            ]
          : []
      )
      mocks.version.mockResolvedValue(version(1, 'Pinned original edition'))

      const page = await popupsPage(context)
      expect(mocks.version).toHaveBeenCalledWith({}, 'style-1', 1)
      expect(page.rows[0]!.preview).toContain('Pinned original edition')
      expect(page.rows[0]!.preview).not.toContain('Current template edition')
    }
  )

  it('reuses the current version when it is the draft’s pinned version', async () => {
    mocks.gallery.mockResolvedValue([
      {
        template: {
          id: 'style-1',
          title: 'Welcome',
          category: 'newsletter',
          tags: [],
          description: '',
          coverUrl: null
        },
        version: version(1, 'Current pinned edition')
      }
    ])
    const page = await popupsPage(context)
    expect(mocks.version).not.toHaveBeenCalled()
    expect(page.rows[0]!.preview).toContain('Current pinned edition')
  })
})
