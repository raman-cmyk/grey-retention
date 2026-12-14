import { describe, expect, it } from 'vitest'
import { findPlaybook } from './playbooks'
import {
  designPicks,
  designScore,
  type SequenceDesign
} from './sequence-design-match'

const email = (
  id: string,
  over: Partial<SequenceDesign> = {}
): SequenceDesign => ({
  id,
  subject: id,
  brand: 'Fixture brand',
  followed: false,
  industry: 'apparel',
  emailType: 'sale',
  season: 'none',
  offerType: 'percent_off',
  html: '<p>design</p>',
  ...over
})

describe('designs for a sequence', () => {
  it('shows only Black Friday emails for Black Friday', () => {
    const bf = findPlaybook('bfcm')!
    expect(designScore(email('plain sale'), bf, 'sale', 'apparel')).toBe(0)
    expect(
      designScore(
        email('bf', { season: 'black_friday' }),
        bf,
        'sale',
        'apparel'
      )
    ).toBeGreaterThan(0)
    expect(
      designScore(
        email('cyber', { season: 'cyber_monday', emailType: 'announcement' }),
        bf,
        'sale',
        null
      )
    ).toBeGreaterThan(0)
  })

  it('keeps other sequences to their own kinds of email', () => {
    const restock = findPlaybook('restock')!
    expect(designScore(email('sale'), restock, 'restock', 'apparel')).toBe(0)
    expect(
      designScore(
        email('back', { emailType: 'restock' }),
        restock,
        'restock',
        'apparel'
      )
    ).toBeGreaterThan(0)
  })

  it('ranks the touchpoint’s own kind and the store’s industry first', () => {
    const launch = findPlaybook('collection-launch')!
    const items = [
      email('other industry launch', {
        emailType: 'collection',
        industry: 'skincare'
      }),
      email('same industry launch', { emailType: 'collection' }),
      email('same industry education', { emailType: 'education' }),
      email('unrelated', { emailType: 'newsletter' })
    ]
    expect(
      designPicks(items, launch, 'collection', 'apparel').map((d) => d.id)
    ).toEqual(['same industry launch', 'other industry launch'])
    // A how-to email suits the how-to touchpoint best.
    expect(designPicks(items, launch, 'education', 'apparel')[0]?.id).toBe(
      'same industry education'
    )
  })

  it('offers each email fresh designs before repeating one', () => {
    const sale = findPlaybook('sale-event')!
    const items = Array.from({ length: 6 }, (_, i) => email(`sale ${i}`))
    const first = designPicks(items, sale, 'sale', 'apparel')
    const second = designPicks(
      items,
      sale,
      'sale',
      'apparel',
      new Set(first.map((d) => d.id))
    )
    expect(first).toHaveLength(4)
    expect(second.slice(0, 2).map((d) => d.id)).toEqual(['sale 4', 'sale 5'])
  })
})
