import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({
  saveBrandSection: vi.fn(async () => ({})),
  redoBrandSection: vi.fn(async () => ({})),
  redoAllBrandSections: vi.fn(async () => ({}))
}))
vi.mock('./check-now-action', () => ({
  checkBrandNowAction: vi.fn(async () => ({ message: 'Checking.' }))
}))
vi.mock('@/features/brand/actions', () => ({
  brandAction: vi.fn(async () => ({}))
}))
vi.mock('@/features/onboarding/actions', () => ({
  onboardingAction: vi.fn(async () => ({}))
}))

import { brandAction } from '@/features/brand/actions'
import { saveBrandSection } from './actions'
import type { BrandPageView } from './page-model'
import { BrandScreen, FreshnessCard } from './screen'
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
    expect(brand).toHaveTextContent('Products3Sold in 90 days2Images2')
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

  it('says everything GROS found, in groups, and what is still missing', () => {
    render(<BrandScreen view={view()} />)
    const knows = card('What GROS knows')
    expect(knows).toHaveTextContent('What you sellOutdoor layers. · Website')
    expect(knows).toHaveTextContent('Offers seen20% off first order. · Ads')
    expect(knows).toHaveTextContent('FounderNothing found yet.')
    const best = card('Best sellers')
    expect(best).toHaveTextContent('Field jacket420 soldTrail cap90 sold')
    expect(best).not.toHaveTextContent('Quiet tote')
    expect(
      within(best).getByRole('link', { name: 'All products' })
    ).toHaveAttribute('href', '/brand?tab=products')
    expect(
      within(card('Images')).getByRole('link', { name: 'All 2 images' })
    ).toHaveAttribute('href', '/brand?tab=images')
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
    const version = card('Approve your brand')
    expect(version).toHaveTextContent(
      'Your brand details changed. Drafts and planning wait until you approve version 7.'
    )
    const approve = within(version).getByRole('button', {
      name: 'Approve brand v7'
    })
    expect(formOf(approve)).toEqual({ kind: 'approve', revision: '7' })
    await userEvent.click(approve)
    expect(vi.mocked(brandAction).mock.calls[0]![1].get('revision')).toBe('7')
    expect(
      await within(version).findByText('Brand version approved.')
    ).toBeVisible()
    // The Brand book's link lands on it.
    expect(document.getElementById('version')).toContainElement(version)
  })

  it('shows nothing about approval once the version is approved, or before a brand', () => {
    render(
      <BrandScreen
        view={view({ brand: { revision: 7, approvedRevision: 7 } })}
      />
    )
    expect(
      screen.queryByRole('region', { name: 'Approve your brand' })
    ).toBeNull()
    cleanup()
    render(<BrandScreen view={view({ brand: null })} />)
    expect(
      screen.queryByRole('region', { name: 'Approve your brand' })
    ).toBeNull()
  })

  it('warns when the profile looks like another brand', () => {
    const mismatches = [
      { source: 'klaviyo' as const, message: 'Klaviyo is Juniper Supply.' }
    ]
    render(<BrandScreen view={view({ mismatches })} />)
    const check = card('Check your brand')
    expect(check).toHaveTextContent('Klaviyo is Juniper Supply.')
    expect(
      within(check).getByRole('link', { name: 'Check Klaviyo' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    cleanup()
    render(<BrandScreen view={view({ mismatches, owner: false })} />)
    expect(card('Check your brand')).toHaveTextContent(
      'Ask the workspace owner to check the brand identity.'
    )
    cleanup()
    render(<BrandScreen view={view()} tab="profile" />)
    expect(
      screen.queryByRole('region', { name: 'Check your brand' })
    ).toBeNull()
  })

  it('shows every section with its fields, locks and update time', () => {
    render(<BrandScreen view={view()} tab="profile" />)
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
    expect(identity).toHaveTextContent('Updated 96 days ago')
    expect(within(identity).getByText('Outdoor layers')).toBeVisible()
    // Brand facts come from the saved brand, marked as what GROS reads.
    expect(within(identity).getByText('Quiet layers.')).toBeVisible()
    expect(within(identity).getAllByText(/GROS reads this/)).toHaveLength(3)
    expect(within(identity).getByText(/Kept when redone/)).toBeVisible()
    expect(within(identity).getAllByText('Not set yet').length).toBeGreaterThan(
      0
    )
    // Rules line by line, exactly as written.
    expect(
      within(card('Tone of voice')).getByText(
        'Use U.S. spelling. Write like Mr. Pemberly’s field notes.'
      )
    ).toBeVisible()
    const vocabulary = card('Vocabulary')
    expect(vocabulary).toHaveTextContent('Has sample text (not real AI)')
    expect(within(vocabulary).getAllByText('layers')).toHaveLength(2)
    expect(within(vocabulary).getByText('“Hi {{ first_name }},”')).toBeVisible()
    expect(
      within(vocabulary).getByText('Field cut — relaxed fit')
    ).toBeVisible()
    // The Tone card is the old Copy & Voice address's anchor.
    expect(document.getElementById('tone')).toContainElement(
      card('Tone of voice')
    )
  })

  it('lists the catalog on the Products section, or says it comes from Klaviyo', () => {
    render(<BrandScreen view={view()} tab="profile" />)
    expect(within(card('Products')).getByText('Field overshirt')).toBeVisible()
    cleanup()
    render(<BrandScreen view={view({ products: [] })} tab="profile" />)
    const products = card('Products')
    expect(within(products).getByText('No products yet')).toBeVisible()
    expect(
      within(products).getByRole('link', { name: 'Products' })
    ).toHaveAttribute('href', '/brand?tab=products')
    expect(products).not.toHaveTextContent(/Shopify/)
  })

  it('edits a section inline: facts with the brand revision, locks for notes', async () => {
    render(<BrandScreen view={view()} tab="profile" />)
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
    expect(
      within(identity).getByRole('checkbox', { name: /AI won’t change niche/ })
    ).toBeChecked()
    expect(
      within(identity).queryByRole('checkbox', {
        name: /AI won’t change brand name/
      })
    ).toBeNull()
    expect(identity).toHaveTextContent(
      /campaigns not sent yet go back to draft/
    )
    const form = formOf(name)
    expect(form.brand_revision).toBe('7')
    expect(form.revision).toBe('2')
    expect(form.section).toBe('identity')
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
    render(<BrandScreen view={view()} tab="profile" />)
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
    render(<BrandScreen view={view()} tab="profile" />)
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

  it('offers Redo with AI per section', () => {
    render(<BrandScreen view={view()} tab="profile" />)
    const redo = within(card('Tone of voice')).getByRole('button', {
      name: 'Redo with AI: Tone of voice'
    })
    expect(formOf(redo)).toEqual({ section: 'tone', revision: '1' })
    expect(card('Changes')).toHaveTextContent('Version 6Approved by the owner')
  })

  it('says when the products came from the connected Shopify store', () => {
    const synced = (live: boolean) =>
      view({
        known: { ...known, catalog: { ...known.catalog!, live, store: true } }
      })
    render(<BrandScreen view={synced(true)} tab="products" />)
    expect(card('Winning products')).toHaveTextContent('Synced from Shopify')
    cleanup()
    render(<BrandScreen view={synced(false)} tab="products" />)
    expect(card('Winning products')).toHaveTextContent('Sample catalog')
  })

  it('shows the Klaviyo catalog with units sold, winners first, and no form', () => {
    render(<BrandScreen view={view()} tab="products" />)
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
    expect(screen.queryByRole('button', { name: /stock|product/i })).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    cleanup()
    render(
      <BrandScreen
        view={view({ known: { ...known, catalog: null, products: [] } })}
        tab="products"
      />
    )
    expect(card('Winning products')).toHaveTextContent(
      'No products yet. They come from Klaviyo by themselves once it is connected: you never add one here.'
    )
  })

  it('PHOTO-TAG-001: shows what GROS saw in the photos and which kinds are missing', () => {
    render(
      <BrandScreen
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
        tab="images"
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
        tab="images"
      />
    )
    expect(card('Photo check')).toHaveTextContent(
      'GROS is looking at your photos one by one.'
    )
  })

  it('shows every image by kind, and says cut-outs are not made yet', () => {
    render(<BrandScreen view={view()} tab="images" />)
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
        tab="images"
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
        view={view({
          known: { ...known, cutouts: { images: [], waiting: 2, failed: 0 } }
        })}
        tab="images"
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
        tab="images"
      />
    )
    expect(
      within(card('Your images')).getByAltText('Detail.png')
    ).toHaveAttribute('src', 'https://storage.example/signed/detail.png')
    expect(screen.getByRole('button', { name: 'Add images' })).toBeVisible()
  })

  it('shows the look read from the website, with nothing to upload', () => {
    render(<BrandScreen view={view()} tab="look" />)
    const look = card('Look')
    expect(look).toHaveTextContent('#1D3B2F')
    expect(look).toHaveTextContent('Canela · Headings')
    expect(look).toHaveTextContent('No logo found')
    expect(within(look).queryByRole('button')).toBeNull()
    expect(document.querySelector('input[type=file]')).toBeNull()
  })

  it('shows the offers GROS knows, with the add form closed', () => {
    render(<BrandScreen view={view()} tab="offers" />)
    const offers = card('Offers')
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

  it('shows one part at a time, with links to the others', () => {
    render(<BrandScreen view={view()} tab="look" />)
    const tabs = within(
      screen.getByRole('navigation', { name: 'Brand sections' })
    )
    expect(
      tabs
        .getAllByRole('link')
        .map((l) => [l.textContent, l.getAttribute('href')])
    ).toEqual([
      ['Overview', '/brand'],
      ['Products', '/brand?tab=products'],
      ['Images', '/brand?tab=images'],
      ['Look', '/brand?tab=look'],
      ['Voice', '/brand?tab=profile'],
      ['Offers', '/brand?tab=offers'],
      ['What GROS needs', '/brand/needs']
    ])
    expect(tabs.getByRole('link', { name: 'Look' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    for (const name of ['Your brand', 'Winning products', 'Offers'])
      expect(screen.queryByRole('region', { name })).toBeNull()
  })

  it('keeps owner corrections restricted while members can add images', () => {
    const staff = view({ owner: false, mismatches: [] })
    for (const tab of [
      'overview',
      'profile',
      'look',
      'products',
      'images',
      'offers'
    ] as const) {
      render(<BrandScreen view={staff} tab={tab} />)
      if (tab === 'images')
        expect(
          screen.getByRole('button', { name: 'Add images' })
        ).toBeInTheDocument()
      else expect(screen.queryByRole('button', { hidden: true })).toBeNull()
      expect(screen.queryByText('Add an offer')).toBeNull()
      expect(
        screen.queryByRole('link', { name: 'Change in Settings' })
      ).toBeNull()
      expect(card('Approve your brand')).toHaveTextContent(
        'Only the workspace owner can approve the brand.'
      )
      if (tab === 'profile')
        expect(card('Brand identity')).toHaveTextContent('Cedar Lane')
      cleanup()
    }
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
      <FreshnessCard
        freshness={freshness}
        owner
        timezone="UTC"
        assistant="GROS"
        now={now}
      />
    )
    expect(
      screen.getByText('GROS reads your brand weekly. Refresh anytime below.')
    ).toBeInTheDocument()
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
        assistant="GROS"
        now={now}
      />
    )
    expect(screen.queryByRole('button', { name: 'Refresh brand' })).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(
      screen.getByText('No changes found since the first read.')
    ).toBeInTheDocument()
    rerender(
      <FreshnessCard
        freshness={null}
        owner
        timezone="UTC"
        assistant="GROS"
        now={now}
      />
    )
    expect(
      screen.getByText(/could not read when your brand/)
    ).toBeInTheDocument()
  })
})
