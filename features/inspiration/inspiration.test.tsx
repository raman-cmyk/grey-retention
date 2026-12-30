import {
  cleanup,
  fireEvent,
  render as renderPage,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'

import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const mocks = vi.hoisted(() => ({
  referenceLibrary: vi.fn(),
  readCompetitorSuggestions: vi.fn(),
  readWorkspaceNiche: vi.fn(),
  readCatalogNiche: vi.fn(),
  setBrandHidden: vi.fn(),
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
  requireRequestContext: vi.fn(),
  revalidatePath: vi.fn(),
  nicheEmails: vi.fn(),
  bestPicks: vi.fn(),
  exemplaryEmails: vi.fn(),
  originalPreviews: vi.fn()
}))
vi.mock('@/features/inbox/original-previews', () => ({
  originalPreviews: mocks.originalPreviews
}))
vi.mock('@/features/admin-email-catalog/references', () => ({
  readCatalogNiche: mocks.readCatalogNiche
}))
vi.mock('./niche-read', () => ({ nicheEmails: mocks.nicheEmails }))
vi.mock('./picks-read', () => ({ bestPicks: mocks.bestPicks }))
vi.mock('./exemplary-read', () => ({ exemplaryEmails: mocks.exemplaryEmails }))
vi.mock('@/features/library/reference-library/data', async (original) => ({
  ...(await original<
    typeof import('@/features/library/reference-library/data')
  >()),
  referenceLibrary: mocks.referenceLibrary
}))
vi.mock('@/features/onboarding/suggested-competitors', () => ({
  readCompetitorSuggestions: mocks.readCompetitorSuggestions,
  readWorkspaceNiche: mocks.readWorkspaceNiche,
  setBrandHidden: mocks.setBrandHidden
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: mocks.createServiceClient
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.requireRequestContext
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('@/features/library/inspirations/actions', () => ({
  trackDomain: vi.fn(async () => ({})),
  stopTracking: vi.fn(async () => ({}))
}))

import InspirationError from '@/app/(gros)/inspiration/error'
import InspirationLoading from '@/app/(gros)/inspiration/loading'
import { stopTracking } from '@/features/library/inspirations/actions'
import type { ReferenceLibraryData } from '@/features/library/reference-library/data'
import {
  emailTypeName,
  taggedEmailType
} from '@/features/library/reference-library/model'
import { hideBrand } from './actions'
import {
  emailsPerBrand,
  emailsPerPage,
  prepareInspiration,
  inspirationReadModel,
  inspirationView,
  mostEmails,
  selectionOf,
  type InspirationInput
} from './read-model'
import { InspirationScreen, selectionHref } from './screen'

// Existing action cases exercise the management modal after opening it.
const render = (ui: Parameters<typeof renderPage>[0]) => {
  const result = renderPage(ui)
  const trigger = result.queryByRole('button', { name: /^Manage brands,/ })
  if (trigger) fireEvent.click(trigger)
  return result
}

beforeAll(installDialogPolyfill)
afterEach(cleanup)
beforeEach(() => {
  vi.resetAllMocks()
  mocks.readWorkspaceNiche.mockResolvedValue(null)
})

const context = {
  kind: 'client' as const,
  userId: 'u1',
  tenantId: 'tenant-1',
  tenantRole: 'owner' as const,
  tenantName: 'Cedar Lane',
  tenantSlug: 'cedar-lane',
  timezone: 'UTC'
}

const item = (
  id: string,
  at: string,
  over: Partial<ReferenceLibraryData['items'][number]> = {}
) => ({
  id,
  tab: 'competitors' as const,
  source: 'competitor' as const,
  format: 'design' as const,
  title: `Email ${id}`,
  domain: 'northwind.example',
  from: 'Northwind',
  at,
  preview: null,
  text: 'Hello',
  sample: true,
  screenshot: null,
  ...over
})

const library = (
  over: Partial<ReferenceLibraryData> = {}
): ReferenceLibraryData => ({
  items: [
    item('a', '2026-11-10T10:00:00Z', {
      screenshot: { url: 'https://cdn.example/a.jpg', width: 600, height: 1800 }
    }),
    item('b', '2026-11-12T10:00:00Z'),
    item('t', '2026-11-13T10:00:00Z', {
      source: 'template',
      tab: 'best'
    }),
    item('i', '2026-11-11T10:00:00Z', {
      source: 'import',
      tab: 'yours',
      from: 'You',
      domain: null
    })
  ],
  tracked: [
    {
      subscriptionId: 's1',
      revision: 3,
      domain: 'northwind.example',
      label: 'Northwind',
      status: 'live',
      emails: 10,
      sample: true
    }
  ],
  uploadsCapped: false,
  factsByDomain: {},
  ...over
})

const suggestions = [
  {
    captureId: 'c1',
    domain: 'bark.example',
    name: 'Bark Co',
    industry: 'pet' as const,
    reason: 'Also a pet brand, and sent 3 emails in the last 30 days.'
  },
  {
    captureId: 'c2',
    domain: 'wild.test',
    name: 'Wild Paws',
    industry: 'pet' as const,
    reason: 'Also a pet brand.'
  },
  {
    captureId: 'c3',
    domain: 'northwind.example',
    name: 'Northwind',
    industry: 'pet' as const,
    reason: 'Followed already.'
  }
]

const competitorSelection = {
  source: 'competitors',
  show: 'all',
  brand: null
} as const

const input = (over: Partial<InspirationInput> = {}): InspirationInput => ({
  context,
  library: library(),
  suggestions,
  selection: competitorSelection,
  ...over
})

describe('inspirationView (UI-INSa)', () => {
  it('lists followed brands, suggestions not yet followed and the newest emails', () => {
    const view = inspirationView(input())
    expect(view.owner).toBe(true)
    expect([view.limit, view.slotsLeft]).toEqual([10, 9])
    expect(view.suggestions.map((s) => [s.domain, s.followable])).toEqual([
      ['bark.example', true],
      // A real brand: suggested and hideable, not followable yet (REAL-01b).
      ['wild.test', false]
    ])
    // Saved templates live in the email library. INS-BRK-001: brand by
    // brand, newest first; the workspace's own uploads are not listed here.
    expect(view.emails.map((e) => e.id)).toEqual(['b', 'a'])
    expect(
      view.sections.map((s) => [s.domain, s.emails.map((e) => e.id), s.total])
    ).toEqual([['northwind.example', ['b', 'a'], 2]])
    expect(view.unread).toEqual([])
  })

  it('marks what it could not read', () => {
    const view = inspirationView(input({ library: null, suggestions: null }))
    expect(view.unread).toEqual(['library', 'suggestions'])
    expect(view.tracked).toEqual([])
    expect(view.emails).toEqual([])
    // Unknown while unread: no Follow is offered anywhere (UI-INSb review).
    expect(view.slotsLeft).toBe(0)
  })
})

describe('inspirationReadModel: Your niche (GROS-INS-002)', () => {
  const niche = { source: 'niche', show: 'all', brand: null } as const

  it('reads the niche only when asked, and only for the session’s own suggested brands', async () => {
    const service = { service: true }
    mocks.createClient.mockResolvedValue({ member: true })
    mocks.createServiceClient.mockReturnValue(service)
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.nicheEmails.mockResolvedValue([
      item('n1', '2026-11-14T10:00:00Z', { domain: 'bark.example' })
    ])
    await inspirationReadModel(context, competitorSelection)
    expect(mocks.nicheEmails).not.toHaveBeenCalled()
    const view = await inspirationReadModel(context, niche)
    expect(mocks.nicheEmails).toHaveBeenCalledWith(
      service,
      suggestions.map((s) => ({
        captureId: s.captureId,
        domain: s.domain,
        name: s.name
      })),
      { originals: expect.any(Function) }
    )
    expect(view.emails.map((e) => e.id)).toEqual(['n1'])
  })

  it('finds uploads by brand and niche even when no inbox brands are suggested', async () => {
    const service = { service: true }
    mocks.createClient.mockResolvedValue({ member: true })
    mocks.createServiceClient.mockReturnValue(service)
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readWorkspaceNiche.mockResolvedValue({
      live: true,
      industry: 'skincare'
    })
    mocks.readCompetitorSuggestions.mockResolvedValue([])
    mocks.nicheEmails.mockResolvedValue([])
    const upload = item('upload', '2026-12-12', {
      source: 'catalog',
      domain: null,
      from: 'Example Skincare',
      catalog: {
        brandKey: 'library:example skincare',
        search: 'skincare halloween',
        canUseDesign: true
      }
    })
    const hydrate = vi.fn(async () => [upload])
    mocks.readCatalogNiche.mockResolvedValue({ items: [upload], hydrate })
    const selection = selectionOf({
      source: 'niche',
      brand: 'library:example skincare',
      q: 'skincare halloween'
    })
    const view = await inspirationReadModel(context, selection)
    expect(mocks.readCatalogNiche).toHaveBeenCalledWith(service, 'skincare')
    expect(hydrate).toHaveBeenCalledWith([upload])
    expect(view).toMatchObject({
      niche: 'Skincare',
      brands: [
        { name: 'Example Skincare', domain: 'library:example skincare' }
      ],
      emails: [upload]
    })
  })

  it('reads no niche without suggestions, and says when it could not be read', async () => {
    mocks.createClient.mockResolvedValue({ member: true })
    mocks.createServiceClient.mockReturnValue({})
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockRejectedValue(new Error('42501'))
    const unread = await inspirationReadModel(context, niche)
    expect(mocks.nicheEmails).not.toHaveBeenCalled()
    expect(unread.unread).toEqual(['suggestions', 'niche'])
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.nicheEmails.mockRejectedValue(new Error('sheet down'))
    expect((await inspirationReadModel(context, niche)).unread).toEqual([
      'niche'
    ])
  })
})

describe('inspirationReadModel (UI-INSa)', () => {
  it('makes controls and counts ready while original previews are still downloading', async () => {
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue({})
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.referenceLibrary.mockImplementation(async (_tenant, options) => {
      await options.originals([{ id: 'one', inbox_message_id: 'original-one' }])
      return library({ items: [item('one', '2026-12-05')] })
    })
    let finish!: (
      value: Map<string, { html: string; format: 'design' }>
    ) => void
    mocks.originalPreviews.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const prepared = await prepareInspiration(context, competitorSelection)
    expect(prepared.view.total).toBe(1)
    expect(prepared.view.emails[0]?.original).toBeUndefined()
    finish(
      new Map([['original-one', { html: '<p>Loaded</p>', format: 'design' }]])
    )
    expect((await prepared.emails)[0]?.original?.html).toBe('<p>Loaded</p>')
  })

  it('downloads only the selected page, after search, and never another collection', async () => {
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue({})
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    const items = Array.from({ length: 200 }, (_, i) =>
      item(String(i), String(i).padStart(4, '0'), {
        text: i < 30 ? 'findme' : 'other'
      })
    )
    mocks.referenceLibrary.mockImplementation(async (_tenant, options) => {
      await options.originals(
        items.map((i) => ({ id: i.id, inbox_message_id: `message-${i.id}` }))
      )
      return library({ items })
    })
    mocks.originalPreviews.mockImplementation(
      async (rows) =>
        new Map(
          rows.map((r: { inbox_message_id: string }) => [
            r.inbox_message_id,
            { html: '<p>Original</p>', format: 'design' }
          ])
        )
    )
    const view = await inspirationReadModel(context, {
      source: 'competitors',
      show: 'all',
      brand: null,
      q: 'findme'
    })
    expect(view.total).toBe(30)
    // INS-BRK-001: Your competitors shows each brand's latest emails.
    expect(view.emails).toHaveLength(emailsPerBrand)
    expect(mocks.originalPreviews.mock.calls[0][0]).toHaveLength(emailsPerBrand)
    expect(
      mocks.originalPreviews.mock.calls[0][0].map((r: { id: string }) => r.id)
    ).toEqual(view.emails.map((i) => i.id))
    expect(view.emails.every((i) => i.format === 'design' && i.original)).toBe(
      true
    )
    expect(mocks.nicheEmails).not.toHaveBeenCalled()
    expect(mocks.bestPicks).not.toHaveBeenCalled()
  })

  it('uses exact original formats for Design/Text without downloading followed-brand originals for the niche', async () => {
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue({})
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.referenceLibrary.mockImplementation(async (_tenant, options) => {
      await options.originals([
        { id: 'followed', inbox_message_id: 'private-followed' }
      ])
      return library()
    })
    mocks.nicheEmails.mockImplementation(async (_db, _brands, options) => {
      await options.originals([
        { id: 'design', inbox_message_id: 'design-original' },
        { id: 'letter', inbox_message_id: 'letter-original' }
      ])
      return [
        item('design', '2026-12-05', { format: 'text' }),
        item('letter', '2026-12-04', { format: 'text' })
      ]
    })
    mocks.originalPreviews.mockResolvedValue(
      new Map([
        ['design-original', { html: '<p>Design</p>', format: 'design' }],
        ['letter-original', { html: '<p>Letter</p>', format: 'text' }]
      ])
    )
    const view = await inspirationReadModel(context, {
      source: 'niche',
      show: 'design',
      brand: null
    })
    expect(view.emails.map((i) => i.id)).toEqual(['design'])
    expect(view.total).toBe(1)
    expect(
      mocks.originalPreviews.mock.calls[0][0].map((r: { id: string }) => r.id)
    ).toEqual(['design', 'letter'])
  })

  it('starts authorized niche emails without waiting for the followed-brand library', async () => {
    let finish!: (value: ReferenceLibraryData) => void
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue({})
    mocks.referenceLibrary.mockReturnValue(
      new Promise<ReferenceLibraryData>((resolve) => {
        finish = resolve
      })
    )
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.nicheEmails.mockResolvedValue([])
    const reading = inspirationReadModel(context, {
      source: 'niche',
      show: 'all',
      brand: null
    })
    await waitFor(() => expect(mocks.nicheEmails).toHaveBeenCalledOnce())
    finish(library())
    expect((await reading).unread).toEqual([])
  })

  it('reads the library for the session’s workspace and the suggestions after its own profile read', async () => {
    const db = { member: true }
    const service = { service: true }
    mocks.createClient.mockResolvedValue(db)
    mocks.createServiceClient.mockReturnValue(service)
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    const view = await inspirationReadModel(context, competitorSelection)
    expect(mocks.referenceLibrary).toHaveBeenCalledWith('tenant-1', {
      originals: expect.any(Function)
    })
    expect(mocks.readCompetitorSuggestions).toHaveBeenCalledWith(
      db,
      'tenant-1',
      { service }
    )
    expect(view.suggestions).toHaveLength(2)
  })

  it('shows no suggestions without the server’s client, and survives failed reads', async () => {
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue(null)
    mocks.referenceLibrary.mockRejectedValue(new Error('down'))
    const view = await inspirationReadModel(context, competitorSelection)
    expect(mocks.readCompetitorSuggestions).not.toHaveBeenCalled()
    expect(view.unread).toEqual(['library', 'suggestions'])
    mocks.createServiceClient.mockReturnValue({})
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockRejectedValue(new Error('42501'))
    expect(
      (await inspirationReadModel(context, competitorSelection)).unread
    ).toEqual(['suggestions'])
  })
})

describe('hideBrand (UI-INSa)', () => {
  const form = (capture: string) => {
    const f = new FormData()
    f.set('capture', capture)
    return f
  }
  const id = '00000000-0000-4000-8000-0000000000c1'

  it('hides a brand for the owner, in the owner’s workspace', async () => {
    const db = {}
    mocks.requireRequestContext.mockResolvedValue(context)
    mocks.createClient.mockResolvedValue(db)
    expect(await hideBrand({}, form(id))).toEqual({
      message: 'Hidden. GROS won’t suggest this brand again.'
    })
    const named = form(id)
    named.set('name', 'Bark Co')
    expect(await hideBrand({}, named)).toEqual({
      message: 'Hidden. GROS won’t suggest Bark Co again.'
    })
    expect(mocks.setBrandHidden).toHaveBeenCalledWith(db, 'tenant-1', id, true)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/inspiration')
  })

  it('never refuses the hide because of the name, and cuts a long one whole', async () => {
    mocks.requireRequestContext.mockResolvedValue(context)
    mocks.createClient.mockResolvedValue({})
    // A brand with no name is shown by its domain, which can be 253 long.
    const long = form(id)
    long.set('name', `${'a'.repeat(240)}.example`)
    expect(await hideBrand({}, long)).toEqual({
      message: `Hidden. GROS won’t suggest ${'a'.repeat(120)} again.`
    })
    // 119 letters and an emoji are 120 characters but 121 UTF-16 units.
    const emoji = form(id)
    emoji.set('name', `${'b'.repeat(119)}🐾 and more`)
    expect(await hideBrand({}, emoji)).toEqual({
      message: `Hidden. GROS won’t suggest ${'b'.repeat(119)}🐾 again.`
    })
    const blank = form(id)
    blank.set('name', '   ')
    expect(await hideBrand({}, blank)).toEqual({
      message: 'Hidden. GROS won’t suggest this brand again.'
    })
    expect(mocks.setBrandHidden).toHaveBeenCalledTimes(3)
  })

  it('refuses staff and a bad brand id, and says when it failed', async () => {
    mocks.requireRequestContext.mockResolvedValue({
      ...context,
      tenantRole: 'staff'
    })
    expect((await hideBrand({}, form(id))).error).toMatch(/owner/)
    mocks.requireRequestContext.mockResolvedValue(context)
    expect((await hideBrand({}, form('not-an-id'))).error).toMatch(/Reload/)
    mocks.createClient.mockResolvedValue(null)
    expect((await hideBrand({}, form(id))).error).toBe('Please sign in again.')
    mocks.createClient.mockResolvedValue({})
    // The database's own refusals, in the owner's words.
    for (const [code, words] of [
      ['42501', 'Only the workspace owner can hide a brand.'],
      ['23514', 'That brand is no longer suggested. Open Competitors again.'],
      ['XX000', 'That brand could not be hidden. Try again.']
    ]) {
      mocks.setBrandHidden.mockRejectedValueOnce({ code })
      expect((await hideBrand({}, form(id))).error).toBe(words)
    }
    expect(mocks.setBrandHidden).toHaveBeenCalledTimes(3)
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it('keeps nothing in the demo', async () => {
    vi.stubEnv('AUTH_MODE', 'demo')
    try {
      mocks.requireRequestContext.mockResolvedValue(context)
      mocks.createClient.mockResolvedValue({})
      expect((await hideBrand({}, form(id))).error).toBe(
        'Please sign in again.'
      )
      expect(mocks.setBrandHidden).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

const region = (name: string) => screen.getByRole('region', { name })

describe('Competitors screen (UI-INSa)', () => {
  it('shows only followed brands, a compact add form and the email collection', () => {
    render(<InspirationScreen view={inspirationView(input())} timezone="UTC" />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Competitors' })
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole(
        'link',
        { name: 'Competitors' }
      )
    ).toHaveAttribute('aria-current', 'page')
    const followed = region('Brands you follow')
    expect(followed).toHaveTextContent('Northwind')
    expect(followed).toHaveTextContent('northwind.example')
    expect(followed).toHaveTextContent('Sample')
    const stop = within(followed).getByRole('button', { name: /^Unfollow:/ })
    expect(
      Object.fromEntries(
        new FormData(stop.closest('form')!) as unknown as [string, string][]
      )
    ).toEqual({
      subscription: 's1',
      revision: '3',
      domain: 'northwind.example'
    })
    expect(within(followed).getByLabelText('Brand website')).toBeInTheDocument()
    expect(
      within(followed).getByRole('heading', { name: 'Add a brand' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('region', { name: 'Brands like yours' })
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull()

    const rows = within(region('Latest emails')).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(
      within(rows[0]!).getByRole('link', { name: 'Use this design' })
    ).toHaveAttribute('href', '/inspiration/use?reference=b')
    expect(
      within(rows[1]!).getByRole('img', { name: 'Screenshot of Email a' })
    ).toHaveAttribute('src', 'https://cdn.example/a.jpg')
    // The workspace's own uploads are not listed under Your competitors.
    expect(screen.queryByText('Added by you')).toBeNull()
  })

  it('gives staff the same screen without the owner’s actions', () => {
    render(
      <InspirationScreen
        view={inspirationView(
          input({ context: { ...context, tenantRole: 'staff' } })
        )}
        timezone="UTC"
      />
    )
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Unfollow:/ })).toBeNull()
    expect(screen.queryByLabelText('Brand website')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Use this design' })).toBeNull()
    // Following is not an email: no status pill, for staff either.
    expect(region('Brands you follow')).not.toHaveTextContent(
      /Planned|In Klaviyo|Working|Needs you/
    )
  })

  it('says in words, for everyone, how following each brand is going', () => {
    const tracked = library().tracked[0]!
    const view = (tenantRole: 'owner' | 'staff') =>
      inspirationView(
        input({
          context: { ...context, tenantRole },
          library: library({
            tracked: [
              { ...tracked, subscriptionId: 'live', status: 'live' },
              {
                ...tracked,
                subscriptionId: 'new',
                domain: 'new.example',
                label: 'new.example',
                status: 'pending',
                emails: 0
              },
              {
                ...tracked,
                subscriptionId: 'bad',
                domain: 'bad.example',
                label: 'Bad Co',
                status: 'error',
                emails: 0
              }
            ]
          })
        })
      )
    for (const role of ['owner', 'staff'] as const) {
      render(<InspirationScreen view={view(role)} timezone="UTC" />)
      const [live, pending, failed] = within(
        region('Brands you follow')
      ).getAllByRole('listitem')
      expect(live).toHaveTextContent('northwind.example')
      expect(live).toHaveTextContent('10 emails')
      expect(live).toHaveTextContent('Sample')
      // A brand named after its website says it once.
      expect(pending).toHaveTextContent('Waiting for its first email · Sample')
      expect(pending).not.toHaveTextContent('new.example · 0')
      expect(failed).toHaveTextContent(
        'bad.example · Its emails could not be brought in'
      )
      cleanup()
    }
  })

  it('says when nothing is followed, suggested or read, and when every slot is used', () => {
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            library: library({ items: [], tracked: [] }),
            suggestions: []
          })
        )}
        timezone="UTC"
      />
    )
    expect(region('Brands you follow')).toHaveTextContent(
      'No brands followed yet.'
    )
    expect(
      screen.queryByRole('region', { name: 'Brands like yours' })
    ).toBeNull()
    expect(region('Latest emails')).toHaveTextContent('No emails yet.')
    cleanup()
    const full = library({
      tracked: Array.from({ length: 10 }, (_, i) => ({
        ...library().tracked[0]!,
        subscriptionId: `s${i}`,
        domain: `brand${i}.example`
      }))
    })
    render(
      <InspirationScreen
        view={inspirationView(input({ library: full }))}
        timezone="UTC"
      />
    )
    expect(region('Brands you follow')).toHaveTextContent(
      'You follow 10 brands, the most at a time.'
    )
    expect(screen.queryByLabelText('Brand website')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull()
  })
})

describe('Competitors states (UI-INSb)', () => {
  const later = 'Open Competitors again in a minute.'

  it('says which part could not be read, what to do, and still shows the rest', () => {
    render(
      <InspirationScreen
        view={inspirationView(input({ library: null }))}
        timezone="UTC"
      />
    )
    expect(region('Brands you follow')).toHaveTextContent(
      `The brands you follow could not be read just now. ${later}`
    )
    expect(region('Latest emails')).toHaveTextContent(
      `The emails could not be read just now. ${later}`
    )
    // Nothing to follow into while the followed brands are unread.
    expect(screen.queryByLabelText('Brand website')).toBeNull()
    expect(
      screen.queryByRole('region', { name: 'Brands like yours' })
    ).toBeNull()
    cleanup()
    render(
      <InspirationScreen
        view={inspirationView(input({ suggestions: null }))}
        timezone="UTC"
      />
    )
    expect(screen.queryByText(/Suggestions could not be read/)).toBeNull()
    expect(region('Brands you follow')).toHaveTextContent('Northwind')
    expect(screen.getByLabelText('Brand website')).toBeInTheDocument()
  })

  it('is one error with Try again when nothing could be read', () => {
    render(
      <InspirationScreen
        view={inspirationView(input({ library: null, suggestions: null }))}
        timezone="UTC"
      />
    )
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Competitors did not open')
    expect(alert).toHaveTextContent(
      'Nothing was changed. Try again in a minute.'
    )
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/inspiration'
    )
    for (const name of [
      'Brands you follow',
      'Brands like yours',
      'Latest emails'
    ])
      expect(screen.queryByRole('region', { name })).toBeNull()
  })

  it('tells staff only that no emails came yet: following is the owner’s', () => {
    const empty = (tenantRole: 'owner' | 'staff') =>
      inspirationView(
        input({
          context: { ...context, tenantRole },
          library: library({ items: [], tracked: [] }),
          suggestions: []
        })
      )
    render(<InspirationScreen view={empty('staff')} timezone="UTC" />)
    // GROS-INS-002: the filters show too; staff get no Follow hint.
    expect(region('Latest emails')).toHaveTextContent('No emails yet.')
    expect(region('Latest emails')).not.toHaveTextContent('Follow a brand')
    cleanup()
    render(<InspirationScreen view={empty('owner')} timezone="UTC" />)
    expect(region('Latest emails')).toHaveTextContent(
      'No emails yet. Follow a brand and its emails arrive here.'
    )
  })

  it('shows long brand names, subjects and their details whole, never cut to one line', () => {
    const long = 'The Northwind Outdoor Supply Company and Friends'
    const subject =
      'Our autumn walking boots are back, and this time they come in three new colours'
    const tracked = library().tracked[0]!
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            library: library({
              tracked: [{ ...tracked, label: long }],
              items: [item('long', '2026-11-12T10:00:00Z', { title: subject })]
            }),
            suggestions: [{ ...suggestions[0]!, name: `${long} Two` }]
          })
        )}
        timezone="UTC"
      />
    )
    for (const [card, words] of [
      ['Brands you follow', long],
      ['Latest emails', subject]
    ] as const) {
      const title = within(region(card)).getByText(words)
      expect(title).not.toHaveClass('truncate')
      expect(title).toHaveClass('break-words')
      const details = title.nextElementSibling
      expect(details).not.toHaveClass('truncate')
      expect(details).toHaveClass('break-words')
    }
  })

  it('opens on the loading page: the bar with Competitors current, its words, busy, and no main', () => {
    const { container } = render(<InspirationLoading />)
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole(
        'link',
        { name: 'Competitors' }
      )
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Opening Competitors')).toHaveAttribute(
      'aria-live',
      'polite'
    )
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    // The page brings the one main while it streams in.
    expect(container.querySelector('main')).toBeNull()
  })

  it('says plainly when the page did not open, with Try again and the bar as a way out', async () => {
    const retry = vi.fn()
    render(<InspirationError retry={retry} />)
    expect(screen.getAllByRole('main')).toHaveLength(1)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Competitors did not open')
    expect(alert).toHaveTextContent('Nothing was changed.')
    expect(alert).not.toHaveTextContent(/Something went wrong|error/i)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
    const menu = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(menu.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    expect(menu.getByRole('link', { name: 'Competitors' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })
})

describe('Competitors answers (UI-INSb review)', () => {
  it('shows no suggestion actions or add form while the followed brands are unread', () => {
    render(
      <InspirationScreen
        view={inspirationView(input({ library: null }))}
        timezone="UTC"
      />
    )
    expect(
      screen.queryByRole('region', { name: 'Brands like yours' })
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull()
    expect(screen.queryByLabelText('Brand website')).toBeNull()
  })

  it('keeps saying Stop’s answer in its card when the brand’s row leaves', async () => {
    const user = userEvent.setup()
    vi.mocked(stopTracking).mockResolvedValue({
      message: 'Stopped following Northwind. Its emails left your library.'
    })
    const { rerender } = render(
      <InspirationScreen view={inspirationView(input())} timezone="UTC" />
    )
    const stop = within(region('Brands you follow')).getByRole('button', {
      name: /^Unfollow:/
    })
    await waitFor(() => expect(stop).toBeEnabled())
    await user.click(stop)
    const answer = await within(region('Brands you follow')).findByText(
      'Stopped following Northwind. Its emails left your library.'
    )
    // The refreshed page has no followed brand: the answer stays, read out.
    rerender(
      <InspirationScreen
        view={inspirationView(
          input({ library: library({ tracked: [], items: [] }) })
        )}
        timezone="UTC"
      />
    )
    expect(region('Brands you follow')).toHaveTextContent(
      'No brands followed yet.'
    )
    expect(answer).toBeInTheDocument()
    expect(answer).toHaveAttribute('aria-live', 'polite')
  })

  it('opens a followed brand’s emails directly from its count', () => {
    render(<InspirationScreen view={inspirationView(input())} timezone="UTC" />)
    expect(
      within(region('Brands you follow')).getByRole('link', {
        name: 'View 10 emails from Northwind'
      })
    ).toHaveAttribute(
      'href',
      '/inspiration?source=competitors&brand=northwind.example'
    )
  })
})

describe('Competitors sources and filters (GROS-INS-002)', () => {
  const niche = [
    item('n1', '2026-11-14T10:00:00Z', {
      domain: 'bark.example',
      from: 'Bark Co',
      format: 'text'
    }),
    item('n2', '2026-11-15T10:00:00Z', {
      domain: 'bark.example',
      from: 'Bark Co',
      sample: false
    }),
    item('n3', '2026-11-09T10:00:00Z', {
      domain: 'wild.test',
      from: 'Wild Paws',
      sample: false
    })
  ]

  it('reads the choice from the address and writes it back, defaults left out', () => {
    expect(selectionOf({})).toEqual({
      source: 'exemplary',
      show: 'all',
      brand: null
    })
    const chosen = selectionOf({
      source: 'niche',
      show: ['TEXT'],
      brand: ' Bark.Example '
    })
    expect(chosen).toEqual({
      source: 'niche',
      show: 'text',
      brand: 'bark.example'
    })
    expect(selectionHref(chosen)).toBe(
      '/inspiration?source=niche&show=text&brand=bark.example'
    )
    // Anything unknown is "all": never an error page.
    expect(
      selectionOf({ source: 'x', show: 'video', brand: 'not a site' })
    ).toEqual({ source: 'exemplary', show: 'all', brand: null })
    expect(
      selectionHref({ source: 'competitors', show: 'all', brand: null })
    ).toBe('/inspiration?source=competitors')
  })

  it('splits Email Design from Email Text and lists one brand', () => {
    const items = [
      item('d', '2026-11-12T10:00:00Z', { format: 'design' }),
      item('x', '2026-11-11T10:00:00Z', {
        format: 'text',
        domain: 'acme.example',
        from: 'Acme'
      })
    ]
    const tracked = [
      ...library().tracked,
      {
        subscriptionId: 's2',
        revision: 1,
        domain: 'acme.example',
        label: 'Acme',
        status: 'live' as const,
        emails: 1,
        sample: true
      }
    ]
    const show = (selection: InspirationInput['selection']) =>
      inspirationView(
        input({ library: library({ items, tracked }), selection })
      )
    expect(
      show({ source: 'competitors', show: 'text', brand: null }).emails.map(
        (e) => e.id
      )
    ).toEqual(['x'])
    const one = show({
      source: 'competitors',
      show: 'all',
      brand: 'acme.example'
    })
    expect(one.emails.map((e) => e.id)).toEqual(['x'])
    // The brand filter keeps every brand of the source.
    expect(one.brands).toEqual([
      { domain: 'acme.example', name: 'Acme', emails: 1 },
      { domain: 'northwind.example', name: 'Northwind', emails: 1 }
    ])
  })

  it('lists the niche: its name, its brands and their emails', () => {
    const view = inspirationView(
      input({
        niche,
        selection: { source: 'niche', show: 'all', brand: null },
        observer: true
      })
    )
    expect(view.niche).toBe('Pet')
    expect(view.emails.map((e) => e.id)).toEqual(['n2', 'n1', 'n3'])
    expect(view.brands.map((b) => [b.domain, b.emails])).toEqual([
      ['bark.example', 2],
      ['wild.test', 1]
    ])
    // With the Observer source on, a real brand like the store can be followed.
    expect(
      view.suggestions.find((s) => s.domain === 'wild.test')?.followable
    ).toBe(true)
    expect(
      inspirationView(
        input({
          niche: null,
          selection: { source: 'niche', show: 'all', brand: null }
        })
      ).unread
    ).toEqual(['niche'])
  })

  it('shows the filters and lets a niche design open Campaigns without following its brand', () => {
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            niche,
            selection: { source: 'niche', show: 'all', brand: null },
            observer: true
          })
        )}
        timezone="UTC"
      />
    )
    const emails = region('Latest emails')
    const whose = within(emails).getByRole('navigation', {
      name: 'Whose emails'
    })
    expect(
      within(whose).getByRole('link', { name: 'Your niche' })
    ).toHaveAttribute('aria-current', 'true')
    expect(
      within(whose).getByRole('link', { name: 'Your competitors' })
    ).toHaveAttribute('href', '/inspiration?source=competitors')
    expect(
      within(within(emails).getByRole('search', { name: 'Search emails' }))
        .getByRole('navigation', { name: 'Kind of email' })
        .querySelectorAll('a')
    ).toHaveLength(3)
    expect(within(emails).getByRole('option', { name: /Bark Co/ })).toHaveValue(
      'bark.example'
    )
    const rows = within(emails).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Design')
    expect(rows[1]).toHaveTextContent('Text')
    const use = within(rows[0]).getByRole('link', { name: 'Use this design' })
    expect(use).toHaveAttribute('href', '/plan?mode=single&reference=n2')
    expect(
      within(emails).queryByRole('button', { name: /Follow brand/ })
    ).toBeNull()
  })

  it('does not require an available follow slot to use a niche design', () => {
    const view = inspirationView(
      input({
        niche,
        selection: { source: 'niche', show: 'all', brand: null },
        observer: true
      })
    )
    render(
      <InspirationScreen view={{ ...view, slotsLeft: 0 }} timezone="UTC" />
    )
    expect(
      within(region('Latest emails')).getAllByRole('link', {
        name: 'Use this design'
      })
    ).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /Follow brand/ })).toBeNull()
  })

  it('says when the niche has no emails yet, and when the choices match none', () => {
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            niche: [],
            selection: { source: 'niche', show: 'all', brand: null }
          })
        )}
        timezone="UTC"
      />
    )
    expect(region('Latest emails')).toHaveTextContent(
      'No emails from brands like yours yet. New references in Pet appear here as the collection grows.'
    )
    cleanup()
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            selection: { source: 'competitors', show: 'text', brand: null }
          })
        )}
        timezone="UTC"
      />
    )
    expect(region('Latest emails')).toHaveTextContent(
      'Try fewer search words or clear your filters to see the full collection.'
    )
  })
})

describe('GROS best picks and Show more (GROS-INS-003)', () => {
  const picks = [
    // Brands near the store first, then the newest picks: kept as read.
    item('p-old', '2026-10-01T10:00:00Z', {
      tab: 'best',
      domain: 'bark.example',
      from: 'Bark Co',
      note: 'One offer, one button, nothing else.'
    }),
    item('p-new', '2026-11-20T10:00:00Z', {
      tab: 'best',
      sample: false,
      note: 'A clear countdown in the first screen.'
    })
  ]
  const pickSelection = { source: 'picks', show: 'all', brand: null } as const

  it('reads best picks only when asked, after the member’s own client, brands near the store first', async () => {
    const db = { member: true }
    const service = { service: true }
    mocks.createClient.mockResolvedValue(db)
    mocks.createServiceClient.mockReturnValue(service)
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockResolvedValue(suggestions)
    mocks.bestPicks.mockResolvedValue(picks)
    await inspirationReadModel(context, competitorSelection)
    expect(mocks.bestPicks).not.toHaveBeenCalled()
    const view = await inspirationReadModel(context, pickSelection)
    expect(mocks.bestPicks).toHaveBeenCalledWith(
      db,
      service,
      'tenant-1',
      new Set(['bark.example', 'wild.test', 'northwind.example']),
      { originals: expect.any(Function) }
    )
    expect(view.emails.map((e) => e.id)).toEqual(['p-old', 'p-new'])
    mocks.bestPicks.mockRejectedValue(new Error('down'))
    expect((await inspirationReadModel(context, pickSelection)).unread).toEqual(
      ['picks']
    )
    mocks.createServiceClient.mockReturnValue(null)
    expect((await inspirationReadModel(context, pickSelection)).unread).toEqual(
      ['suggestions', 'picks']
    )
  })

  it('reads the source and how many from the address, whole pages only', () => {
    expect(selectionOf({ source: 'PICKS', shown: '48' })).toEqual({
      source: 'picks',
      show: 'all',
      brand: null,
      shown: 48
    })
    for (const shown of [
      '24',
      '30',
      '0',
      '-48',
      '4.8e1',
      String(mostEmails + 24)
    ])
      expect(selectionOf({ shown })).toEqual({
        source: 'exemplary',
        show: 'all',
        brand: null
      })
    expect(selectionHref({ ...pickSelection, shown: 72 })).toBe(
      '/inspiration?source=picks&shown=72'
    )
  })

  it('tells brands sharing a name apart by their website', () => {
    const view = inspirationView(
      input({
        picks: [
          item('p1', '2026-11-01T10:00:00Z', {
            domain: 'one.example',
            from: 'Studio'
          }),
          item('p2', '2026-11-02T10:00:00Z', {
            domain: 'two.example',
            from: 'Studio'
          })
        ],
        selection: pickSelection
      })
    )
    expect(view.brands.map((b) => b.name)).toEqual([
      'Studio (one.example)',
      'Studio (two.example)'
    ])
  })

  it('lists one page, says how many more, and never passes the most', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item(`e${i}`, `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`)
    )
    // INS-BRK-001: Your competitors shows each brand's latest emails, and
    // all of them for one brand.
    const first = inspirationView(input({ library: library({ items: many }) }))
    expect(first.emails).toHaveLength(emailsPerBrand)
    expect(first.emails[0]?.id).toBe('e29')
    expect(first.sections[0]?.total).toBe(30)
    expect(first.more).toBe(0)
    const all = inspirationView(
      input({
        library: library({ items: many }),
        selection: {
          ...pickSelection,
          source: 'competitors',
          brand: 'northwind.example'
        }
      })
    )
    expect(all.emails).toHaveLength(30)
    expect(all.more).toBe(0)
    // Elsewhere, one page at a time.
    const picked = inspirationView(
      input({
        picks: many.map((e) => ({ ...e, tab: 'best' as const })),
        selection: pickSelection
      })
    )
    expect(picked.emails).toHaveLength(emailsPerPage)
    expect(picked.more).toBe(30 - emailsPerPage)
  })

  it('shows each pick with why, Follow for a brand not followed and Use this design for one followed', () => {
    render(
      <InspirationScreen
        view={inspirationView(input({ picks, selection: pickSelection }))}
        timezone="UTC"
      />
    )
    const emails = region('Latest emails')
    expect(
      within(
        within(emails).getByRole('navigation', { name: 'Whose emails' })
      ).getByRole('link', { name: 'GROS best picks' })
    ).toHaveAttribute('aria-current', 'true')
    expect(emails).not.toHaveTextContent(
      'Picked by our team, with a reason for each.'
    )
    const cards = within(emails).getAllByRole('listitem')
    expect(cards[0]).toHaveTextContent(
      'Why we picked it: One offer, one button, nothing else.'
    )
    expect(
      within(cards[0]!).getByRole('button', { name: 'Follow brand: Bark Co' })
    ).toBeInTheDocument()
    expect(
      within(cards[1]!).getByRole('link', { name: 'Use this design' })
    ).toHaveAttribute('href', '/plan?mode=single&reference=p-new')
    // Staff see the picks and why, without the owner's actions.
    cleanup()
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            context: { ...context, tenantRole: 'staff' },
            picks,
            selection: pickSelection
          })
        )}
        timezone="UTC"
      />
    )
    expect(region('Latest emails')).toHaveTextContent('Why we picked it')
    expect(screen.queryByRole('button', { name: /Follow/ })).toBeNull()
  })

  it('shows the email’s picture large, or the start of its words without one', () => {
    render(<InspirationScreen view={inspirationView(input())} timezone="UTC" />)
    const cards = within(region('Latest emails')).getAllByRole('listitem')
    expect(
      within(cards[1]!).getByRole('img', { name: 'Screenshot of Email a' })
    ).toHaveAttribute('src', 'https://cdn.example/a.jpg')
    expect(cards[0]).toHaveTextContent('Hello')
  })

  it('offers Show more with how many, keeping the choices, and says when there are no picks', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item(`p${i}`, '2026-11-01T10:00:00Z', { tab: 'best', note: 'Clear.' })
    )
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            picks: many,
            selection: { ...pickSelection, show: 'design' }
          })
        )}
        timezone="UTC"
      />
    )
    expect(
      within(region('Latest emails')).getByRole('link', {
        name: 'Show more (6 more)'
      })
    ).toHaveAttribute('href', '/inspiration?source=picks&show=design&shown=48')
    // A new choice starts again at the first page.
    cleanup()
    render(
      <InspirationScreen
        view={inspirationView(
          input({ picks: many, selection: { ...pickSelection, shown: 48 } })
        )}
        timezone="UTC"
      />
    )
    expect(
      within(region('Latest emails')).getByRole('link', { name: 'Text' })
    ).toHaveAttribute('href', '/inspiration?source=picks&show=text')
    expect(
      within(region('Latest emails')).queryByRole('link', { name: /Show more/ })
    ).toBeNull()
    cleanup()
    render(
      <InspirationScreen
        view={inspirationView(input({ picks: [], selection: pickSelection }))}
        timezone="UTC"
      />
    )
    expect(region('Latest emails')).toHaveTextContent(
      'No best picks yet. Our team picks the best emails by hand, and they appear here.'
    )
  })
})

describe('Customer discovery journey (GROS-INS-007)', () => {
  it('starts with emails and opens brand management in a modal only when requested', async () => {
    const { container } = renderPage(
      <InspirationScreen view={inspirationView(input())} timezone="UTC" />
    )
    expect(container.querySelector('details')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Manage brands' })).toBeNull()
    expect(screen.queryByText('Find your next email idea')).toBeNull()
    expect(
      screen.queryByText(
        'Explore real emails. Find a direction. Make it yours.'
      )
    ).toBeNull()
    expect(
      screen.queryByText(
        'Each brand you follow: how it runs its emails, then its latest emails.'
      )
    ).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /^Manage brands,/ }))
    const modal = screen.getByRole('dialog', { name: 'Manage brands' })
    expect(
      within(modal).getByRole('region', { name: 'Brands you follow' })
    ).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')
    await user.type(
      within(modal).getByLabelText('Brand website'),
      'new.example'
    )
    pressEscapeOn(modal as HTMLDialogElement)
    expect(screen.queryByRole('dialog', { name: 'Manage brands' })).toBeNull()
    expect(document.body.style.overflow).not.toBe('hidden')
    await user.click(screen.getByRole('button', { name: /^Manage brands,/ }))
    expect(screen.getByLabelText('Brand website')).toHaveValue('new.example')
    await user.click(
      within(modal).getByRole('link', { name: /View .* emails from Northwind/ })
    )
    expect(screen.queryByRole('dialog', { name: 'Manage brands' })).toBeNull()
    expect(
      screen.getByRole('list', { name: 'Latest emails from Northwind' })
    ).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
  })
  it('validates bounded search, preserves case and escapes it in filter URLs', () => {
    expect(
      selectionOf({ q: ['  New   & sale  ', 'ignored'], shown: '48' })
    ).toMatchObject({ q: 'New & sale', shown: 48 })
    expect(selectionOf({ q: 'x'.repeat(201) }).q).toHaveLength(200)
    expect(selectionOf({ q: '   ' })).not.toHaveProperty('q')
    expect(
      selectionHref({
        source: 'niche',
        show: 'text',
        brand: null,
        q: 'New & sale'
      })
    ).toBe('/inspiration?source=niche&show=text&q=New+%26+sale')
  })
  it('searches every matching authorized result before pagination and combines all words with format and brand', () => {
    const items = Array.from({ length: 50 }, (_, index) =>
      item(String(index), '2026-11-12T10:00:00Z', {
        title: index === 49 ? 'A new holiday collection' : 'Regular newsletter',
        text: 'A useful gift',
        format: 'text'
      })
    )
    const view = inspirationView(
      input({
        library: library({ items }),
        selection: {
          source: 'competitors',
          show: 'text',
          brand: 'northwind.example',
          q: 'HOLIDAY gift'
        }
      })
    )
    expect(view.emails.map((e) => e.id)).toEqual(['49'])
    expect(view.total).toBe(1)
    expect(view.more).toBe(0)
    const outside = inspirationView(
      input({
        library: library({ items }),
        niche: [
          item('private-to-other-source', '2026-11-20', { title: 'Holiday' })
        ],
        selection: {
          source: 'competitors',
          show: 'all',
          brand: null,
          q: 'private-to-other-source'
        }
      })
    )
    expect(outside.total).toBe(0)
  })
  it('offers a clear recovery from an empty search while retaining its source', () => {
    renderPage(
      <InspirationScreen
        view={inspirationView(
          input({
            niche: [],
            selection: {
              source: 'niche',
              show: 'design',
              brand: null,
              q: 'nothing'
            }
          })
        )}
        timezone="UTC"
      />
    )
    expect(
      screen.getByRole('heading', { name: 'No matching emails' })
    ).toBeInTheDocument()
    for (const link of screen.getAllByRole('link', { name: 'Clear filters' }))
      expect(link).toHaveAttribute('href', '/inspiration?source=niche')
  })
})

it('keeps niche design use available when followed-brand information is unread', async () => {
  renderPage(
    <InspirationScreen
      view={inspirationView(
        input({
          library: null,
          niche: [item('n1', '2026-11-20', { domain: 'bark.example' })],
          selection: { source: 'niche', show: 'all', brand: null }
        })
      )}
      timezone="UTC"
    />
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'View full email: Email n1' })
  )
  const viewer = screen.getByRole('dialog')
  expect(
    within(viewer).getByRole('link', { name: 'Use this design' })
  ).toBeInTheDocument()
  expect(viewer).not.toHaveTextContent('You follow 10 brands')
  expect(
    within(viewer).queryByRole('button', { name: /Follow brand/ })
  ).toBeNull()
})

describe('Your competitors, brand by brand (INS-BRK-001)', () => {
  const breakdown = {
    version: 1 as const,
    headline: 'A steady sender built around sales.',
    points: [
      { topic: 'cadence' as const, text: '9 emails in 30 days.' },
      { topic: 'offers' as const, text: 'Usually 20% off.' },
      { topic: 'angles' as const, text: 'Sales (5).' },
      { topic: 'design' as const, text: 'Designed, image-led emails.' },
      { topic: 'repeats' as const, text: 'The same layout came back.' },
      { topic: 'takeaway' as const, text: 'Win on value between sales.' }
    ]
  }

  it('shows each brand with its logo, website, breakdown and a row of its emails', () => {
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            brands: {
              'northwind.example': {
                logo: null,
                breakdown: {
                  breakdown,
                  source: 'facts',
                  emailsRead: 9,
                  windowDays: 30,
                  writtenAt: '2026-12-03T10:00:00Z'
                }
              }
            }
          })
        )}
        timezone="UTC"
      />
    )
    const brand = region('Northwind')
    expect(
      within(brand).getByRole('link', { name: /northwind\.example/ })
    ).toHaveAttribute('href', 'https://northwind.example')
    expect(brand).toHaveTextContent('Sample')
    expect(brand).not.toHaveTextContent(
      /Written from the numbers|Updated 3 Dec|Last 30 days/
    )
    expect(
      within(brand).getByRole('link', { name: 'Northwind' })
    ).toHaveAttribute(
      'href',
      '/inspiration?source=competitors&brand=northwind.example'
    )
    expect(within(brand).queryByRole('link', { name: 'See all' })).toBeNull()
    expect(brand).not.toHaveTextContent('Newest first')
    expect(brand).toHaveTextContent('How they’re sending')
    expect(brand).toHaveTextContent('Win on value between sales.')
    expect(
      within(within(brand).getByRole('region', { name: 'Sending patterns' }))
        .getAllByRole('term')
        .map((t) => t.textContent)
    ).toEqual(['Cadence', 'Angles', 'Design', 'What repeats'])
    const row = within(brand).getByRole('list', {
      name: 'Latest emails from Northwind'
    })
    expect(within(row).getAllByRole('listitem')).toHaveLength(2)
    expect(
      within(brand).getByRole('button', { name: /^Earlier view:/ })
    ).toBeDisabled()
    // Report generation is automatic; no manual spending control is exposed.
    expect(
      screen.queryByRole('region', { name: 'Emails you added' })
    ).not.toBeInTheDocument()
    expect(
      within(brand).queryByRole('button', { name: /(?:Update|Write) report/ })
    ).not.toBeInTheDocument()
    expect(brand).not.toHaveTextContent(
      'Refreshes automatically every 10 days.'
    )
    expect(within(brand).queryByRole('link', { name: /Ask GROS/ })).toBeNull()
  })

  it('says when a brand has no breakdown or no emails yet, never a sample as real', () => {
    const waiting = {
      ...library().tracked[0]!,
      subscriptionId: 's2',
      domain: 'quiet.test',
      label: 'Quiet',
      status: 'requested' as const,
      emails: 0,
      sample: false
    }
    render(
      <InspirationScreen
        view={inspirationView(
          input({
            library: library({
              tracked: [...library().tracked, waiting]
            })
          })
        )}
        timezone="UTC"
      />
    )
    expect(region('Northwind')).toHaveTextContent(
      'Their first report will appear automatically from captured emails.'
    )
    expect(
      within(region('Northwind')).queryByRole('button', {
        name: /(?:Update|Write) report/
      })
    ).not.toBeInTheDocument()
    // No emails yet: nothing to write a report from.
    expect(
      within(region('Quiet')).queryByRole('button', { name: /report/ })
    ).toBeNull()
    const quiet = region('Quiet')
    expect(quiet).toHaveTextContent(
      'Requested: we are subscribing to its emails'
    )
    expect(quiet).not.toHaveTextContent('Sample')
    expect(within(quiet).queryByRole('list')).toBeNull()
  })
})

describe('Email type filter (Competitors)', () => {
  const niche = [
    item('s1', '2026-11-14T10:00:00Z', {
      domain: 'bark.example',
      from: 'Bark Co',
      emailType: 'sale'
    }),
    item('s2', '2026-11-13T10:00:00Z', {
      domain: 'wild.test',
      from: 'Wild Paws',
      emailType: 'sale'
    }),
    item('l1', '2026-11-12T10:00:00Z', {
      domain: 'bark.example',
      from: 'Bark Co',
      emailType: 'new_arrivals'
    }),
    item('o1', '2026-11-11T10:00:00Z', {
      domain: 'wild.test',
      from: 'Wild Paws',
      emailType: 'other'
    }),
    item('u1', '2026-11-10T10:00:00Z', {
      domain: 'wild.test',
      from: 'Wild Paws'
    })
  ]
  const show = (selection: InspirationInput['selection']) =>
    inspirationView(input({ niche, selection }))

  it('reads a type from the address, keeps it in links and drops junk', () => {
    expect(selectionOf({ type: ' SALE ' }).type).toBe('sale')
    expect(selectionOf({ type: 'abandoned_cart' }).type).toBe('abandoned_cart')
    expect(selectionOf({ type: 'not a type!' })).not.toHaveProperty('type')
    expect(
      selectionHref({
        source: 'niche',
        show: 'all',
        brand: null,
        type: 'sale'
      })
    ).toBe('/inspiration?source=niche&type=sale')
  })

  it('lists only emails of the chosen type and the types that exist', () => {
    const all = show({ source: 'niche', show: 'all', brand: null })
    expect(all.types).toEqual([
      { type: 'new_arrivals', name: 'New arrivals', emails: 1 },
      { type: 'sale', name: 'Sale', emails: 2 },
      { type: 'other', name: 'Other', emails: 1 }
    ])
    const sales = show({
      source: 'niche',
      show: 'all',
      brand: null,
      type: 'sale'
    })
    expect(sales.emails.map((e) => e.id)).toEqual(['s1', 's2'])
    expect(sales.total).toBe(2)
    // Brands are those that sent the chosen type.
    expect(sales.brands.map((b) => [b.domain, b.emails])).toEqual([
      ['bark.example', 1],
      ['wild.test', 1]
    ])
  })

  it('narrows the types to the chosen brand and combines both filters', () => {
    const bark = show({
      source: 'niche',
      show: 'all',
      brand: 'bark.example'
    })
    expect(bark.types.map((t) => t.type)).toEqual(['new_arrivals', 'sale'])
    const barkSales = show({
      source: 'niche',
      show: 'all',
      brand: 'bark.example',
      type: 'sale'
    })
    expect(barkSales.emails.map((e) => e.id)).toEqual(['s1'])
  })

  it('names email types for people', () => {
    expect(emailTypeName('abandoned_cart')).toBe('Abandoned cart')
    expect(emailTypeName('winback')).toBe('Win-back')
    expect(emailTypeName('gift_guide')).toBe('Gift guide')
  })

  it('reads only tagged labels', () => {
    expect(
      taggedEmailType({ labels_state: 'tagged', email_type: 'restock' })
    ).toBe('restock')
    expect(
      taggedEmailType({ labels_state: 'untagged', email_type: null })
    ).toBeNull()
    expect(taggedEmailType({})).toBeNull()
  })
})

describe('all Exemplary brands as the default collection', () => {
  it('opens all approved originals without following and preserves the collection in filters', async () => {
    const own = { member: true },
      service = { service: true }
    mocks.createClient.mockResolvedValue(own)
    mocks.createServiceClient.mockReturnValue(service)
    mocks.referenceLibrary.mockResolvedValue(library({ tracked: [] }))
    mocks.readCompetitorSuggestions.mockResolvedValue([])
    mocks.exemplaryEmails.mockResolvedValue([
      item('one', '2026-12-29', { domain: 'first.com', sample: false }),
      item('two', '2026-12-30', { domain: 'second.com', sample: false })
    ])
    const view = await inspirationReadModel(context)
    expect(mocks.exemplaryEmails).toHaveBeenCalledWith(
      own,
      service,
      context.tenantId,
      { originals: expect.any(Function) }
    )
    expect(view.emails.map((e) => e.id)).toEqual(['two', 'one'])
    expect(view.followed).toEqual([])
    expect(view.selection.source).toBe('exemplary')
    expect(selectionHref(view.selection)).toBe('/inspiration')
    expect(view.brands.map((b) => b.domain)).toEqual([
      'first.com',
      'second.com'
    ])
    renderPage(<InspirationScreen view={view} timezone="UTC" />)
    expect(
      screen.getByRole('link', { name: 'All Exemplary brands' })
    ).toHaveAttribute('aria-current', 'true')
    expect(
      screen.getByRole('link', { name: 'Your competitors' })
    ).toHaveAttribute('href', '/inspiration?source=competitors')
  })

  it('shows a source error instead of falling back to the followed brands on an Observer outage', async () => {
    mocks.createClient.mockResolvedValue({})
    mocks.createServiceClient.mockReturnValue({})
    mocks.referenceLibrary.mockResolvedValue(library())
    mocks.readCompetitorSuggestions.mockResolvedValue([])
    mocks.exemplaryEmails.mockRejectedValue(new Error('sheet down'))
    const view = await inspirationReadModel(context)
    expect(view.unread).toContain('exemplary')
    expect(view.emails).toEqual([])
    renderPage(<InspirationScreen view={view} timezone="UTC" />)
    expect(screen.getByText(/The emails could not be read/)).toBeInTheDocument()
  })
})
