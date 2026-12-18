import { describe, expect, it } from 'vitest'
import { sampleStoreSource } from '@/features/email-build/ports'
import { campaignCopy, type CampaignCopy } from './contracts'
import {
  brandWritingContext,
  checkCampaignCopy,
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
