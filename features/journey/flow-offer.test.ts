import { describe, expect, it } from 'vitest'
import {
  campaignDirectionIssues,
  type OfferDirection
} from '@/features/client-design/campaign-direction'
import { checkCampaignCopy } from '@/features/client-design/copy'
import { sampleStoreSource } from '@/features/email-build/ports'
import { flowOffer, missingOffer } from './flow-offer'
import { recipes, type FlowKind } from './recipes'
import { checkFlowStep, flowStepBrief, flowStepDirection } from './step'

const at = (kind: FlowKind, position = 1) => ({
  flow: '00000000-0000-4000-8000-000000000001',
  kind,
  position,
  of: recipes[kind].steps.length,
  waitHours: recipes[kind].steps[position - 1]!.waitHours
})
const code = (
  name: string,
  percent: number,
  expiresAt: string | null = null
) => ({
  code: name,
  percent,
  expiresAt
})
const lead = {
  id: '00000000-0000-4000-8000-000000000301',
  title: 'Bench mat',
  url: 'https://store.example/products/bench-mat',
  price: '$20.00'
}
const back: OfferDirection = {
  kind: 'percent',
  code: 'BACK15',
  percent: 15,
  reason: ''
}

describe('the offer of a flow email (FLOW-OFFER-001)', () => {
  it('starts Win back small and ends with the best code, as Last try does', () => {
    const codes = [code('SMALL5', 5), code('BACK10', 10), code('BACK20', 20)]
    expect(flowOffer(at('lasttry'), codes)).toMatchObject({ code: 'BACK20' })
    expect(flowOffer(at('lasttry', 2), codes)).toMatchObject({ code: 'BACK20' })
    expect(flowOffer(at('winback'), codes)).toMatchObject({ code: 'BACK10' })
    expect(flowOffer(at('winback', 2), codes)).toMatchObject({ code: 'BACK20' })
    for (const step of [at('cart'), at('welcome')])
      expect(flowOffer(step, codes)).toMatchObject({ kind: 'none' })
  })

  it('leaves a code for newcomers and one that ends alone', () => {
    const codes = [
      code('WELCOME25', 25),
      code('MAY30', 30, '2099-06-01T00:00:00Z'),
      code('BACK15', 15)
    ]
    expect(flowOffer(at('lasttry'), codes)).toMatchObject({ code: 'BACK15' })
    expect(flowOffer(at('lasttry'), [code('WELCOME_BACK', 10)])).toMatchObject({
      code: 'WELCOME_BACK'
    })
  })

  it('makes up no code: it says what the owner has to add', () => {
    const none = flowOffer(at('lasttry'), [])
    expect(none).toMatchObject({ kind: 'none' })
    const ends = flowOffer(at('lasttry'), [code('MAY30', 30, '2099-06-01')])
    expect(ends.reason).toContain('every code in GROS has an end date')
    const brief = flowStepBrief(at('lasttry'), lead, [], null, ends)
    expect(brief).toMatchObject({ offer: 'none', offer_note: ends.reason })
    expect(flowStepBrief(at('cart'), lead).offer_note).toBeNull()
  })

  it('keeps the code of an earlier claim while it works', () => {
    const codes = [code('BACK15', 15), code('BACK20', 20)]
    expect(flowOffer(at('lasttry'), codes, back)).toMatchObject({
      code: 'BACK15'
    })
    expect(flowOffer(at('lasttry'), [codes[1]!], back)).toMatchObject({
      code: 'BACK20'
    })
  })

  it('tells Claude to use it, and nothing against it', () => {
    const brief = flowStepBrief(at('lasttry'), lead, [], null, back)
    expect(brief.offer).toEqual({ code: 'BACK15', percent: 15 })
    expect(brief.reader.avoid).not.toContain('Never mention a code')
    const direction = flowStepDirection(at('lasttry'), [lead], back)
    expect(direction.angle).toContain('discount code')
  })

  it('takes the store’s code in the email, and still no gift or goodbye', () => {
    const issues = (subject: string, html: string) =>
      checkFlowStep(
        { subject, html, preview_text: 'Come and look' },
        { step: at('lasttry'), lead, leadImages: [], offer: back }
      ).map(({ message }) => message)
    expect(issues('15% off, for you', '<p>Use code BACK15</p>')).toEqual([])
    expect(issues('15% off, for you', '<p>Your code is inside</p>')).toEqual([
      expect.stringContaining('Write the discount code')
    ])
    expect(
      issues('Your gift is waiting', '<p>Use code BACK15</p>')
    ).toHaveLength(1)
    expect(
      issues('Our last email to you', '<p>Use code BACK15</p>')
    ).toHaveLength(1)
  })
})

const direction = flowStepDirection(at('lasttry'), [lead], back)
const copy = (hero: string, offer_code?: string) => ({
  angle: 'Come back',
  lead_product_id: lead.id,
  subject: 'It has been a while',
  preview_text: 'A note from us',
  blocks: [
    { id: 'hero', text: hero },
    { id: 'primary_cta', text: 'Visit the store' }
  ],
  ...(offer_code ? { offer_code } : {})
})

describe('the owner decides about the offer in a change', () => {
  const issues = (optional: boolean, ...words: Parameters<typeof copy>) =>
    campaignDirectionIssues(
      direction,
      copy(...words),
      undefined,
      code('BACK15', 15),
      null,
      optional
    )
  it('asks for it in a new email, and not after a request', () => {
    expect(issues(false, 'Come and see')).toHaveLength(1)
    expect(issues(false, 'Take 15% off', 'BACK15')).toEqual([])
    expect(issues(true, 'Come and see')).toEqual([])
    expect(issues(true, 'Come and see', 'BACK15')).toEqual([])
    expect(issues(true, 'Take 15% off')).toHaveLength(1)
    expect(issues(true, 'Take 20% off', 'OTHER20')).not.toEqual([])
  })
})

describe('what a flow never offers', () => {
  const store = sampleStoreSource.read('fixture')
  const found = async (text: string, codes: ReturnType<typeof code>[] = []) => {
    const shop = await store
    const written = copy(text, codes[0]?.code)
    const offer = codes[0] ?? null
    return [
      ...checkCampaignCopy(
        { ...written, lead_product_id: shop.products[0]!.id },
        {
          store: shop,
          products: shop.products.slice(0, 1),
          offer,
          sendAt: '2099-01-01T00:00:00Z',
          referenceSubject: '',
          omitPrices: false,
          factsOpen: true
        }
      ),
      ...campaignDirectionIssues(
        offer ? direction : flowStepDirection(at('lasttry'), [lead]),
        written,
        undefined,
        offer,
        null,
        true
      )
    ]
  }
  it.each([
    'Your 20% is waiting for you',
    'Here is 20% for you',
    '20% less on your next order',
    'Get a flat 20% on all items'
  ])('a percent of its own: %s', async (text) => {
    expect(await found(text)).not.toEqual([])
    expect(
      await found(`${text}. 15% off, code BACK15`, [code('BACK15', 15)])
    ).not.toEqual([])
  })

  it.each(['Buy one get one free too', 'Free gift with every order'])(
    'something next to the code: %s',
    async (text) => {
      expect(
        await found(`15% off with code BACK15. ${text}`, [code('BACK15', 15)])
      ).not.toEqual([])
    }
  )

  it('takes the store’s code however it is written', async () => {
    for (const name of ['BACK15', 'COME-BACK15', 'CHRISTMAS15']) {
      const one = code(name, 15)
      expect(
        checkFlowStep(
          {
            subject: '15% off, for you',
            preview_text: 'Come and look',
            html: `<p>Use code ${name}</p>`
          },
          { step: at('lasttry'), lead, leadImages: [], offer: one }
        )
      ).toEqual([])
      const issues = await found(`Take 15% off. Use code ${name} at checkout`, [
        one
      ])
      expect(
        issues.filter(({ message }) => !message.includes('only the store’s'))
      ).toEqual([])
    }
  })
})

describe('facts in a flow email', () => {
  it('need no approval, while a made-up discount is still refused', async () => {
    const store = await sampleStoreSource.read('fixture')
    const products = store.products.slice(0, 1)
    const issues = (text: string, factsOpen: boolean) =>
      checkCampaignCopy(
        { ...copy(text), lead_product_id: products[0]!.id },
        {
          store: { ...store, facts: { ...store.facts, returnDays: null } },
          products,
          offer: null,
          sendAt: '2099-01-01T00:00:00Z',
          referenceSubject: '',
          omitPrices: false,
          factsOpen
        }
      )
    const fact = 'Full refund within 45 days, and 97% natural'
    expect(issues(fact, false).length).toBeGreaterThan(0)
    expect(issues(fact, true)).toEqual([])
    expect(issues('Take 40% off with code MADEUP40', true)).not.toEqual([])
  })

  it('tells the owner why an email that should have a discount has none', () => {
    const none = { kind: 'none', reason: '' } as OfferDirection
    const codes = [code('BACK15', 15)]
    expect(missingOffer(at('winback'), codes, none, '')).toEqual({
      code: { code: 'BACK15', percent: 15 },
      why: null
    })
    expect(missingOffer(at('winback'), [], none, '')?.why).toContain(
      'max discount'
    )
    expect(
      missingOffer(at('winback'), [code('X', 10, '2099-01-01')], none, '')?.why
    ).toContain('end date')
    expect(missingOffer(at('winback'), codes, back, '<b>BACK15</b>')).toBeNull()
    // The claim chose a code, but the saved email still goes without.
    expect(missingOffer(at('winback'), codes, back, '<b>Hi</b>')).not.toBeNull()
    expect(missingOffer(at('cart'), codes, none, '')).toBeNull()
  })
})
