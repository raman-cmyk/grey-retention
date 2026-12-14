import { describe, expect, it } from 'vitest'
import { campaignPlanSchema } from './contracts'
import { sequencePurpose } from './creation'
import {
  brandStyleOf,
  datePlan,
  emailTypeOf,
  findPlaybook,
  hasVariant,
  touchpointsOf,
  variantStyles,
  intensities,
  leadDays,
  playbookCategories,
  playbooks,
  searchPlaybooks,
  touchpointsFor
} from './playbooks'
import { sequenceBrief } from './sequence-brief'

describe('sequence library', () => {
  it('has unique, link-safe ids', () => {
    const ids = playbooks.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it.each(
    playbooks.flatMap((p) =>
      (['general', ...variantStyles(p)] as const).map(
        (style) => [`${p.id} (${style})`, p, style] as const
      )
    )
  )('%s works at every intensity and fits a GROS plan', (_, p, style) => {
    expect(touchpointsOf(p, style).some((tp) => tp.day === 0)).toBe(true)
    const sizes = intensities.map((i) => touchpointsFor(p, i.id, style).length)
    expect(sizes[0]).toBeGreaterThanOrEqual(2)
    expect(sizes[0]).toBeLessThanOrEqual(sizes[1])
    expect(sizes[1]).toBeLessThanOrEqual(sizes[2])
    // Every touchpoint must be something GROS can save as a plan row.
    const plan = datePlan(
      touchpointsFor(p, 'aggressive'),
      '2027-03-01',
      '2027-01-01'
    )
    expect(
      campaignPlanSchema.safeParse({
        title: p.name,
        campaigns: plan.map((tp) => ({
          date: tp.date,
          title: tp.title,
          channel: tp.channel,
          goal: tp.goal,
          reference: null
        }))
      }).success
    ).toBe(true)
  })

  it('fills every category and has a popular row', () => {
    for (const c of playbookCategories)
      expect(searchPlaybooks('', c.id).length).toBeGreaterThan(0)
    expect(searchPlaybooks('', 'popular').length).toBeGreaterThanOrEqual(4)
    expect(searchPlaybooks('', 'all')).toHaveLength(playbooks.length)
  })

  it('searches names and keywords across every category', () => {
    expect(
      searchPlaybooks('black friday', 'popular').map((p) => p.id)
    ).toContain('bfcm')
    expect(searchPlaybooks('waitlist', 'loyalty').map((p) => p.id)).toContain(
      'restock'
    )
    expect(searchPlaybooks('zzz nothing', 'all')).toHaveLength(0)
  })

  it('finds a sequence by id, or by name for older links', () => {
    expect(findPlaybook('restock')?.name).toBe('Restock')
    expect(findPlaybook('Sale or event')?.id).toBe('sale-event')
    expect(findPlaybook('valentines day')?.id).toBe('valentines')
    expect(findPlaybook('nope')).toBeUndefined()
    expect(sequencePurpose.safeParse('Product drop').data).toBe('product-drop')
    expect(sequencePurpose.safeParse('flash-sale').data).toBe('flash-sale')
    expect(sequencePurpose.safeParse('Unknown').success).toBe(false)
  })

  it('dates touchpoints around the anchor and flags the past', () => {
    const drop = findPlaybook('product-drop')!
    expect(leadDays(drop)).toBe(7)
    const plan = datePlan(
      touchpointsFor(drop, 'light'),
      '2026-12-10',
      '2026-12-08'
    )
    expect(plan[0]).toMatchObject({ day: -3, date: '2026-12-07', past: true })
    expect(plan.at(-1)).toMatchObject({
      day: 3,
      date: '2026-12-13',
      past: false
    })
  })
})

describe('sequences by kind of store', () => {
  it('tells a streetwear label from other fashion and beauty stores', () => {
    expect(
      brandStyleOf(
        'apparel',
        'Sells streetwear hoodies and tees in limited drops'
      )
    ).toBe('streetwear')
    expect(brandStyleOf('apparel', 'Sells linen dresses and knitwear')).toBe(
      'fashion'
    )
    expect(brandStyleOf('skincare', 'Sells tallow balm')).toBe('beauty')
    expect(brandStyleOf(null, 'A skate brand making graphic tees')).toBe(
      'streetwear'
    )
    expect(brandStyleOf('supplements', 'hype drops of gummies')).toBe(
      'wellness'
    )
    expect(brandStyleOf(null, null)).toBe('general')
  })

  it('runs a streetwear collection launch as a drop, not a how-to and a discount', () => {
    const launch = findPlaybook('collection-launch')!
    expect(hasVariant(launch, 'streetwear')).toBe(true)
    const titles = touchpointsFor(launch, 'aggressive', 'streetwear').map(
      (tp) => tp.title
    )
    expect(titles).toEqual(
      expect.arrayContaining([
        'Lookbook',
        'Drops tomorrow',
        'Shop the drop',
        'Last sizes'
      ])
    )
    expect(titles).not.toContain('How to use it')
    expect(titles.join(' ')).not.toMatch(/offer|discount/i)
    expect(
      touchpointsFor(launch, 'aggressive', 'beauty').map((tp) => tp.title)
    ).toContain('How to use it')
  })

  it('names the kind of library email each touchpoint should look like', () => {
    const launch = findPlaybook('collection-launch')!
    const of = (title: string, style: 'general' | 'streetwear' = 'general') =>
      emailTypeOf(
        touchpointsOf(launch, style).find((tp) => tp.title === title)!,
        launch
      )
    expect(of('Meet the collection')).toBe('collection')
    expect(of('How to use it')).toBe('education')
    expect(of('Tell the story')).toBe('story')
    expect(of('How it’s being worn', 'streetwear')).toBe('social_proof')
  })
})

describe('sequence brief', () => {
  it('gives GROS the exact dates, formats, references and skips', () => {
    const drop = findPlaybook('product-drop')!
    const plan = datePlan(
      touchpointsFor(drop, 'light'),
      '2026-12-10',
      '2026-12-08'
    )
    const reveal = plan.findIndex((tp) => tp.title === 'The reveal')
    const ref = '11111111-1111-4111-8111-111111111111'
    const brief = sequenceBrief({
      playbook: drop,
      intensity: 'light',
      anchorDate: '2026-12-10',
      touchpoints: plan,
      references: { [reveal]: ref },
      holidays: []
    })
    expect(brief).toContain('Set up a Product drop sequence')
    expect(brief).toContain('Intensity: Light. Drop day: 2026-12-10.')
    expect(brief).toContain(
      `2026-12-10 · Designed email · The reveal: Full reveal with a direct link to buy. Reference: ${ref}.`
    )
    expect(brief).toContain('2026-12-13 · SMS · Last chance')
    expect(brief).not.toContain('Build anticipation')
    expect(brief).toContain('1 earlier touchpoint was skipped')
    expect(brief).toContain('No scheduling or sending.')
    expect(
      sequenceBrief({
        playbook: drop,
        intensity: 'light',
        anchorDate: '2026-12-10',
        touchpoints: plan,
        references: {},
        style: 'Streetwear and hype drops',
        holidays: []
      })
    ).toContain('Store type: Streetwear and hype drops')
  })
})
