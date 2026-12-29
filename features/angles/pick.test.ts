import { describe, expect, it } from 'vitest'
import type { AngleKind } from './words'
import type { Angle } from './view'
import {
  angleLayouts,
  angleNamed,
  angleRoles,
  approvedAngle,
  neighbourAngles,
  nextAngles,
  nicheFits,
  pickAngle,
  productFits,
  type AngledEmail
} from './pick'

const angle = (
  id: string,
  words: string,
  over: Partial<Angle> = {}
): Angle => ({
  id,
  words,
  kind: 'other' as AngleKind,
  niche: null,
  state: 'approved',
  revision: 2,
  proof: '12 ads · $1,000 spent · 40 purchases · 3.0 ROAS',
  bySales: true,
  weight: 1,
  ...over
})
const main = angle('main', 'One pan replaces five pots', { kind: 'replaces' })
const support = angle('support', 'Made from one block of steel')
const test = angle('test', 'Lasts a whole lifetime', { bySales: false })
const three = [main, support, test]
const day = (n: number) =>
  new Date(Date.parse('2027-01-01T10:00:00Z') + n * 86_400_000).toISOString()
const email = (n: number, over = {}) => ({
  sendAt: day(n),
  audience: 'Engaged 90 days',
  product: 'Iron Pan',
  ...over
})
const used = (n: number, angleId: string | null, picked = true) => ({
  at: day(n),
  angleId,
  picked
})
/** Emails one after another, each picked on the ones before it. */
function run(count: number, angles = three, over = {}) {
  const timeline: AngledEmail[] = []
  for (let n = 0; n < count; n++)
    timeline.push(
      used(
        n,
        pickAngle({ angles, email: email(n, over), timeline, catalog: [] })
          ?.angle.id ?? null
      )
    )
  return timeline.map((e) => e.angleId)
}

describe('which approved angle an email gets (ANGLE-002)', () => {
  it('gives about 50% main, 30% supporting and 20% test, never one twice in a row', () => {
    for (const count of [10, 40]) {
      const ids = run(count)
      const share = (id: string) => ids.filter((i) => i === id).length / count
      expect(share('main')).toBeCloseTo(0.5, 1)
      expect(share('support')).toBeCloseTo(0.3, 1)
      expect(share('test')).toBeCloseTo(0.2, 1)
      ids.forEach((id, i) => expect(id).not.toBe(ids[i + 1]))
    }
  })

  it('with one approved angle leaves every other email as it is today', () => {
    expect(run(5, [main])).toEqual(['main', null, 'main', null, 'main'])
  })

  it('has a main, a supporting and a test angle whatever is proven', () => {
    const roles = (proven: boolean[]) => [
      ...angleRoles(
        proven.map((bySales, i) =>
          angle(`${i}`, `Reason number ${i}`, { bySales })
        )
      ).values()
    ]
    expect(roles([])).toEqual([])
    expect(roles([true])).toEqual(['main'])
    expect(roles([true, true])).toEqual(['main', 'supporting'])
    expect(roles([true, false])).toEqual(['main', 'test'])
    expect(roles([true, true, true])).toEqual(['main', 'supporting', 'test'])
    expect(roles([false, false, false])).toEqual(['main', 'supporting', 'test'])
    expect(roles([true, true, false, false])).toEqual([
      'main',
      'supporting',
      'test',
      'test'
    ])
  })

  it('looks at the email before and the one after, sent or planned', () => {
    const timeline = [
      used(0, 'main', false),
      used(4, 'support'),
      used(9, 'main')
    ]
    expect([...neighbourAngles(day(2), timeline)].sort()).toEqual([
      'main',
      'support'
    ])
    expect(
      pickAngle({ angles: three, email: email(2), timeline, catalog: [] })
        ?.angle.id
    ).toBe('test')
    // An email without an angle in between makes it free again.
    expect(neighbourAngles(day(2), [...timeline, used(1, null)])).toEqual(
      new Set(['support'])
    )
    // Without a date it follows the one decided last, the first listed.
    expect(neighbourAngles(null, [used(4, 'support'), ...timeline])).toEqual(
      new Set(['support'])
    )
    expect(neighbourAngles(null, [])).toEqual(new Set())
    // One without a date stands next to no other.
    expect(
      neighbourAngles(day(2), [{ at: null, angleId: 'test', picked: true }])
    ).toEqual(new Set())
    // Two emails on one day are one moment.
    expect(
      neighbourAngles(day(2), [
        { at: '2027-01-03T18:00:00Z', angleId: 'test', picked: true },
        { at: '2027-01-02T09:00:00Z', angleId: 'main', picked: true },
        { at: '2027-01-02T12:00:00Z', angleId: null, picked: false }
      ])
    ).toEqual(new Set(['test', 'main']))
  })

  it('never uses one that is not approved, or that reads as a claim', () => {
    const angles = [
      { ...main, state: 'suggested' as const },
      angle('claim', 'Heals eczema in one week')
    ]
    expect(
      pickAngle({ angles, email: email(0), timeline: [], catalog: [] })
    ).toBeNull()
  })

  it('never gives a niche angle to a broad segment', () => {
    const niche = angle('niche', 'Light enough for small hands', {
      niche: 'Parents with young kids'
    })
    for (const audience of [
      null,
      'Engaged 90 days',
      'All subscribers',
      'Parents',
      'Engaged 90, not parents with young kids',
      'Everyone except parents with young kids',
      'Excl. parents with young kids',
      'Everyone but parents with young kids',
      'Parents with young kids (suppressed)',
      'All subscribers and parents with young kids',
      'Parents with young kids + engaged 90'
    ])
      expect(
        pickAngle({
          angles: [niche],
          email: email(0, { audience }),
          timeline: [],
          catalog: []
        })
      ).toBeNull()
    expect(nicheFits(niche.niche, 'Engaged 90 - Parent, young kid')).toBe(true)
    expect(nicheFits('Men', 'Women engaged 90')).toBe(false)
    expect(nicheFits('Men', 'Men/Women engaged 90 days')).toBe(false)
    expect(nicheFits('Moms', 'Moms, dads')).toBe(false)
    expect(nicheFits('Moms', 'Moms - 90 days engaged')).toBe(true)
    expect(nicheFits('New moms', 'Moms 90 day engaged')).toBe(false)
    expect(nicheFits('New moms', 'New moms, active 30 days')).toBe(true)
    expect(nicheFits('New customers', 'New subscribers')).toBe(false)
    expect(nicheFits('Everyone', 'Engaged 90 days')).toBe(false)
  })

  it('picks the product first: an angle of another product is left out', () => {
    const catalog = ['Iron Pan (10 inch) - Black', 'Steel Kettle', 'Oak Board']
    expect(productFits('The only pan you need', 'Steel Kettle', catalog)).toBe(
      false
    )
    expect(productFits('The only pan you need', 'Iron Pan', catalog)).toBe(true)
    // What it is made of is no product, though another title says it too.
    expect(
      productFits('Made from one block of steel', 'Iron Pan', catalog)
    ).toBe(true)
    expect(
      productFits('The only pan you need', 'Oak Board', [
        'Oak Board',
        'Iron Pan Gift Set for Beginners'
      ])
    ).toBe(false)
    // What it replaces is not the product, and a general reason fits all.
    expect(
      productFits('One board replaces three pans', 'Oak Board', catalog)
    ).toBe(true)
    expect(
      productFits('One tool replaces three pans', 'Steel Kettle', catalog)
    ).toBe(true)
    expect(productFits('Lasts a whole lifetime', 'Steel Kettle', catalog)).toBe(
      true
    )
  })

  it('keeps the angle of an email that is made again', () => {
    const input = { angles: three, email: email(3), timeline: [], catalog: [] }
    expect(pickAngle({ ...input, keep: 'test' })?.angle.id).toBe('test')
    expect(
      pickAngle({ ...input, keep: 'test', timeline: [used(2, 'test')] })?.angle
        .id
    ).toBe('main')
  })

  it('knows an approved angle in the owner’s own words', () => {
    expect(
      angleNamed('Use “One pan replaces five pots!” for new buyers', three)?.id
    ).toBe('main')
    // Nearly the same, as GROS writes a goal in the chat.
    expect(
      angleNamed('Show the one pan that replaces five pots', three)?.id
    ).toBe('main')
    expect(angleNamed('Tell the founder’s story', three)).toBeNull()
    expect(
      angleNamed('Don’t say one pan replaces five pots again', three)
    ).toBeNull()
    expect(
      angleNamed(
        'One pan replaces five pots. Don’t mention shipping\nNot too long',
        three
      )?.id
    ).toBe('main')
    expect(
      angleNamed(main.words, [{ ...main, state: 'suggested' as const }])
    ).toBeNull()
  })

  it('suits the design to the angle and marks the proof as the brand’s own', () => {
    expect(
      (['ingredients', 'replaces', 'reviews', 'founder', 'other'] as const).map(
        (k) => angleLayouts[k]?.layout ?? null
      )
    ).toEqual(['breakdown', 'comparison', 'reviews', 'plain_letter', null])
    expect(approvedAngle({ angle: main, role: 'main' })).toMatchObject({
      words: main.words,
      proof: main.proof,
      layout: 'comparison'
    })
  })

  it('says which come next, in order, for a plan made in the chat', () => {
    const niche = angle('niche', 'Light enough for small hands', {
      niche: 'Kids'
    })
    const next = nextAngles([...three, niche], [used(0, 'main')], 6)
    expect(next[0]).not.toBe('main')
    expect(next).not.toContain('niche')
    next.forEach((id, i) => expect(id).not.toBe(next[i + 1]))
    expect(nextAngles([main], [], 3)).toEqual(['main', null, 'main'])
  })
})
