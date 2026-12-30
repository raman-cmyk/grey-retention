import { copyStyle } from '@/features/copy-styles/styles'
import { writingStyle } from '@/features/copy-styles/writer'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { sampleStoreSource } from '@/features/email-build/ports'
import { campaignCopy, type CampaignCopy } from './contracts'
import { copyFile, readCopyReceipt } from './copy-receipts'
import { visualDigest } from './visual'
import {
  brandWritingContext,
  campaignOffer,
  checkCampaignCopy,
  originalCampaignBrief,
  pickReferenceProduct,
  verifyCampaignCopy
} from './copy'

const balm = {
  id: '0d4c5f70-0af4-4449-9651-2ef93eee1b69',
  title: 'Unscented Body Balm'
}
const lipBalm = {
  id: '05ea4f62-2fca-4583-90c3-1b196ea7ba7b',
  title: 'Vanilla Lip Balm'
}
const copy: CampaignCopy = {
  lead_product_id: lipBalm.id,
  angle: 'A small thing to keep in a coat pocket.',
  subject: 'Check your coat pocket',
  preview_text: 'Vanilla Lip Balm is easy to tuck next to your keys.',
  blocks: [
    { id: 'hero', text: 'Keys, wallet & lip balm' },
    { id: 'primary_cta', text: 'Shop Vanilla Lip Balm' }
  ]
}

async function context() {
  const store = await sampleStoreSource.read('fixture')
  return {
    store: {
      ...store,
      facts: { ...store.facts, bannedPhrases: ['repairs your lips'] },
      customerWords: ['coat pocket'],
      ownerExamples: {
        likes: [{ subject: 'First frost', why: 'Specific to the weather' }],
        never: [{ subject: 'Treat yourself!', why: 'Too generic' }]
      }
    },
    products: [{ ...store.products[0]!, ...lipBalm }],
    offer: null,
    sendAt: '2027-01-01T12:00:00.000Z',
    referenceSubject: 'Our lip favorites',
    omitPrices: true
  }
}

describe('client design copy review', () => {
  it('prefers the reference category when a campaign has no product selection', () => {
    const products = [balm, lipBalm]
    expect(pickReferenceProduct(products, 'Our Lip Favorites')).toEqual([
      lipBalm
    ])
    expect(pickReferenceProduct(products, 'Winter picks')).toEqual([balm])
    // ONB-202: an add-on is never picked, first in the list or alone.
    const shield = { id: 'shield', title: 'Package Protection' }
    const card = { id: 'card', title: 'Lip Balm Gift Card' }
    expect(
      pickReferenceProduct([shield, card, ...products], 'Winter picks')
    ).toEqual([balm])
    expect(
      pickReferenceProduct([card, ...products], 'Our Lip Favorites')
    ).toEqual([lipBalm])
    expect(pickReferenceProduct([shield], 'Winter picks')).toEqual([])
  })

  it('supplies the saved voice cues and accepts specific, distinct copy', async () => {
    const input = await context()
    expect(brandWritingContext(input.store)).toMatchObject({
      customer_phrasing: ['coat pocket'],
      liked_examples: [
        { subject: 'First frost', why: 'Specific to the weather' }
      ],
      disliked_examples: [{ subject: 'Treat yourself!', why: 'Too generic' }]
    })
    expect(campaignCopy.parse(copy)).toEqual(copy)
    expect(checkCampaignCopy(copy, input)).toEqual([])
  })

  it('hands over the owner’s tone sliders when he set them (UI-BRAND-12)', async () => {
    const { store } = await context()
    expect(brandWritingContext(store).owner_tone).toBeUndefined()
    expect(
      JSON.stringify(brandWritingContext({ ...store, tone: 'calm, warm' }))
    ).toContain('calm, warm')
  })

  it('hands over the writing style the owner chose (COPY-STYLE-001)', async () => {
    const { store } = await context()
    const style = writingStyle(copyStyle('bold')!.voice)!
    expect(
      brandWritingContext({ ...store, writingStyle: style }).writing_style
    ).toEqual(style)
  })

  it('flags recycled subjects, duplicate preview text and unsupported sales copy', async () => {
    const input = await context()
    const issues = checkCampaignCopy(
      {
        ...copy,
        subject: 'Our lip favorites!',
        preview_text: 'Our lip favorites!',
        blocks: [
          { id: 'hero', text: 'Elevate your routine. It repairs your lips.' },
          { id: 'primary_cta', text: 'Shop for $10' }
        ]
      },
      input
    )
    expect(issues.map(({ message }) => message).join('\n')).toMatch(
      /original subject[\s\S]*repeats the subject[\s\S]*elevate your routine[\s\S]*price-free[\s\S]*repairs your lips/i
    )
    expect(
      checkCampaignCopy({ ...copy, subject: 'Treat yourself' }, input)
    ).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/original subject/)
      })
    ])
    expect(
      campaignCopy.safeParse({ ...copy, subject: '<b>Hi</b>' }).success
    ).toBe(false)
  })

  it('requires the reviewed text to survive the HTML build', () => {
    const candidate = {
      subject: copy.subject,
      preview_text: copy.preview_text,
      html: '<h1 data-gros-copy="hero">Keys, wallet &amp;<br><strong>lip balm</strong></h1><a data-gros-copy="primary_cta">Shop Vanilla Lip Balm</a>'
    }
    expect(verifyCampaignCopy(copy, candidate)).toEqual([])
    expect(
      verifyCampaignCopy(copy, { ...candidate, subject: 'New subject' })[0]
        ?.message
    ).toMatch(/subject and preview/)
    expect(
      verifyCampaignCopy(copy, {
        ...candidate,
        html: candidate.html.replace('Keys, wallet', 'A little luxury')
      })[0]?.message
    ).toMatch(/hero text is missing or changed/)
  })
})

it('recovers an omitted copy receipt only when the saved copy matches the design', async () => {
  const json = JSON.stringify(copy)
  const id = visualDigest(json)
  const folder = 'fixture-tenant/fixture-campaign'
  const candidate = {
    subject: copy.subject,
    preview_text: copy.preview_text,
    html: '<h1 data-gros-copy="hero">Keys, wallet &amp; lip balm</h1><a data-gros-copy="primary_cta">Shop Vanilla Lip Balm</a>'
  }
  const list = vi.fn().mockResolvedValue({
    data: [{ name: copyFile(id) }],
    error: null
  })
  const download = vi
    .fn()
    .mockResolvedValue({ data: new Blob([json]), error: null })
  const storage = { list, download } as unknown as Parameters<
    typeof readCopyReceipt
  >[0]

  await expect(readCopyReceipt(storage, folder, candidate)).resolves.toEqual({
    id,
    copy
  })
  expect(list).toHaveBeenCalledWith(
    folder,
    expect.objectContaining({ search: 'claude-copy-' })
  )
  expect(download).toHaveBeenCalledWith(`${folder}/${copyFile(id)}`)
  await expect(
    readCopyReceipt(storage, folder, {
      ...candidate,
      html: candidate.html.replace('wallet', 'phone')
    })
  ).resolves.toBeNull()
  await expect(
    readCopyReceipt(storage, folder, {
      ...candidate,
      html: candidate.html + '<p data-gros-copy="extra">Unreviewed line</p>'
    })
  ).resolves.toBeNull()
  await expect(
    readCopyReceipt(storage, folder, {
      ...candidate,
      copy_review_id: '0'.repeat(64)
    })
  ).resolves.toBeNull()
})

it('replaces an old reference-subject brief while preserving an owner brief', () => {
  const old =
    "Adapt this reference layout for our brand: Gifts they'll love, all under $20.. Use our selected products, brand assets and new copy."
  expect(originalCampaignBrief(old)).not.toContain('under $20')
  expect(originalCampaignBrief(old)).toContain('original campaign')
  expect(originalCampaignBrief('Feature the newest balm scent.')).toBe(
    'Feature the newest balm scent.'
  )
})

it('asks for fresh copy when the campaign headline understates catalog prices', async () => {
  const ctx = await context()
  ctx.omitPrices = false
  ctx.products[0] = { ...ctx.products[0]!, price: '$24.99' }
  const candidate = { ...copy, subject: 'Three gifts under $20' }
  expect(checkCampaignCopy(candidate, ctx)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('price ceiling')
      })
    ])
  )
  expect(
    checkCampaignCopy({ ...candidate, subject: 'Three gifts under $30' }, ctx)
  ).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('price ceiling')
      })
    ])
  )
})

it('accepts an eligible code and rejects an invented one', async () => {
  const eligible = { code: 'FAKEFIXTURE', percent: 10, expiresAt: null }
  const ctx = await context()
  ctx.omitPrices = false
  expect(campaignOffer(null, [eligible], 'fakefixture')).toEqual(eligible)
  const forged = { ...copy, offer_code: 'UNAPPROVED' }
  expect(
    checkCampaignCopy(forged, {
      ...ctx,
      offer: campaignOffer(null, [eligible], forged.offer_code)
    })
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('active offer')
      })
    ])
  )
})
