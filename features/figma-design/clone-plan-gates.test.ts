// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  categoryMapDigest,
  checkClonePlan,
  descriptionSimilarity,
  type CloneGateFacts,
  type CloneGatePlan
} from './clone-plan-gates'

const tenant = '11111111-1111-4111-8111-111111111111'
function setup() {
  const facts: CloneGateFacts = {
    tenantId: tenant,
    products: [
      {
        id: 'balm',
        title: 'Grass-Fed Balm',
        priceMinor: 2000,
        compareAtMinor: 2500,
        active: true
      },
      {
        id: 'sun',
        title: 'Sunscreen',
        priceMinor: 3000,
        compareAtMinor: null,
        active: true
      }
    ],
    offer: { percent: 20, code: 'SAVE20', productIds: null, automatic: true },
    approvedClaims: ['Free shipping over $50'],
    categories: {
      tenantId: tenant,
      categories: [
        {
          name: 'Balms',
          productIds: ['balm'],
          evidence: ['catalog:balm type=balm']
        },
        {
          name: 'Sun care',
          productIds: ['sun'],
          evidence: ['catalog:sun type=sunscreen']
        }
      ],
      approval: null
    },
    evidence: {
      referenceDigest: 'a'.repeat(64),
      sections: [
        { sectionId: 's1', category: 'Balms', offerRequired: false },
        { sectionId: 's2', category: 'Sun care', offerRequired: true }
      ],
      productRepeatLimits: {},
      imageRepeatLimits: {},
      complete: true
    }
  }
  facts.categories!.approval = {
    digest: categoryMapDigest(facts.categories!),
    approvedBy: tenant,
    approvedAt: '2026-12-16T00:00:00Z'
  }
  const text = {
    elementId: 'headline',
    role: 'headline' as const,
    text: '20% off',
    productId: null,
    priceMinor: null,
    compareAt: false,
    percent: 20,
    code: null,
    claim: null
  }
  const plan: CloneGatePlan = {
    tenantId: tenant,
    sections: [
      {
        sectionId: 's1',
        products: [{ elementId: 'p1', productId: 'balm' }],
        images: [{ elementId: 'i1', imageId: 'photo-balm' }],
        texts: []
      },
      {
        sectionId: 's2',
        products: [{ elementId: 'p2', productId: 'sun' }],
        images: [],
        texts: [text]
      }
    ],
    unresolved: []
  }
  return { plan, facts, text }
}
const gates = (p: CloneGatePlan, f: CloneGateFacts) =>
  checkClonePlan(p, f).map((e) => e.gate)
describe('Phase 1 hard plan gates', () => {
  it('accepts complete verified plan evidence', () => {
    const { plan, facts } = setup()
    expect(checkClonePlan(plan, facts)).toEqual([])
  })
  it('allows a verified general hero while still refusing missing category evidence and inactive products', () => {
    const { plan, facts } = setup()
    facts.evidence!.sections[0].category = null
    expect(checkClonePlan(plan, facts)).toEqual([])
    facts.products[0].active = false
    expect(gates(plan, facts)).toContain('G2')
    facts.products[0].active = true
    facts.evidence!.sections.splice(0, 1)
    expect(gates(plan, facts)).toContain('G2')
  })
  it('G1 reports every repeat location', () => {
    const { plan, facts } = setup()
    plan.sections[1].products.push({ elementId: 'p3', productId: 'balm' })
    expect(
      checkClonePlan(plan, facts).find((e) => e.gate === 'G1')
    ).toMatchObject({ sectionIds: ['s1', 's2'], elementIds: ['p1', 'p3'] })
  })
  it('G1 permits only the audited repetition count', () => {
    const { plan, facts } = setup()
    plan.sections[0].products.push({ elementId: 'p3', productId: 'balm' })
    facts.evidence!.productRepeatLimits.balm = 2
    expect(gates(plan, facts)).not.toContain('G1')
    plan.sections[0].products.push({ elementId: 'p4', productId: 'balm' })
    expect(gates(plan, facts)).toContain('G1')
  })
  it('G1 permits source-position repeats only at the audited positions', () => {
    const { plan, facts } = setup()
    plan.sections[1].products.push({ elementId: 'p3', productId: 'balm' })
    facts.evidence!.sourceProductRepeats = [
      [
        { sectionId: 's1', elementId: 'p1' },
        { sectionId: 's2', elementId: 'p3' }
      ]
    ]
    expect(gates(plan, facts)).not.toContain('G1')
    plan.sections[1].products[1].elementId = 'unverified'
    expect(gates(plan, facts)).toContain('G1')
    plan.sections[1].products[1] = { elementId: 'p1', productId: 'balm' }
    expect(gates(plan, facts)).toContain('G1')
  })
  it('G1 rejects repeated images independently from product records', () => {
    const { plan, facts } = setup()
    plan.sections[1].images.push({ elementId: 'i2', imageId: 'photo-balm' })
    expect(gates(plan, facts)).toContain('G1')
  })
  it('G1 rejects the same product pair across sections', () => {
    const { plan, facts } = setup()
    plan.sections[0].products.push({ elementId: 'sun1', productId: 'sun' })
    plan.sections[1].products.push({ elementId: 'balm2', productId: 'balm' })
    facts.evidence!.productRepeatLimits = { balm: 2, sun: 2 }
    expect(
      checkClonePlan(plan, facts).some((e) =>
        e.reason.includes('same product pair')
      )
    ).toBe(true)
  })
  it('G2 rejects balm in sun care even if the model likes it', () => {
    const { plan, facts } = setup()
    plan.sections[1].products = [{ elementId: 'bad', productId: 'balm' }]
    expect(checkClonePlan(plan, facts)).toContainEqual(
      expect.objectContaining({
        gate: 'G2',
        sectionIds: ['s2'],
        reason: expect.stringContaining(
          'Grass-Fed Balm does not have approved membership in Sun care'
        )
      })
    )
  })
  it('G2 blocks an unapproved map', () => {
    const { plan, facts } = setup()
    facts.categories!.approval = null
    expect(gates(plan, facts)).toContain('G2')
  })
  it('G2 invalidates an approval after membership changes', () => {
    const { plan, facts } = setup()
    facts.categories!.categories[1].productIds.push('balm')
    expect(
      checkClonePlan(plan, facts).some((e) =>
        e.reason.includes('current revision')
      )
    ).toBe(true)
  })
  it('G2 rejects retired and unlisted products', () => {
    const { plan, facts } = setup()
    facts.products[0].active = false
    expect(
      checkClonePlan(plan, facts).some((e) =>
        e.reason.includes('active catalog')
      )
    ).toBe(true)
  })
  it('category digest is stable to membership ordering', () => {
    const { facts } = setup()
    const map = structuredClone(facts.categories!)
    map.categories.reverse()
    expect(categoryMapDigest(map)).toBe(categoryMapDigest(facts.categories!))
  })
  it('rejects cross-tenant config', () => {
    const { plan, facts } = setup()
    facts.categories!.tenantId = '22222222-2222-4222-8222-222222222222'
    expect(() => checkClonePlan(plan, facts)).toThrow('wrong_tenant')
  })
  it.each(['USD', 'TBD', 'lorem ipsum'])('G3 rejects filler %s', (filler) => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [{ ...text, text: filler, percent: null }]
    expect(gates(plan, facts)).toContain('G3')
  })
  it('G3 rejects near duplicate product descriptions', () => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      {
        ...text,
        role: 'description',
        text: 'For your everyday daily care ritual',
        percent: null
      }
    ]
    plan.sections[1].texts.push({
      ...text,
      elementId: 'd2',
      role: 'description',
      text: 'For your everyday daily care routine',
      percent: null
    })
    expect(gates(plan, facts)).toContain('G3')
  })
  it('G3 keeps different specific descriptions', () => {
    expect(
      descriptionSimilarity(
        'Gentle cleansing soap for hands',
        'Sun protection for warm days'
      )
    ).toBeLessThan(0.7)
  })
  it('G3 catches a name broken across a line', () => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      { ...text, text: 'Grass-\nFed Balm', percent: null }
    ]
    expect(gates(plan, facts)).toContain('G3')
  })
  it('G3 allows a catalog hyphen within a line', () => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      { ...text, text: 'Grass-Fed Balm', percent: null }
    ]
    expect(gates(plan, facts)).not.toContain('G3')
  })
  it.each([1999, 2100])('G9 rejects wrong price %s', (priceMinor) => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      {
        ...text,
        text: '$19.99',
        role: 'price',
        percent: null,
        productId: 'balm',
        priceMinor
      }
    ]
    expect(gates(plan, facts)).toContain('G9')
  })
  it.each([2000, 1600])(
    'G9 allows catalog or approved discounted price %s',
    (priceMinor) => {
      const { plan, facts, text } = setup()
      plan.sections[0].texts = [
        { ...text, role: 'price', percent: null, productId: 'balm', priceMinor }
      ]
      expect(gates(plan, facts)).not.toContain('G9')
    }
  )
  it('G9 limits discounted prices to offer products', () => {
    const { plan, facts, text } = setup()
    facts.offer!.productIds = ['sun']
    plan.sections[0].texts = [
      {
        ...text,
        role: 'price',
        percent: null,
        productId: 'balm',
        priceMinor: 1600
      }
    ]
    expect(gates(plan, facts)).toContain('G9')
  })
  it('G9 rejects invented compare-at prices', () => {
    const { plan, facts, text } = setup()
    plan.sections[1].texts.push({
      ...text,
      elementId: 'price',
      role: 'price',
      percent: null,
      productId: 'sun',
      priceMinor: 4000,
      compareAt: true
    })
    expect(gates(plan, facts)).toContain('G9')
  })
  it('G9 accepts verified compare-at price', () => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      {
        ...text,
        role: 'price',
        percent: null,
        productId: 'balm',
        priceMinor: 2500,
        compareAt: true
      }
    ]
    expect(gates(plan, facts)).not.toContain('G9')
  })
  it('G9 rejects competitor discount and code', () => {
    const { plan, facts } = setup()
    Object.assign(plan.sections[1].texts[0], { percent: 25, code: 'THEIRS25' })
    expect(
      checkClonePlan(plan, facts).filter((e) => e.gate === 'G9').length
    ).toBeGreaterThanOrEqual(2)
  })
  it('G9 requires approved offer in a reference offer headline', () => {
    const { plan, facts } = setup()
    Object.assign(plan.sections[1].texts[0], {
      text: 'Skin first',
      percent: null
    })
    expect(
      checkClonePlan(plan, facts).some((e) => e.reason.includes('slogan'))
    ).toBe(true)
  })
  it('G9 never invents an offer when none is approved', () => {
    const { plan, facts } = setup()
    facts.offer = null
    plan.sections[1].texts = []
    expect(gates(plan, facts)).not.toContain('G9')
  })
  it('G9 rejects unsupported claims and accepts exact approved facts', () => {
    const { plan, facts, text } = setup()
    plan.sections[0].texts = [
      { ...text, percent: null, claim: 'Guaranteed results' }
    ]
    expect(gates(plan, facts)).toContain('G9')
    plan.sections[0].texts[0].claim = 'Free shipping over $50'
    expect(gates(plan, facts)).not.toContain('G9')
  })
  it('blocks missing semantic evidence instead of treating null as a pass', () => {
    const { plan, facts } = setup()
    facts.evidence = null
    expect(gates(plan, facts)).toEqual(
      expect.arrayContaining(['G1', 'G2', 'G9'])
    )
  })
  it('blocks explicit unresolved mapping', () => {
    const { plan, facts } = setup()
    plan.unresolved = [{ sectionId: 's1', reason: 'unassigned price' }]
    expect(checkClonePlan(plan, facts)).toContainEqual(
      expect.objectContaining({
        gate: 'G9',
        step: 'HUMAN',
        reason: expect.stringContaining('unassigned price')
      })
    )
  })
})
