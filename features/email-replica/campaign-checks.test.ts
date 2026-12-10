// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const state = vi.hoisted(() => ({ store: vi.fn() }))
vi.mock('@/features/brand/onboarding/store-source', () => ({
  ownStoreSource: () => ({ read: state.store })
}))
vi.mock('@/features/email/build/ports', async (original) => ({
  ...(await original<typeof import('@/features/email/build/ports')>()),
  offersAt: async () => ({ maxDiscountPercent: 0, codes: [] })
}))
import { unknownFacts } from '@/features/email/assembly/inputs'
import { footerHtml } from '@/features/email/blocks/klaviyo-tags'
import { checkCampaignContent } from './campaign-checks'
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
})

describe('saved campaign link revalidation', () => {
  it('keeps the valid product destination after an owner edits the subject', async () => {
    const result = await checkCampaignContent(db, row())
    expect(result.content.html).toContain(`href="${product.url}"`)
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
})
