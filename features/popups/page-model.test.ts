// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const reads = vi.hoisted(() => ({
  client: vi.fn(),
  gallery: vi.fn(),
  popups: vi.fn(),
  inputs: vi.fn(),
  photos: vi.fn(),
  fonts: vi.fn(),
  codes: vi.fn(),
  live: vi.fn(),
  stats: vi.fn(),
  build: vi.fn(),
  reference: vi.fn(),
  version: vi.fn(),
  popup: vi.fn(),
  answers: vi.fn(),
  prefill: vi.fn(),
  blockers: vi.fn()
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: reads.client }))
vi.mock('./data', () => ({
  readGallery: reads.gallery,
  listBrandPopups: reads.popups,
  readBrandInputs: reads.inputs,
  approvedCodes: reads.codes,
  readBrandPopup: reads.popup,
  readPopupAnswers: reads.answers,
  readVersion: reads.version
}))
vi.mock('@/features/brand/onboarding/photo-library', () => ({
  readPhotoLibrary: reads.photos
}))
vi.mock('@/features/brand/onboarding/brand-fonts', () => ({
  brandFonts: reads.fonts
}))
vi.mock('./lists', () => ({ liveKlaviyoClient: reads.live }))
vi.mock('./form-stats', () => ({ readFormStats: reads.stats }))
vi.mock('./build', () => ({
  buildPopup: reads.build,
  publishBlockers: reads.blockers
}))
vi.mock('./reference', () => ({ templateReference: reads.reference }))
vi.mock('./brand-values', () => ({
  asksFirst: () => false,
  prefillPrivacy: reads.prefill
}))

import { popupsPage, popupEditorPage } from './page-model'

const context = {
  kind: 'client' as const,
  userId: 'user-1',
  tenantId: 'tenant-1',
  tenantRole: 'owner' as const,
  tenantName: 'Meadow Store',
  tenantSlug: 'meadow-store',
  timezone: 'America/New_York'
}
const gallery = [
  {
    template: {
      id: 'template-1',
      title: 'Split welcome',
      description: 'An original template',
      category: 'welcome',
      tags: [],
      coverUrl: null
    },
    version: {
      version: 1,
      compiled: { html: '<h1>Welcome</h1>' },
      sourceHtml: '<h1>Original brand</h1>',
      sourceCss: ''
    }
  }
]
const popup = (formId: string | null = null) => ({
  popup: {
    id: 'popup-1',
    templateId: 'template-1',
    templateVersion: 1,
    revision: 1,
    publishedRevision: null,
    name: 'Welcome',
    status: 'draft',
    content: { values: {} },
    klaviyo: { formId, state: 'held', note: null, syncedAt: null }
  },
  stats: { views: 10, submissions: 2, held: 1, requested: 0, failed: 0 }
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

function profileDb(
  answer: Promise<{ data: { brand_name: string } | null; error: unknown }>
) {
  const maybeSingle = vi.fn(() => answer)
  const eq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ select }))
  const db = { from }
  reads.client.mockResolvedValue(db)
  return { db, from, select, eq }
}

beforeEach(() => {
  vi.resetAllMocks()
  reads.gallery.mockResolvedValue(gallery)
  reads.popups.mockResolvedValue([popup()])
  reads.build.mockReturnValue({
    document: '<section>Saved brand popup</section>'
  })
  reads.reference.mockReturnValue('<section>Original template</section>')
  reads.live.mockResolvedValue({ client: { id: 'live-client' } })
  reads.stats.mockResolvedValue(new Map())
  reads.prefill.mockImplementation((content) => content)
  reads.blockers.mockReturnValue([])
})

describe('popup gallery read performance', () => {
  it('reads only the scoped saved brand name instead of loading generation inputs', async () => {
    const { db, from, select, eq } = profileDb(
      Promise.resolve({ data: { brand_name: '  Meadow  ' }, error: null })
    )
    const view = await popupsPage(context)

    expect(from).toHaveBeenCalledExactlyOnceWith('brand_profiles')
    expect(select).toHaveBeenCalledExactlyOnceWith('brand_name')
    expect(eq).toHaveBeenCalledExactlyOnceWith('tenant_id', context.tenantId)
    expect(reads.popups).toHaveBeenCalledExactlyOnceWith(db, context.tenantId)
    expect(reads.gallery).toHaveBeenCalledExactlyOnceWith(db)
    for (const unnecessary of [
      reads.inputs,
      reads.photos,
      reads.fonts,
      reads.codes
    ])
      expect(unnecessary).not.toHaveBeenCalled()
    expect(reads.live).not.toHaveBeenCalled()
    expect(reads.stats).not.toHaveBeenCalled()
    expect(reads.build).toHaveBeenCalledWith(
      gallery[0]!.version.compiled,
      popup().popup.content,
      { brandName: 'Meadow', mode: 'preview' }
    )
    expect(view.rows[0]).toMatchObject({
      counts: '10 views · 2 sign-ups · 20% converted',
      preview: '<section>Saved brand popup</section>'
    })
    expect(view.gallery[0]!.preview).toBe(
      '<section>Original template</section>'
    )
    expect(view.canEdit).toBe(true)
  })

  it.each([
    { data: null, error: null },
    { data: { brand_name: '   ' }, error: null },
    { data: { brand_name: 'Unread' }, error: { message: 'Unavailable' } }
  ])(
    'uses the workspace name when the profile is missing or unreadable',
    async (answer) => {
      profileDb(Promise.resolve(answer))
      await popupsPage(context)
      expect(reads.build).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { brandName: context.tenantName, mode: 'preview' }
      )
    }
  )

  it('keeps the gallery available when the brand name read throws', async () => {
    const rejected = deferred<{ data: { brand_name: string }; error: null }>()
    profileDb(
      rejected.promise.then(() => {
        throw new Error('Unavailable')
      })
    )
    const reading = popupsPage({ ...context, tenantRole: 'staff' })
    rejected.resolve({ data: { brand_name: 'Unused' }, error: null })
    const view = await reading
    expect(reads.build).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { brandName: context.tenantName, mode: 'preview' }
    )
    expect(view.canEdit).toBe(false)
  })

  it('starts form reports before the gallery and brand profile finish', async () => {
    const profile = deferred<{ data: { brand_name: string }; error: null }>()
    const templates = deferred<typeof gallery>()
    const { db } = profileDb(profile.promise)
    reads.gallery.mockReturnValue(templates.promise)
    reads.popups.mockResolvedValue([popup('Form1')])
    reads.stats.mockResolvedValue(
      new Map([['Form1', { views: 200, submissions: 10 }]])
    )

    const reading = popupsPage(context)
    await vi.waitFor(() => expect(reads.stats).toHaveBeenCalledTimes(1))
    expect(reads.live).toHaveBeenCalledWith(db, context.tenantId)
    expect(reads.stats).toHaveBeenCalledWith({ id: 'live-client' }, ['Form1'])
    expect(reads.build).not.toHaveBeenCalled()

    profile.resolve({ data: { brand_name: 'Meadow' }, error: null })
    templates.resolve(gallery)
    const view = await reading
    expect(view.rows[0]!.counts).toBe('200 views · 10 sign-ups · 5% converted')
  })

  it('preserves saved counts when live reporting is unavailable', async () => {
    profileDb(Promise.resolve({ data: null, error: null }))
    reads.popups.mockResolvedValue([popup('Form1')])
    reads.live.mockResolvedValue({ error: 'Not connected' })
    const view = await popupsPage(context)
    expect(view.rows[0]!.counts).toBe('10 views · 2 sign-ups · 20% converted')
    expect(reads.stats).not.toHaveBeenCalled()
  })

  it('keeps the pinned template preview when a newer template is published', async () => {
    profileDb(Promise.resolve({ data: null, error: null }))
    const latest = { ...gallery[0]!.version, version: 2 }
    reads.gallery.mockResolvedValue([{ ...gallery[0], version: latest }])
    reads.version.mockResolvedValue(gallery[0]!.version)
    await popupsPage(context)
    expect(reads.version).toHaveBeenCalledWith(
      expect.anything(),
      'template-1',
      1
    )
    expect(reads.build).toHaveBeenCalledWith(
      gallery[0]!.version.compiled,
      popup().popup.content,
      { brandName: context.tenantName, mode: 'preview' }
    )
  })

  it('does not request hidden editor counters while preserving privacy prefill', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example')
    const db = {}
    reads.client.mockResolvedValue(db)
    const saved = popup('Form1').popup
    reads.popup.mockResolvedValue({
      popup: saved,
      template: gallery[0]!.template,
      version: gallery[0]!.version
    })
    reads.inputs.mockResolvedValue({
      brandName: 'Meadow',
      logo: null,
      lists: [],
      listsAreSample: false,
      listsError: null,
      privacyUrl: 'https://meadow.example/privacy'
    })
    reads.codes.mockResolvedValue({ codes: [], maxDiscountPercent: null })
    reads.photos.mockResolvedValue([])
    reads.fonts.mockResolvedValue([])
    reads.answers.mockResolvedValue([])
    const prefilled = {
      ...saved.content,
      values: { privacyUrl: 'https://meadow.example/privacy' }
    }
    reads.prefill.mockReturnValue(prefilled)

    try {
      const view = await popupEditorPage(context, saved.id)
      expect(reads.prefill).toHaveBeenCalledWith(
        saved.content,
        'https://meadow.example/privacy'
      )
      expect(view).toMatchObject({
        popup: { content: prefilled },
        prefilledPrivacy: true,
        stats: null
      })
      expect(reads.popups).not.toHaveBeenCalled()
      expect(reads.live).not.toHaveBeenCalled()
      expect(reads.stats).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
