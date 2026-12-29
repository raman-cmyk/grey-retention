import { describe, expect, it } from 'vitest'
import { sampleStoreSource } from '@/features/email-build/ports'
import {
  campaignDirectionIssues,
  chooseCampaignDirection,
  currentDirectionOffer,
  ownersAngle,
  type DirectionEvidence
} from './campaign-direction'
import { readReferenceDirection } from './reference-direction'

const lead = 'b0400f2b-d03b-4cf5-a55e-597392bdd41b'
const other = '17efded7-0c65-45d4-8421-b64d4ea943ad'
const save10 = { code: 'SAVE10', percent: 10, expiresAt: null }
const save15 = { code: 'SAVE15', percent: 15, expiresAt: null }
const ref = {
  subject: 'Our gift picks: 20% off',
  preview: null,
  angle: 'gifting',
  emailType: 'gift_guide',
  offerType: 'percent_off',
  html: '<h1>Gift picks for winter</h1><p>Take 20% off with code THEIRS20.</p>'
}

async function choose(overrides: Partial<DirectionEvidence> = {}) {
  const store = await sampleStoreSource.read('fixture')
  return chooseCampaignDirection({
    ref: readReferenceDirection(ref),
    planned: false,
    ownerGoal: null,
    ownerBrief: null,
    audience: 'Engaged last 90 days',
    noOffer: false,
    selectedOffer: false,
    selected: null,
    eligible: [save10, save15],
    shipping: null,
    products: [
      { ...store.products[0]!, id: other, title: 'Essential Travel Set' },
      { ...store.products[0]!, id: lead, title: 'Winter Balm' }
    ],
    ...overrides
  })
}

describe('GROS campaign direction for Claude', () => {
  it('leads with no product when he chose none, and takes only his own offer (GROS-ASK-005)', async () => {
    const said = '20% off everything, from Saturday to Sunday.'
    const direction = await choose({
      planned: true,
      ownerGoal: said,
      ownerBrief: said,
      ownerMessage: said
    })
    expect(direction).toMatchObject({
      no_product: true,
      goal: said,
      offer: { kind: 'none' }
    })
    const issues = (subject: string, ownerMessage?: string) =>
      campaignDirectionIssues(
        direction,
        {
          lead_product_id: direction.lead_product_id,
          angle: said,
          subject,
          preview_text: 'Only this weekend.',
          blocks: [
            { id: 'hero', text: 'This weekend' },
            { id: 'primary_cta', text: 'Visit the store' }
          ]
        },
        undefined,
        null,
        null,
        false,
        ownerMessage
      ).length
    expect(issues('20% off everything', said)).toBe(0)
    expect(issues('30% off everything', said)).toBe(1)
    expect(issues('Free shipping on every order', said)).toBe(1)
    expect(issues('20% off everything')).toBe(1)
    // However he words it, also in a long brief or next to his address.
    for (const words of [
      '20 percent off everything this weekend.',
      '20% off everything this weekend. Questions: hello@shop.com',
      `${'We made this small shop with our own hands and we love it. '.repeat(6)}20% off everything this weekend.`
    ])
      expect(issues('20% off everything', words)).toBe(0)
    expect(issues('Our weekend sale', said)).toBe(0)
    expect(issues('Free shipping today', 'Free shipping today.')).toBe(0)
    expect(await choose()).not.toHaveProperty('no_product')
  })
  it('puts the approved angle before the reference’s, and the owner’s words before both (ANGLE-002)', async () => {
    const approved = {
      id: lead,
      words: 'One jar replaces five creams',
      kind: 'replaces' as const,
      role: 'main' as const,
      only_for: null,
      proof: '12 ads · $1,000 spent · 40 purchases · 3.0 ROAS',
      layout: 'comparison',
      how_to_show_it: 'Compare them.'
    }
    const before = await choose()
    const made = await choose({
      approved: { approved, words: approved.words }
    })
    expect(before.angle).toMatch(/choose a gift/)
    expect(before).not.toHaveProperty('approved_angle')
    expect(made).toEqual({
      ...before,
      angle: approved.words,
      approved_angle: approved
    })
    const said = 'Say one jar replaces five creams, for travel'
    expect(
      await choose({ ownerBrief: said, approved: { approved, words: said } })
    ).toMatchObject({ angle: said, approved_angle: approved })
    expect(await choose({ ownerBrief: said, approved: null })).toMatchObject({
      angle: said
    })
  })

  it('knows the owner’s own idea from a plain offer request', () => {
    expect(ownersAngle(null, null)).toBeNull()
    expect(ownersAngle('No offer please', null)).toBeNull()
    expect(ownersAngle(null, 'Tell our founder story')).toBe(
      'Tell our founder story'
    )
  })

  it('keeps a promotional reference’s selling idea and selects a current offer from brand performance', async () => {
    const direction = await choose({
      rankedProducts: [{ product_id: 'not-selected' }, { product_id: lead }],
      measuredOffers: [
        { code: 'THEIRS20', percent: 20, rpr: 5 },
        { code: save10.code, percent: 10, rpr: 2 },
        { code: save15.code, percent: 15, rpr: 1 }
      ]
    })
    expect(direction).toMatchObject({
      source: 'selected_reference',
      objective: 'product_discovery',
      lead_product_id: lead,
      angle: expect.stringMatching(/choose a gift.*Winter Balm/),
      offer: { kind: 'percent', code: 'SAVE10', percent: 10 }
    })
    expect(JSON.stringify(direction)).not.toContain('THEIRS20')
    expect(currentDirectionOffer(direction, [save15])).toBeNull()
  })

  it('preserves a planned story and its offer choice even with a promotional layout', async () => {
    const choice = {
      planned: true,
      ownerGoal: 'Teach buyers how to care for dry skin in winter',
      ownerBrief: 'Tell the founder’s winter routine',
      rankedProducts: [{ product_id: lead }]
    }
    expect(await choose(choice)).toMatchObject({
      source: 'planned_campaign',
      objective: 'education',
      goal: choice.ownerGoal,
      lead_product_id: other,
      offer: { kind: 'none' }
    })
    expect(
      await choose({ ...choice, selectedOffer: true, selected: save10 })
    ).toMatchObject({ offer: { kind: 'percent', code: 'SAVE10' } })
    expect(await choose({ ...choice, selectedOffer: true })).toMatchObject({
      offer: { kind: 'needs_review' }
    })
  })

  it('honors the owner’s opt-out and holds a promotional reference without an eligible offer', async () => {
    expect(await choose({ noOffer: true })).toMatchObject({
      offer: { kind: 'none' }
    })
    expect(await choose({ ownerBrief: 'No offer please' })).toMatchObject({
      offer: { kind: 'none' }
    })
    expect(await choose({ eligible: [] })).toMatchObject({
      offer: { kind: 'needs_review' }
    })
    expect(
      await choose({
        ref: readReferenceDirection({
          ...ref,
          subject: 'A gift with purchase',
          angle: 'gifting',
          offerType: 'gift_with_purchase'
        })
      })
    ).toMatchObject({ offer: { kind: 'needs_review' } })
  })

  it('keeps a story free of offers when the reference shows a standing shipping banner', async () => {
    const story = readReferenceDirection({
      ...ref,
      subject: 'A letter from our founder',
      angle: 'founder_story',
      emailType: 'story',
      offerType: 'none',
      html: '<table><tr><td>Free shipping over $50</td></tr><tr><td><h1>How we got started</h1></td></tr></table>'
    })
    expect(await choose({ ref: story, shipping: 'always' })).toMatchObject({
      angle: expect.stringContaining('a true story'),
      offer: { kind: 'none' }
    })
    const shippingOffer = readReferenceDirection({
      ...ref,
      subject: 'Free shipping is on us',
      offerType: 'free_shipping'
    })
    expect(
      await choose({ ref: shippingOffer, shipping: { over: 60 } })
    ).toMatchObject({ offer: { kind: 'shipping', policy: { over: 60 } } })
  })

  it('keeps a product comparison at regular price when artwork has a set-shopping menu link', async () => {
    const comparison = readReferenceDirection({
      subject: 'Which cream fits your routine?',
      preview: 'Compare the feel of three moisturizers.',
      angle: null,
      emailType: null,
      offerType: null,
      html: '<img alt="Choose a moisturizer by texture"><a href="https://store.example/collections/sets"><img alt="SAVE ON SETS"></a>'
    })
    expect(await choose({ ref: comparison, eligible: [] })).toMatchObject({
      offer: { kind: 'none' }
    })
    expect(await choose({ ref: comparison })).toMatchObject({
      offer: { kind: 'none' }
    })
  })

  it('checks that reviewed copy uses the chosen objective, lead product and prominent offer', async () => {
    const direction = await choose({ selectedOffer: true, selected: save15 })
    const copy = {
      lead_product_id: other,
      angle: 'Gift picks for the people you see most',
      subject: 'A set that travels well',
      preview_text: 'Give someone the essentials for a weekend away.',
      blocks: [{ id: 'hero', text: 'Three essentials, ready to travel' }]
    }
    expect(
      campaignDirectionIssues(
        direction,
        { ...copy, lead_product_id: lead },
        'education',
        save15,
        null
      )
    ).toHaveLength(3)
    const approved = {
      ...copy,
      subject: 'Take 15% off your travel set',
      offer_code: 'SAVE15'
    }
    expect(
      campaignDirectionIssues(
        direction,
        approved,
        direction.objective,
        save15,
        null
      )
    ).toEqual([])
    const story = await choose({ noOffer: true })
    expect(
      campaignDirectionIssues(story, approved, story.objective, null, null)
    ).toHaveLength(1)
  })
})
