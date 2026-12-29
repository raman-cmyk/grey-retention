import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({
  saveBrandSection: vi.fn(async () => ({})),
  redoBrandSection: vi.fn(async () => ({})),
  redoAllBrandSections: vi.fn(async () => ({}))
}))
vi.mock('./photo-actions', () => ({
  setPhotoHidden: vi.fn(async () => ({ message: 'Saved.' }))
}))
vi.mock('./product-actions', () => ({
  setProductChoice: vi.fn(async () => ({ message: 'Saved.' }))
}))
vi.mock('./check-now-action', () => ({
  checkBrandNowAction: vi.fn(async () => ({ message: 'Checking.' }))
}))
vi.mock('@/features/brand-look/actions', () => ({
  saveBrandLogo: vi.fn(async () => ({})),
  saveBrandColors: vi.fn(async () => ({})),
  saveBrandFonts: vi.fn(async () => ({}))
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/brand'
}))
vi.mock('./book-actions', () => ({
  correctBrandBookLine: vi.fn(async () => ({ message: 'Saved.' })),
  correctBrandBookFacts: vi.fn(async () => ({ message: 'Facts saved.' })),
  correctBrandBookDesign: vi.fn(async () => ({})),
  withdrawBrandBookCorrection: vi.fn(async () => ({})),
  retryBrandBookRewrite: vi.fn(async () => ({}))
}))
vi.mock('@/features/brand/actions', () => ({
  brandAction: vi.fn(async () => ({}))
}))
vi.mock('@/features/needs/actions', () => ({ checkNeedsNow: vi.fn() }))
vi.mock('@/features/onboarding/actions', () => ({
  onboardingAction: vi.fn(async () => ({}))
}))

import { brandAction } from '@/features/brand/actions'
import { saveBrandSection } from './actions'
import { setProductChoice } from './product-actions'
import type { BrandPageView } from './page-model'
import { needsOf } from '@/tests/fixtures/needs'
import { FreshnessCard } from './overview'
import { BrandScreen } from './screen'
import { emptyKnown, type Known } from './known'
import { profileViews } from './view'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const brand = {
  brand_name: 'Cedar Lane',
  domain: 'cedarlane.example',
  positioning: 'Quiet layers.',
  voice:
    'Say what it is\nUse U.S. spelling. Write like Mr. Pemberly’s field notes.',
  prohibitions: 'No hype',
  revision: 7
}
const now = Date.parse('2026-11-06T12:00:00Z')
const views = profileViews(
  brand,
  [
    {
      section: 'identity',
      content: { niche: 'Outdoor layers', origin_story: '' },
      locked: ['niche'],
      revision: 2,
      updatedAt: '2026-08-02T08:00:00Z'
    },
    {
      section: 'tone',
      content: { formality: 'Casual' },
      locked: [],
      revision: 1,
      updatedAt: '2026-11-06T08:00:00Z'
    },
    {
      section: 'vocabulary',
      content: {
        preferred: ['layers', 'layers'],
        avoid: ['Sample: words you never use'],
        terms: [{ term: 'Field cut', definition: 'relaxed fit' }],
        signature_phrases: ['Hi {{ first_name }},']
      },
      locked: [],
      revision: 1,
      updatedAt: '2026-11-06T08:00:00Z'
    }
  ],
  now
)

const product = (id: string, title: string, sold90: number) => ({
  id,
  title,
  url: 'https://cedarlane.example/p',
  image: `https://cedarlane.example/${id}.jpg`,
  price: '$89.00',
  sold30: Math.floor(sold90 / 3),
  sold90,
  rank: sold90 ? 1 : null,
  stock: sold90 ? 12 : null,
  newArrival: false,
  hiddenReason: null
})
const known: Known = {
  ...emptyKnown,
  logo: { onLight: 'https://cedarlane.example/logo.png', onDark: null },
  colors: ['#1d3b2f'],
  fonts: [{ family: 'Canela', use: 'Headings' }],
  catalog: { live: true, syncedAt: '2026-11-05T15:00:00Z' },
  products: [
    product('p2', 'Quiet tote', 0),
    product('p1', 'Field jacket', 420),
    product('p3', 'Trail cap', 90)
  ],
  images: {
    product: [{ url: 'https://cedarlane.example/p1.jpg', alt: 'Field jacket' }],
    lifestyle: [{ url: 'https://cedarlane.example/l1.jpg', alt: 'On a trail' }],
    customer: []
  },
  facts: [
    { topic: 'offering', statement: 'Outdoor layers.', source: 'site' },
    { topic: 'promotion', statement: '20% off first order.', source: 'ads' }
  ],
  maxDiscount: 20,
  codes: [{ code: 'WELCOME20', percent: 20, expiresAt: null }]
}

function view(
  over: Partial<Extract<BrandPageView, { state: 'ready' }>> = {}
): BrandPageView {
  return {
    state: 'ready',
    owner: true,
    timezone: 'America/New_York',
    brand: { revision: 7, approvedRevision: 6 },
    views,
    lastUpdated: 'today',
    mismatches: [],
    sectionsUnavailable: false,
    products: [
      {
        id: '00000000-0000-4000-8000-0000000000p1',
        title: 'Field overshirt',
        stock: 4,
        source: 'manual',
        synthetic: false,
        stockCheckedAt: '2026-11-05T15:00:00Z'
      }
    ],
    offers: [
      {
        id: '00000000-0000-4000-8000-0000000000o1',
        label: 'Welcome offer',
        conditions: 'First order only',
        kind: 'discount',
        depthPercent: 15,
        endsAt: '2026-12-31T12:00:00Z'
      }
    ],
    history: [
      {
        id: 'e1',
        revision: 6,
        action: 'owner_approved',
        at: '2026-11-01T15:00:00Z'
      }
    ],
    known,
    freshness: null,
    book: null,
    rewrite: null,
    canRedo: false,
    name: 'Cedar Lane',
    domain: 'cedarlane.example',
    ...over
  }
}

const card = (name: string) => screen.getByRole('region', { name })
const formOf = (el: HTMLElement) =>
  Object.fromEntries(
    new FormData(el.closest('form')!) as unknown as [string, string][]
  )

describe('BrandScreen', () => {
  it('is a main page that shows the brand, with no boxes to open (UI-BRAND-4)', () => {
    render(<BrandScreen view={view()} />)
    expect(
      screen.getByRole('heading', { name: 'Brand', level: 1 })
    ).toBeVisible()
    const menu = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(menu.getByRole('link', { name: 'Brand' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    const brand = card('Your brand')
    expect(brand).toHaveTextContent('Cedar Lanecedarlane.example')
    expect(
      within(brand).getByRole('link', { name: 'Edit: Your brand' })
    ).toHaveAttribute('href', '/brand/about?edit=identity#identity')
    expect(within(brand).getByAltText('Logo')).toHaveAttribute(
      'src',
      'https://cedarlane.example/logo.png'
    )
    // The owner's removals: no version, book, assets, checklist or upload boxes.
    for (const name of [
      'Brand version',
      'Brand book',
      'Brand assets',
      'Brand data',
      'Design preferences',
      'Brand guidelines'
    ])
      expect(screen.queryByRole('region', { name })).toBeNull()
    expect(screen.queryByText(/Example emails/)).toBeNull()
  })

  it('says everything GROS found, in groups, on About the brand', () => {
    render(<BrandScreen part="about" view={view()} />)
    const knows = card('What GROS knows')
    expect(knows).toHaveTextContent('What you sellOutdoor layers. · Website')
    expect(knows).toHaveTextContent('Offers seen20% off first order. · Ads')
    // A group with nothing in it is left out.
    expect(knows).not.toHaveTextContent('Founder')
  })

  it('shows the brand at a glance on Overview, each line a way in', () => {
    render(<BrandScreen view={view()} />)
    const glance = card('At a glance')
    expect(
      within(glance)
        .getAllByRole('link')
        .map((l) => [l.getAttribute('aria-label'), l.getAttribute('href')])
    ).toEqual([
      ['Open: Voice', '/brand/voice'],
      ['Open: Look', '/brand/look'],
      ['Open: Products', '/brand/products'],
      ['Open: Photos', '/brand/photos'],
      ['Open: Offers', '/brand/offers']
    ])
    expect(glance).toHaveTextContent('3 products')
    expect(glance).toHaveTextContent('2 photos')
    // His list (28 Dec): no sample email, no Kept up to date.
    for (const name of ['Sample email', 'Kept up to date'])
      expect(screen.queryByRole('region', { name })).toBeNull()
  })

  it('says which parts could not be read, never that nothing was found', () => {
    render(
      <BrandScreen
        view={view({ known: { ...known, unread: ['products', 'photos'] } })}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Some of your brand could not be read just now (products, photos).'
    )
  })

  it('asks the owner to approve exactly the version shown', async () => {
    vi.mocked(brandAction).mockResolvedValueOnce({
      message: 'Brand version approved.'
    })
    render(<BrandScreen view={view()} />)
    const version = card('Needs you')
    expect(version).toHaveTextContent(
      'Approve your brandGROS writes only from a brand you approved. New emails wait until then.'
    )
    const approve = within(version).getByRole('button', {
      name: 'Approve brand'
    })
    expect(formOf(approve)).toEqual({ kind: 'approve', revision: '7' })
    await userEvent.click(approve)
    expect(vi.mocked(brandAction).mock.calls[0]![1].get('revision')).toBe('7')
    expect(
      await within(version).findByText('Brand version approved.')
    ).toBeVisible()
    // The Brand book's link lands on it.
    expect(version).toContainElement(document.getElementById('version'))
  })

  it('shows nothing about approval once the version is approved, or before a brand', () => {
    render(
      <BrandScreen
        view={view({ brand: { revision: 7, approvedRevision: 7 } })}
      />
    )
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    cleanup()
    render(<BrandScreen view={view({ brand: null })} />)
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
  })

  it('warns when the profile looks like another brand', () => {
    const mismatches = [
      { source: 'klaviyo' as const, message: 'Klaviyo is Juniper Supply.' }
    ]
    render(<BrandScreen view={view({ mismatches })} />)
    const check = card('Needs you')
    expect(check).toHaveTextContent('Klaviyo is Juniper Supply.')
    expect(
      within(check).getByRole('link', { name: 'Check Klaviyo' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    cleanup()
    render(<BrandScreen view={view({ mismatches, owner: false })} />)
    expect(card('Needs you')).toHaveTextContent(
      'Klaviyo is Juniper Supply. Ask the workspace owner to check.'
    )
    expect(within(card('Needs you')).queryByRole('link')).toBeNull()
  })

  it('puts what GROS needs on Overview, with a dot in the menu on its part', () => {
    const approved = view({ brand: { revision: 7, approvedRevision: 7 } })
    const needs = needsOf({
      claude: { state: 'none' },
      offerLimit: { percent: null }
    })
    render(<BrandScreen view={approved} needs={needs} needsRole="owner" />)
    // The whole list is on this page, once (UI-BRAND-7, UI-BRAND-8).
    expect(card('Ready now')).toHaveTextContent('of 15 ready')
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    expect(document.getElementById('needs')).toContainElement(card('Ready now'))
    const menu = within(screen.getByRole('navigation', { name: 'Brand' }))
    expect(
      within(menu.getByRole('link', { name: /Offers/ })).getByRole('img', {
        name: 'Needs you'
      })
    ).toBeInTheDocument()
    expect(
      within(menu.getByRole('link', { name: /Voice/ })).queryByRole('img')
    ).toBeNull()
  })

  it('shows every section with its fields, locks and update time', () => {
    render(
      <>
        <BrandScreen part="about" view={view()} />
        <BrandScreen part="voice" view={view()} />
      </>
    )
    for (const title of [
      'Brand identity',
      'Products',
      'Tone of voice',
      'Vocabulary',
      'Sample copy',
      'Audience'
    ])
      expect(card(title)).toBeInTheDocument()
    const identity = card('Brand identity')
    expect(within(identity).getByText('Outdoor layers')).toBeVisible()
    expect(within(identity).getByText('Quiet layers.')).toBeVisible()
    // An empty note is left out; how AI works is not explained here.
    expect(identity).not.toHaveTextContent(/Origin story|Not set yet|reads/)
    // What the agents read comes first; the notes are closed below.
    const notes = card('Vocabulary').closest('details')!
    expect(notes).not.toHaveAttribute('open')
    expect(notes).toContainElement(card('Audience'))
    expect(card('Tone of voice').closest('details')).toBeNull()
    // Rules line by line, exactly as written.
    expect(
      within(card('Tone of voice')).getByText(
        'Use U.S. spelling. Write like Mr. Pemberly’s field notes.'
      )
    ).toBeVisible()
    const vocabulary = card('Vocabulary')
    expect(vocabulary).toHaveTextContent('Has sample text (not real AI)')
    expect(within(vocabulary).getAllByText('layers')).toHaveLength(2)
    expect(
      within(vocabulary).getByText('“Hi {{ first_name }},”')
    ).toBeInTheDocument()
    expect(
      within(vocabulary).getByText('Field cut — relaxed fit')
    ).toBeInTheDocument()
    // The Tone card is the old Copy & Voice address's anchor.
    expect(document.getElementById('tone')).toContainElement(
      card('Tone of voice')
    )
  })

  it('lists the catalog on the Products section, or says it comes from Klaviyo', () => {
    render(<BrandScreen part="voice" view={view()} />)
    expect(
      within(card('Products')).getByText('Field overshirt')
    ).toBeInTheDocument()
    cleanup()
    render(<BrandScreen part="voice" view={view({ products: [] })} />)
    const products = card('Products')
    expect(within(products).getByText('No products yet')).toBeInTheDocument()
    expect(
      within(products).getByRole('link', { name: 'Products', hidden: true })
    ).toHaveAttribute('href', '/brand/products')
    expect(products).not.toHaveTextContent(/Shopify/)
  })

  it('edits a section inline: facts with the brand revision, locks for notes', async () => {
    render(<BrandScreen part="about" view={view()} />)
    const identity = card('Brand identity')
    await userEvent.click(
      within(identity).getByRole('button', { name: 'Edit Brand identity' })
    )
    const name = within(identity).getByLabelText('Brand name')
    expect(name).toHaveValue('Cedar Lane')
    expect(name).toHaveFocus()
    expect(within(identity).getByLabelText('Positioning')).toHaveValue(
      'Quiet layers.'
    )
    // The writer is off: nothing to lock, and what was locked stays so.
    expect(within(identity).queryByRole('checkbox')).toBeNull()
    expect(new FormData(name.closest('form')!).getAll('lock')).toEqual([
      'niche'
    ])
    // The notes are closed, and still saved with the form.
    const niche = within(identity).getByLabelText('Niche')
    expect(niche.closest('details')).not.toHaveAttribute('open')
    const form = formOf(name)
    expect(form.brand_revision).toBe('7')
    expect(form.revision).toBe('2')
    expect(form.section).toBe('identity')
    expect(form.niche).toBe('Outdoor layers')
    await userEvent.click(
      within(identity).getByRole('button', { name: 'Cancel' })
    )
    expect(within(identity).queryByLabelText('Brand name')).toBeNull()
    expect(
      within(identity).getByRole('button', { name: 'Edit Brand identity' })
    ).toHaveFocus()
  })

  it('closes the editor after a save and shows the answer in the card', async () => {
    vi.mocked(saveBrandSection).mockResolvedValueOnce({ message: 'Saved.' })
    render(<BrandScreen part="voice" view={view()} />)
    await userEvent.click(
      screen.getByText('Notes for your team', { selector: 'summary' })
    )
    const audience = card('Audience')
    await userEvent.click(
      within(audience).getByRole('button', { name: 'Edit Audience' })
    )
    await userEvent.click(
      within(audience).getByRole('button', { name: 'Save audience' })
    )
    expect(await within(audience).findByText('Saved.')).toBeVisible()
    expect(within(audience).queryByLabelText('Age range')).toBeNull()
  })

  it('keeps the editor open with the error when a save is refused', async () => {
    vi.mocked(saveBrandSection).mockResolvedValueOnce({
      error: 'Brand name: at least 2 characters.'
    })
    render(<BrandScreen part="about" view={view()} />)
    const identity = card('Brand identity')
    await userEvent.click(
      within(identity).getByRole('button', { name: 'Edit Brand identity' })
    )
    await userEvent.clear(within(identity).getByLabelText('Brand name'))
    await userEvent.type(within(identity).getByLabelText('Brand name'), 'C')
    await userEvent.click(
      within(identity).getByRole('button', { name: 'Save brand identity' })
    )
    expect(
      await within(identity).findByText('Brand name: at least 2 characters.')
    ).toBeVisible()
    expect(within(identity).getByLabelText('Brand name')).toHaveValue('C')
  })

  it('opens the card he came to edit', () => {
    render(<BrandScreen part="voice" view={view()} editSection="tone" />)
    expect(within(card('Tone of voice')).getByLabelText('Do')).toBeVisible()
    // Brand identity is on About the brand, not here.
    expect(screen.queryByRole('region', { name: 'Brand identity' })).toBeNull()
    cleanup()
    render(
      <BrandScreen
        part="voice"
        view={view({ owner: false })}

        editSection="tone"
      />
    )
    expect(within(card('Tone of voice')).queryByLabelText('Do')).toBeNull()
  })

  it('offers Redo with AI and locks only where the writer is on', async () => {
    render(<BrandScreen part="voice" view={view()} />)
    expect(screen.queryByRole('button', { name: /Redo with AI/ })).toBeNull()
    cleanup()
    render(
      <>
        <BrandScreen part="voice" view={view({ canRedo: true })} />
        <BrandScreen part="about" view={view({ canRedo: true })} />
      </>
    )
    const redo = within(card('Tone of voice')).getByRole('button', {
      name: 'Redo with AI: Tone of voice'
    })
    expect(formOf(redo)).toEqual({ section: 'tone', revision: '1' })
    const identity = card('Brand identity')
    await userEvent.click(
      within(identity).getByRole('button', { name: 'Edit Brand identity' })
    )
    expect(
      within(identity).getByLabelText(/AI won’t change niche/)
    ).toBeChecked()
    expect(
      within(identity).queryByLabelText(/AI won’t change brand name/)
    ).toBeNull()
  })

  it('says when the products came from the connected Shopify store', () => {
    const synced = (live: boolean) =>
      view({
        known: { ...known, catalog: { ...known.catalog!, live, store: true } }
      })
    render(<BrandScreen part="products" view={synced(true)} />)
    expect(card('Winning products')).toHaveTextContent('Synced from Shopify')
    cleanup()
    render(<BrandScreen part="products" view={synced(false)} />)
    expect(card('Winning products')).toHaveTextContent('Sample catalog')
  })

  it('lets the owner push a product first or hide it, and take either back (UI-BRAND-9)', async () => {
    const products = [
      { ...product('p1', 'Field jacket', 420) },
      { ...product('p3', 'Trail cap', 0), rank: null, pushedFirst: true },
      { ...product('p2', 'Quiet tote', 90), hiddenReason: 'owner_hidden' },
      { ...product('p4', 'Bare mug', 0), image: null, hiddenReason: 'no_image' }
    ]
    render(
      <BrandScreen
        part="products"
        view={view({ known: { ...known, products } })}
      />
    )
    const rows = within(
      screen.getByRole('table', { name: 'Winning products' })
    ).getAllByRole('row')
    // What he pushed leads, whatever it sold.
    expect(rows.slice(1).map((r) => r.textContent)).toEqual([
      'Trail capPushed first by you$89.0000UnknownUndo firstHide',
      'Field jacketBest seller 1$89.0014042012Push firstHide',
      'Quiet toteBest seller 1 · Hidden by you$89.00309012Show again'
    ])
    // A product emails cannot show is not offered first place.
    const bare = screen.getByRole('row', { name: /Bare mug/ })
    expect(bare).toHaveTextContent('Not in emails: no photo')
    expect(
      within(bare).queryByRole('button', { name: /Push first/ })
    ).toBeNull()
    const push = screen.getByRole('button', {
      name: 'Push first: Field jacket'
    })
    expect(formOf(push)).toEqual({ product: 'p1', choice: 'first' })
    expect(
      formOf(screen.getByRole('button', { name: 'Show again: Quiet tote' }))
    ).toEqual({ product: 'p2', choice: 'none' })
    await userEvent.click(push)
    expect(setProductChoice).toHaveBeenCalledTimes(1)
  })

  it('lets the owner hide a lifestyle or customer photo and show it again (UI-BRAND-11)', () => {
    const images = {
      ...known.images,
      lifestyle: [
        { url: 'https://cedarlane.example/l1.jpg', alt: 'On a trail' },
        { url: 'https://cedarlane.example/l2.jpg', alt: null, hidden: true }
      ],
      customer: [{ url: 'https://cedarlane.example/c1.jpg', alt: 'Jacket' }]
    }
    const shown = view({ known: { ...known, images } })
    render(<BrandScreen part="photos" view={shown} />)
    expect(
      formOf(screen.getByRole('button', { name: 'Hide: On a trail' }))
    ).toEqual({ url: 'https://cedarlane.example/l1.jpg', hide: 'yes' })
    expect(
      formOf(screen.getByRole('button', { name: 'Show again: photo' }))
    ).toEqual({ url: 'https://cedarlane.example/l2.jpg', hide: 'no' })
    expect(screen.getByRole('button', { name: 'Hide: Jacket' })).toBeVisible()
    expect(card('Lifestyle photos')).toHaveTextContent('HiddenShow again')
    // A product's own picture is hidden with its product, on Products.
    expect(
      within(card('Product photos')).queryByRole('button', { name: /^Hide/ })
    ).toBeNull()
    cleanup()
    // Anyone else sees what is hidden, and changes nothing.
    render(<BrandScreen part="photos" view={{ ...shown, owner: false }} />)
    expect(card('Lifestyle photos')).toHaveTextContent('Hidden')
    expect(
      screen.queryByRole('button', { name: /^(Hide|Show again)/ })
    ).toBeNull()
  })

  it('shows the Klaviyo catalog with units sold, winners first, and no form', () => {
    render(<BrandScreen part="products" view={view({ owner: false })} />)
    const winners = card('Winning products')
    expect(winners).toHaveTextContent('Synced from Klaviyo')
    const rows = within(
      within(winners).getByRole('table', { name: 'Winning products' })
    ).getAllByRole('row')
    expect(rows.map((r) => r.textContent)).toEqual([
      'PictureProductPriceSold, 30 daysSold, 90 daysIn stock',
      'Field jacketBest seller 1$89.0014042012',
      'Trail capBest seller 1$89.00309012'
    ])
    expect(card('No sales in 90 days')).toHaveTextContent(
      /Quiet tote.\$89\.0000Unknown/
    )
    for (const part of [winners, card('No sales in 90 days')]) {
      expect(within(part).queryByRole('button')).toBeNull()
      expect(within(part).queryByRole('textbox')).toBeNull()
    }
    cleanup()
    render(
      <BrandScreen
        part="products"
        view={view({ known: { ...known, catalog: null, products: [] } })}
      />
    )
    expect(card('Winning products')).toHaveTextContent(
      'No products yet. They come from Klaviyo by themselves once it is connected: you never add one here.'
    )
  })

  it('PHOTO-TAG-001: shows what GROS saw in the photos and which kinds are missing', () => {
    render(
      <BrandScreen
        part="photos"
        view={view({
          known: {
            ...known,
            photoCheck: {
              tagged: 4,
              waiting: 2,
              failed: 0,
              withText: 1,
              counts: [
                { kind: 'packshot', count: 3 },
                { kind: 'infographic', count: 1 }
              ],
              missing: [
                {
                  need: 'Lifestyle photos with people',
                  have: 0,
                  want: 3,
                  why: 'Many hero sections are built around people.'
                }
              ]
            }
          }
        })}
      />
    )
    const check = card('Photo check')
    expect(check).toHaveTextContent('4 checked · 2 waiting')
    expect(check).toHaveTextContent('3 clean product shot')
    expect(check).toHaveTextContent('1 photo has words or badges on it')
    expect(check).toHaveTextContent('Lifestyle photos with people · 0 of 3')
    cleanup()
    render(
      <BrandScreen
        part="photos"
        view={view({
          known: {
            ...known,
            photoCheck: {
              tagged: 0,
              waiting: 5,
              failed: 0,
              withText: 0,
              counts: [],
              missing: []
            }
          }
        })}
      />
    )
    expect(card('Photo check')).toHaveTextContent(
      'GROS is looking at your photos one by one.'
    )
  })

  it('shows every image by kind, and says cut-outs are not made yet', () => {
    render(<BrandScreen part="photos" view={view()} />)
    expect(
      within(card('Product photos')).getByAltText('Field jacket')
    ).toHaveAttribute('src', 'https://cedarlane.example/p1.jpg')
    expect(card('Lifestyle photos')).toHaveTextContent('1 image')
    expect(card('Customer photos')).toHaveTextContent(
      'No photos from customer reviews found yet.'
    )
    expect(card('Cut-outs')).toHaveTextContent(
      'No cut-outs yet. GROS cuts each product out of its photo by itself'
    )
    cleanup()
    // IMG-CUT-001: the cut-outs made, and how many photos still wait.
    render(
      <BrandScreen
        part="photos"
        view={view({
          known: {
            ...known,
            cutouts: {
              images: [
                {
                  url: 'https://db.test/cut/1.png?token=t',
                  alt: 'Field jacket'
                }
              ],
              waiting: 3,
              failed: 1
            }
          }
        })}
      />
    )
    const cut = card('Cut-outs')
    expect(cut).toHaveTextContent(
      '1 image · 3 waiting · 1 with no product to cut out'
    )
    expect(within(cut).getByAltText('Field jacket')).toHaveAttribute(
      'src',
      'https://db.test/cut/1.png?token=t'
    )
    cleanup()
    render(
      <BrandScreen
        part="photos"
        view={view({
          known: { ...known, cutouts: { images: [], waiting: 2, failed: 0 } }
        })}
      />
    )
    expect(card('Cut-outs')).toHaveTextContent(
      'GROS is cutting your products out of their photos.'
    )
    expect(
      screen.getByRole('link', { name: 'Your own uploads' })
    ).toHaveAttribute('href', '/brand/assets')
  })

  it('shows imported originals on the Images tab', () => {
    render(
      <BrandScreen
        part="photos"
        view={view({
          known: {
            ...known,
            images: {
              ...known.images,
              own: [
                {
                  url: 'https://storage.example/signed/detail.png',
                  alt: 'Detail.png'
                }
              ]
            }
          }
        })}
      />
    )
    expect(
      within(card('Your images')).getByAltText('Detail.png')
    ).toHaveAttribute('src', 'https://storage.example/signed/detail.png')
    expect(screen.getByRole('button', { name: 'Add images' })).toBeVisible()
  })

  it('shows the look, each part with its own way to change it', async () => {
    const fontChoice = {
      families: ['Canela', 'Inter'],
      heading: null,
      body: null
    }
    render(
      <BrandScreen
        part="look"
        view={view({ known: { ...known, colorsRevision: 3, fontChoice } })}

        extraLook={<p>Footer here</p>}
      />
    )
    const look = card('Logo, colors and fonts')
    expect(look).toHaveTextContent('#1D3B2F')
    expect(look).toHaveTextContent('Canela · Headings')
    expect(look).toHaveTextContent('No logo yet')
    // The footer has its own part in the menu (his list, 28 Dec).
    expect(screen.queryByText('Footer here')).toBeNull()
    expect(
      within(look).getByLabelText('Change logo for light backgrounds')
    ).toBeEnabled()
    expect(
      within(look).getByLabelText('Add logo for dark backgrounds')
    ).toBeEnabled()
    // Nothing to fill in is open until he asks.
    expect(within(look).queryByRole('textbox')).toBeNull()
    await userEvent.click(
      within(look).getByRole('button', { name: 'Edit colors' })
    )
    const color = within(look).getByRole('textbox', { name: 'Color 1' })
    expect(formOf(color)).toEqual({ color: '#1D3B2F', revision: '3' })
    expect(
      within(look).getByRole('button', { name: 'Edit fonts' })
    ).toBeVisible()
  })

  it('shows the offers GROS knows, with the add form closed', () => {
    render(<BrandScreen part="offers" view={view()} />)
    const offers = card('Offers GROS found')
    expect(offers).toHaveTextContent('Biggest discount20% off.')
    expect(offers).toHaveTextContent('WELCOME2020% offNo end date')
    const inventory = within(offers).getByRole('table')
    expect(inventory).toHaveTextContent('20% off first order.')
    expect(inventory).toHaveTextContent('Ads')
    expect(offers).toHaveTextContent(
      'Welcome offer' + 'Discount · Up to 15% off · Until Dec 31, 2026'
    )
    const add = within(offers).getByText('Add an offer').closest('details')!
    expect(add).not.toHaveAttribute('open')
    expect(
      formOf(
        within(add).getByRole('button', { name: 'Save offer', hidden: true })
      )
    ).toMatchObject({
      kind: 'offer',
      offer_kind: 'evergreen',
      depth_percent: '0',
      conditions: ''
    })
  })

  it('gives the footer its own part, and the tone a Do and a Don’t side', () => {
    render(
      <>
        <BrandScreen
          part="footer"
          view={view()}
          extraLook={<p>Footer here</p>}
        />
        <BrandScreen part="voice" view={view()} />
      </>
    )
    expect(screen.getByText('Footer here')).toBeVisible()
    expect(
      screen.queryByRole('region', { name: 'Logo, colors and fonts' })
    ).toBeNull()
    const tone = within(card('Tone of voice'))
    expect(tone.getByRole('list', { name: 'Traits' })).toHaveTextContent(
      'Formality Casual'
    )
    expect(tone.getByText('Do').parentElement).toHaveTextContent(
      'Say what it is'
    )
    expect(tone.getByText('Don’t').parentElement).toHaveTextContent('No hype')
  })

  it('keeps the menu beside every part, and shows one part at a time', () => {
    render(<BrandScreen part="products" view={view()} />)
    const menu = within(screen.getByRole('navigation', { name: 'Brand' }))
    expect(
      menu.getAllByRole('link').map((l) => l.getAttribute('href'))
    ).toEqual([
      '/brand',
      '/brand/about',
      '/brand/voice',
      '/brand/rules',
      '/brand/look',
      '/brand/footer',
      '/brand/products',
      '/brand/photos',
      '/brand/offers',
      '/brand/angles'
    ])
    expect(menu.getByRole('link', { name: 'Products' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(menu.getByRole('link', { name: 'Overview' })).not.toHaveAttribute(
      'aria-current'
    )
    expect(
      screen.getByRole('heading', { name: 'Products', level: 2 })
    ).toBeVisible()
    // Only this part is on the page.
    expect(card('Winning products')).toBeInTheDocument()
    for (const name of ['Your brand', 'Offers GROS found', 'At a glance'])
      expect(screen.queryByRole('region', { name })).toBeNull()
  })

  it('keeps owner corrections restricted while members can add images', () => {
    const staff = view({ owner: false, mismatches: [] })
    render(
      <>
        <BrandScreen view={staff} />
        <BrandScreen part="about" view={staff} />
        <BrandScreen part="look" view={staff} />
        <BrandScreen part="offers" view={staff} />
      </>
    )
    expect(screen.queryByText('Add an offer')).toBeNull()
    expect(
      screen.queryByRole('link', { name: /^(Edit|Change)(:| )/ })
    ).toBeNull()
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull()
    expect(
      document.querySelector('input[type=file]:not([multiple])')
    ).toBeNull()
    // What stops emails shows on every part.
    for (const needs of screen.getAllByRole('region', { name: 'Needs you' }))
      expect(needs).toHaveTextContent(
        'Only the workspace owner can approve the brand.'
      )
    expect(card('Brand identity')).toHaveTextContent('Cedar Lane')
    cleanup()
    render(<BrandScreen part="photos" view={staff} />)
    expect(
      screen.getByRole('button', { name: 'Add images' })
    ).toBeInTheDocument()
  })

  it('says plainly when the brand cannot be read', () => {
    render(
      <BrandScreen
        view={{ state: 'error', owner: true, reason: 'We could not read it.' }}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Brand did not openWe could not read it.'
    )
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/brand'
    )
  })
})

describe('FreshnessCard (BRAND-FRESH-001)', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  const freshness = {
    sources: [
      {
        key: 'catalog' as const,
        label: 'Products (Klaviyo)',
        every: 'week' as const,
        state: 'checked' as const,
        at: '2026-12-08T09:00:00Z'
      },
      {
        key: 'site' as const,
        label: 'Website',
        every: 'week' as const,
        state: 'checking' as const,
        at: '2026-12-01T12:00:00Z'
      },
      {
        key: 'history' as const,
        label: 'Past emails (Klaviyo)',
        every: 'week' as const,
        state: 'failed' as const,
        at: '2026-12-07T12:00:00Z'
      },
      {
        key: 'ads' as const,
        label: 'Ads',
        every: 'week' as const,
        state: 'never' as const
      }
    ],
    change: {
      at: '2026-12-08T09:05:00Z',
      lines: ['2 new products (12 now)', 'New best seller: Trail cap']
    }
  }

  it('says when each source was read and what changed, with Refresh brand for the owner', async () => {
    const { checkBrandNowAction } = await import('./check-now-action')
    render(
      <FreshnessCard freshness={freshness} owner timezone="UTC" now={now} />
    )
    expect(screen.getByText('Read again every week')).toBeInTheDocument()
    expect(screen.queryByText(/products every day/)).toBeNull()
    expect(screen.getByText('Checked 3 hours ago')).toBeInTheDocument()
    expect(
      screen.getByText('Checking now. Last checked 1 week ago.')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Could not read it 1 day ago. It is read again next week.'
      )
    ).toBeInTheDocument()
    expect(screen.getByText('Not read yet')).toBeInTheDocument()
    // Ads never read: the owner is pointed to connecting Meta.
    expect(
      screen.getByRole('link', { name: 'Connect your Meta ad account' })
    ).toHaveAttribute('href', '/settings?section=connections#meta-ads')
    expect(screen.getByText('New best seller: Trail cap')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Refresh brand' }))
    expect(vi.mocked(checkBrandNowAction)).toHaveBeenCalled()
    expect(await screen.findByText('Checking.')).toBeInTheDocument()
  })

  it('has no Refresh brand for staff, and says when it could not be read', () => {
    const { rerender } = render(
      <FreshnessCard
        freshness={{ ...freshness, change: null }}
        owner={false}
        timezone="UTC"
        now={now}
      />
    )
    expect(screen.queryByRole('button', { name: 'Refresh brand' })).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText(/Latest change/)).toBeNull()
    rerender(<FreshnessCard freshness={null} owner timezone="UTC" now={now} />)
    expect(
      screen.getByText(/could not read when your brand/)
    ).toBeInTheDocument()
  })
})
