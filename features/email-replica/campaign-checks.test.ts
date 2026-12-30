// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const state = vi.hoisted(() => ({
  store: vi.fn(),
  tags: vi.fn(async () => [] as unknown[]),
  cutouts: vi.fn(async () => [] as unknown[])
}))
const fetched = vi.hoisted(() => vi.fn())
const registered = vi.hoisted(() => vi.fn())
const reference = vi.hoisted(() => vi.fn())
vi.mock('./own-reference', () => ({ referencePictures: reference }))
const facts = vi.hoisted(() => vi.fn())
vi.mock('@/features/client-design/assets', () => ({
  registeredAssetUrls: registered
}))
vi.mock('@/features/client-design/brand-kit', async (original) => ({
  ...(await original<typeof import('@/features/client-design/brand-kit')>()),
  readDesignFacts: facts,
  readBrandSocials: async () => [{ url: 'https://instagram.com/sample' }]
}))
vi.mock('@/features/inbox/image-fetch', () => ({
  createImageFetcher: () => ({ fetch: fetched })
}))
vi.mock('@/features/photo-tags/store', () => ({ readPhotoTags: state.tags }))
vi.mock('@/features/cutouts/store', () => ({
  readEmailCutouts: state.cutouts
}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: state.store })
}))
vi.mock('@/features/email-build/ports', async (original) => ({
  ...(await original<typeof import('@/features/email-build/ports')>()),
  offersAt: async () => ({ maxDiscountPercent: 0, codes: [] })
}))
import { unknownFacts } from '@/features/assembly/inputs'
import { brandFooterHtml } from '@/features/brand-footer/render'
import { withGrosFooter } from '@/features/client-design/brand-footer'
import { footerHtml } from '@/features/blocks/klaviyo-tags'
import { checkCampaignContent, checkCampaignLinks } from './campaign-checks'
import type { CampaignDb } from './campaign-store'
import type { ReferenceCampaign } from './campaign-contract'

const product = {
  id: 'shirt',
  title: 'Everyday Shirt',
  image: 'https://sample.example/shirt.jpg',
  url: 'https://sample.example/products/shirt',
  price: '$20',
  featurable: true
}
const store = {
  sample: false,
  timezone: 'UTC',
  industry: 'apparel',
  brand: {
    name: 'Sample Studio',
    site: 'https://sample.example',
    font: 'Arial',
    ink: '#111111',
    background: '#ffffff',
    accent: '#aa9955',
    dark: '#111111'
  },
  facts: unknownFacts,
  products: [product]
}
const db = {} as CampaignDb
function row(destination = product.url) {
  return {
    tenant_id: '00000000-0000-4000-8000-000000000001',
    state: 'ready',
    timezone: 'UTC',
    checkpoint: {},
    draft: {
      subject: 'Meet your everyday staple',
      preview: 'Discover the Everyday Shirt',
      html: `<html lang="en"><head><title>Meet your everyday staple</title></head><body><h1>Your everyday staple</h1><a href="${product.url}"><img src="${product.image}" alt="Everyday Shirt"></a><p>Meet the Everyday Shirt.</p><a href="${product.url}">Shop Everyday Shirt</a>${footerHtml('klaviyo', store.brand.name)}</body></html>`,
      links: [product.url]
    },
    edits: {
      subject: 'Meet your everyday staple',
      preview: 'Discover the Everyday Shirt',
      links: [{ from: product.url, to: destination }],
      date: '',
      time: '10:00',
      audience: ''
    }
  } as unknown as ReferenceCampaign
}
beforeEach(() => {
  vi.clearAllMocks()
  state.store.mockResolvedValue(store)
  state.tags.mockResolvedValue([])
  state.cutouts.mockResolvedValue([])
  registered.mockResolvedValue(new Set())
  facts.mockResolvedValue([])
})

describe('saved campaign link revalidation', () => {
  it('keeps the valid product destination after an owner edits the subject', async () => {
    const result = await checkCampaignContent(db, row())
    expect(result.content.html).toContain(`href="${product.url}"`)
    // An add-on the email already links to stays valid (ONB-202).
    expect(state.store).toHaveBeenCalledWith(row().tenant_id, { keep: 'all' })
  })
  it('saves Claude copy edits with registered artwork and tracked links from its approved design', async () => {
    const campaign = row()
    const draft = campaign.draft!
    const edits = campaign.edits!
    const tracked = `${product.url}?utm_source=email&utm_medium=campaign`
    const artwork = 'https://gros.example/api/client-design/assets/fixture'
    campaign.checkpoint.referenceEngine = 'client_claude'
    draft.html = draft.html
      .replaceAll(product.url, tracked)
      .replace(product.image, artwork)
      .replace('<h1>', '<h1 data-gros-copy="headline">')
    draft.links = [tracked]
    edits.links = [{ from: tracked, to: tracked }]
    edits.copy = [{ position: 0, text: 'Your new everyday staple' }]
    const { content } = await checkCampaignContent(db, campaign)
    expect(content.html).toContain('Your new everyday staple')
    expect(content.html).toContain(artwork)
    expect(content.html).toContain('utm_source=email')
    edits.sections = [
      {
        kind: 'Big image',
        after: 0,
        heading: 'Another photo',
        body: '',
        image: 'https://unapproved.example/artwork.png'
      }
    ]
    await expect(checkCampaignContent(db, campaign)).rejects.toThrow()
  })
  it('saves a picture he chose in the chat, never one of another brand (CAMP-PICTURE-001)', async () => {
    const campaign = row()
    campaign.checkpoint.referenceEngine = 'client_claude'
    const earlier = 'https://images.example/person.jpg'
    campaign.edits!.images = [{ position: 0, to: earlier, alt: 'A person' }]
    const pictures = [{ src: earlier }]
    reference.mockResolvedValue({ own: true, pictures })
    const { content } = await checkCampaignContent(db, campaign, true)
    expect(content.html).toContain(`src="${earlier}" alt="A person"`)
    reference.mockResolvedValue({ own: false, pictures })
    await expect(checkCampaignContent(db, campaign, true)).rejects.toThrow(
      'no longer available'
    )
  })
  it('saves and checks a design with his own page on another site (GROS-ASK-005)', async () => {
    const page = 'https://tickets.example.com/openday'
    const make = (brief: string, products: object[] = []) => {
      const campaign = row()
      campaign.checkpoint.referenceEngine = 'client_claude'
      campaign.checkpoint.setup = {
        id: '00000000-0000-4000-8000-000000000009',
        title: 'Open day',
        brief,
        goal: brief,
        date: '2027-01-10',
        time: '10:00',
        products,
        offer: null,
        audience: { id: 'Engaged90', label: 'Engaged 90 days' }
      }
      const draft = campaign.draft!
      draft.html = draft.html.replace(
        '<h1>',
        `<a href="${page}">Sign up</a><h1>`
      )
      draft.links = [page, product.url]
      campaign.edits!.links = draft.links.map((url) => ({ from: url, to: url }))
      return campaign
    }
    const said =
      'Open day on January 16. Sign up at tickets.example.com/openday.'
    const { content } = await checkCampaignContent(db, make(said))
    expect(content.html).toContain(page)
    const accepted = make(said)
    accepted.checkpoint.ownerAccepted = true
    registered.mockResolvedValue(new Set([product.image]))
    await checkCampaignContent(db, accepted)
    // Not his page, or an email about a product: as before.
    await expect(
      checkCampaignContent(db, make('Open day on January 16.'))
    ).rejects.toThrow('brand website')
    await expect(
      checkCampaignContent(db, make(said, [{ id: 'shirt', title: 'Shirt' }]))
    ).rejects.toThrow('brand website')
  })
  it('lets the owner edit an accepted draft with known problems, but does not send them', async () => {
    const campaign = row()
    campaign.checkpoint.referenceEngine = 'client_claude'
    campaign.checkpoint.ownerAccepted = true
    const draft = campaign.draft!
    draft.html = draft.html
      .replace(footerHtml('klaviyo', store.brand.name), '')
      .replace(product.image, 'https://gros.example/asset')
    campaign.edits!.subject = 'A calmer everyday staple'
    const { content } = await checkCampaignContent(db, campaign, true)
    expect(content.subject).toBe('A calmer everyday staple')
    await expect(checkCampaignContent(db, campaign)).rejects.toThrow()
    campaign.edits!.subject = '60% off everything today'
    await expect(checkCampaignContent(db, campaign, true)).rejects.toThrow()
  })
  it('GROS-FOOTER-001: sends the chosen footer with its logo and profile links, but not the same link above it', async () => {
    const campaign = row()
    const profile = 'https://www.instagram.com/samplestudio'
    campaign.draft!.html = campaign.draft!.html.replace(
      footerHtml('klaviyo', store.brand.name),
      brandFooterHtml(
        { ...store.brand, logo: 'https://sample.example/logo.png' },
        {
          style: 'logo_social',
          socials: [{ platform: 'instagram', url: profile }]
        },
        'klaviyo'
      )
    )
    const { content } = await checkCampaignContent(db, campaign)
    expect(content.html).toContain(profile)
    campaign.draft!.html = campaign.draft!.html.replace(
      '<h1>',
      `<a href="${profile}">Instagram</a><h1>`
    )
    await expect(checkCampaignContent(db, campaign)).rejects.toThrow('social')
  })
  it('GROS-FOOTER-001: a profile link in the footer never blocks scheduling', async () => {
    fetched.mockImplementation(async (url: string) => ({
      ok: url.startsWith(store.brand.site),
      url
    }))
    const social = '<a href="https://www.instagram.com/samplestudio">x</a>'
    const footer = brandFooterHtml(
      store.brand,
      {
        style: 'social',
        socials: [
          {
            platform: 'instagram',
            url: 'https://www.instagram.com/samplestudio'
          }
        ]
      },
      'klaviyo'
    )
    const shop = `<a href="${product.url}">Shop</a>`
    await checkCampaignLinks(shop + footer, store.brand.site)
    await expect(
      checkCampaignLinks(shop + social + footer, store.brand.site)
    ).rejects.toThrow('A campaign link is unavailable')
  })
  it('GROS-FOOTER-001: sends an accepted Claude draft with the chosen footer', async () => {
    const campaign = row()
    campaign.checkpoint = {
      referenceEngine: 'client_claude',
      ownerAccepted: true
    }
    campaign.draft!.html = withGrosFooter(
      campaign.draft!.html.replace(footerHtml('klaviyo', 'Sample Studio'), ''),
      {
        brand: { ...store.brand, logo: 'https://cdn.example/logo.png' },
        footer: {
          style: 'logo_social',
          socials: [
            { platform: 'tiktok', url: 'https://www.tiktok.com/@sample' }
          ]
        }
      }
    )
    const { content } = await checkCampaignContent(db, campaign)
    expect(content.html).toContain('tiktok.com/@sample')
    expect(content.html).toContain('https://cdn.example/logo.png')
  })
  it('sends an accepted draft only with its registered images and own links', async () => {
    const artwork = 'https://gros.example/api/client-design/assets/fixture'
    const tracked = `${product.url}?utm_source=email`
    const accepted = (extra = '') => {
      const campaign = row()
      campaign.checkpoint = {
        referenceEngine: 'client_claude',
        ownerAccepted: true
      }
      const draft = campaign.draft!
      draft.html = draft.html
        .replaceAll(product.url, tracked)
        .replace(product.image, artwork)
        .replace(
          '</h1>',
          `</h1><a href="https://instagram.com/sample">Instagram</a>${extra}`
        )
      draft.links = [tracked]
      campaign.edits!.links = [{ from: tracked, to: tracked }]
      return campaign
    }
    await expect(checkCampaignContent(db, accepted())).rejects.toThrow(
      'no longer available'
    )
    registered.mockResolvedValue(new Set([artwork]))
    const { content } = await checkCampaignContent(db, accepted())
    expect(content.html).toContain(artwork)
    await expect(
      checkCampaignContent(
        db,
        accepted('<a href="https://elsewhere.example/x">More</a>')
      )
    ).rejects.toThrow('leaves your store')
    await expect(
      checkCampaignContent(
        db,
        accepted(
          '<p style="background-image:url(https://elsewhere.example/a.png)">x</p>'
        )
      )
    ).rejects.toThrow('no longer available')
    await expect(
      checkCampaignContent(
        db,
        accepted('<img alt="A > B" src="https://elsewhere.example/a.png">')
      )
    ).rejects.toThrow('no longer available')
    // Places a picture or link can hide from the two checks above.
    for (const hidden of [
      '<table><tr><td background="https://elsewhere.example/a.png">x</td></tr></table>',
      `<img src="${artwork}" srcset="https://elsewhere.example/a.png 2x" alt="Shirt">`,
      '<p style="background-image:image-set(\'https://elsewhere.example/a.png\' 1x)">x</p>',
      '<map name="m"><area href="https://elsewhere.example/x" alt="Shop"></map>'
    ])
      await expect(checkCampaignContent(db, accepted(hidden))).rejects.toThrow(
        'Open it in Claude'
      )
    // Looks are the owner's call; the footer is not.
    const plain = accepted(
      `<img src="${artwork}" alt="" width="900"><p style="color:#eeeeee;background-color:#ffffff">Soft words</p>`
    )
    await expect(checkCampaignContent(db, plain)).resolves.toBeTruthy()
    plain.checkpoint.ownerAccepted = false
    await expect(checkCampaignContent(db, plain)).rejects.toThrow()
    const noFooter = accepted()
    noFooter.draft!.html = noFooter.draft!.html.replace(
      footerHtml('klaviyo', store.brand.name),
      ''
    )
    await expect(checkCampaignContent(db, noFooter)).rejects.toThrow()
  })
  it('sends a Claude design that quotes an approved brand fact', async () => {
    const campaign = row()
    campaign.checkpoint.referenceEngine = 'client_claude'
    campaign.draft!.html = campaign.draft!.html.replace(
      'Meet the Everyday Shirt.',
      '98% organic cotton.'
    )
    await expect(checkCampaignContent(db, campaign)).rejects.toThrow()
    facts.mockResolvedValue([{ fact: '98% organic cotton' }])
    await expect(checkCampaignContent(db, campaign)).resolves.toBeTruthy()
  })
  it('keeps an untouched link as the design wrote it', async () => {
    const campaign = row()
    campaign.checkpoint.referenceEngine = 'client_claude'
    const draft = campaign.draft!
    const home = 'https://sample.example?utm_source=x'
    draft.html = draft.html.replace(
      '</h1>',
      `</h1><a href="${home}">Visit us</a>`
    )
    const saved = new URL(home).href
    draft.links = [product.url, saved]
    campaign.edits!.links = draft.links.map((url) => ({ from: url, to: url }))
    const { content } = await checkCampaignContent(db, campaign)
    expect(content.html).toContain(`href="${home}"`)
  })
  it('applies a link edit when the design wrote the link another way', async () => {
    const campaign = row()
    campaign.checkpoint.referenceEngine = 'client_claude'
    const draft = campaign.draft!
    draft.html = draft.html.replaceAll(
      product.url,
      'https://Sample.example/products/shirt?utm_source=old'
    )
    const saved = `${product.url}?utm_source=old`
    draft.links = [saved]
    campaign.edits!.links = [{ from: saved, to: product.url }]
    const { content } = await checkCampaignContent(db, campaign)
    expect(content.html).toContain(`href="${product.url}"`)
    expect(content.html).not.toContain('utm_source=old')
  })
  it('blocks a homepage replacement despite the same allowed domain', async () => {
    await expect(
      checkCampaignContent(db, row(store.brand.site))
    ).rejects.toThrow(/matching catalog product page|matching product page/)
  })
  it('blocks invented same-domain destinations after edits', async () => {
    await expect(
      checkCampaignContent(
        db,
        row('https://sample.example/collections/made-up')
      )
    ).rejects.toThrow('do not invent collection or social destinations')
  })
  it('reads the current catalog and blocks a product that is no longer featurable', async () => {
    state.store.mockResolvedValue({
      ...store,
      products: [{ ...product, featurable: false }]
    })
    await expect(checkCampaignContent(db, row())).rejects.toThrow(
      /featurable product URL|no longer available/
    )
  })
  it('PHOTO-TAG-001: accepts a tagged gallery photo and a cut-out (by its stored path, whatever its token)', async () => {
    state.tags.mockResolvedValue([
      {
        id: 't1',
        url: 'https://sample.example/shirt-back.jpg',
        url_key: 'sample.example/shirt-back.jpg',
        product_id: 'shirt',
        source: 'gallery',
        position: 1,
        state: 'tagged',
        kind: 'packshot',
        text_amount: 'none',
        people: false,
        plain_background: true,
        crop_safe: true,
        width: 800,
        height: 800,
        about: 'The shirt from the back'
      }
    ])
    state.cutouts.mockResolvedValue([
      {
        productId: 'shirt',
        sourceKey: 'k',
        image:
          'https://db.example/storage/v1/object/sign/product-cutouts/cut/1.png?token=new',
        width: 400,
        height: 500
      }
    ])
    const r = row()
    r.draft!.html = r.draft!.html.replace(
      '<p>Meet the Everyday Shirt.</p>',
      `<p>Meet the Everyday Shirt.</p><a href="${product.url}"><img src="https://sample.example/shirt-back.jpg" alt="Everyday Shirt back"></a><a href="${product.url}"><img src="https://db.example/storage/v1/object/sign/product-cutouts/cut/1.png?token=old" alt="Everyday Shirt cut out"></a>`
    )
    await expect(checkCampaignContent(db, r)).resolves.toBeTruthy()
    state.tags.mockResolvedValue([])
    state.cutouts.mockResolvedValue([])
    await expect(checkCampaignContent(db, r)).rejects.toThrow(
      /no longer available/
    )
  })
})

describe('campaign link check before a send', () => {
  const social = 'https://instagram.com/sample'
  const html = `<a href="${product.url}">Shop</a><a href="${social}">Instagram</a>`
  it('skips only the saved social profiles and still opens every store link', async () => {
    fetched.mockImplementation(async (url: string) => ({
      ok: url === product.url,
      url
    }))
    await expect(
      checkCampaignLinks(html, store.brand.site, [social])
    ).resolves.toBeUndefined()
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([product.url])
    await expect(checkCampaignLinks(html, store.brand.site)).rejects.toThrow(
      'link is unavailable'
    )
  })
})
