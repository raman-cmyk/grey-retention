import { describe, expect, it } from 'vitest'
import type { CampaignCard } from './contracts'
import {
  madeFrom,
  movedPlan,
  newPlanned,
  planChoices,
  planMissing,
  planSetup,
  shorterPlan,
  type Planned,
  type PlanOptions
} from './month-board'
import { setupInputSchema, type SetupRow } from './setup-contract'

const options = {
  products: [
    { id: 'p1', title: 'Linen Sheets' },
    { id: 'p2', title: 'Towels' }
  ],
  audiences: [
    { id: 'VIP', label: 'VIP customers' },
    { id: 'Engaged90', label: 'Engaged 90 days' }
  ],
  offers: [{ code: 'WINTER15', percent: 15 }]
} as PlanOptions
const planned = (more: Partial<Planned> = {}): Planned => ({
  date: '2027-02-09',
  title: 'New sheets',
  channel: 'email_design',
  goal: 'Show the sheets.',
  reference: null,
  kind: 'sales',
  products: ['linen  sheets'],
  offer: 'winter15',
  audience: 'VIP customers',
  ...more
})

describe('CAMP-MONTH-001: the plan as a list', () => {
  it('finds the store’s own names, and never guesses an unknown one', () => {
    expect(planChoices(planned(), options)).toEqual({
      productIds: ['p1'],
      offer: 'WINTER15',
      audience: 'VIP'
    })
    expect(
      planChoices(planned({ products: ['Candles'], offer: 'FAKE' }), options)
    ).toMatchObject({ productIds: [], offer: null })
  })
  it('says what stops an email', () => {
    const missing = (more: Partial<Planned>) =>
      planMissing(planned(more), options, '2027-01-20')
    expect(missing({})).toBeNull()
    expect(missing({ date: '2027-01-20' })).toBe('Choose a later day')
    expect(missing({ offer: 'FAKE' })).toBe('FAKE is not one of your codes')
    expect(missing({ audience: 'Whales' })).toBe(
      'Whales is not one of your segments'
    )
    expect(missing({ products: ['Candles'] })).toBe(
      'Candles is not in your store'
    )
    expect(missing({ products: [] })).toBe('Choose a product')
    expect(missing({ products: [], kind: 'story' })).toBe(
      'Choose a design or a product'
    )
    expect(
      missing({ products: [], kind: 'story', channel: 'email_text' })
    ).toBeNull()
  })
  it('makes a setup the server accepts', () => {
    expect(setupInputSchema.parse(planSetup(planned(), options))).toMatchObject(
      {
        mode: 'single',
        date: '2027-02-09',
        productIds: ['p1'],
        offerCode: 'WINTER15',
        audience: 'VIP'
      }
    )
  })
  it('knows an email that was made, also when others have its day', () => {
    const made = (title: string, state: SetupRow['state']) => ({
      state,
      input: planSetup(planned({ title }), options)
    })
    expect(madeFrom(planned(), [made('New sheets', 'draft')])).toBeUndefined()
    expect(madeFrom(planned(), [made('Other', 'submitted')])).toBeUndefined()
    expect(madeFrom(planned(), [made('new sheets', 'submitted')])).toBeDefined()
  })
  it('follows an idea he moved on the calendar', () => {
    const card = {
      chat: 'chat',
      title: 'New sheets',
      planned: '2027-02-09',
      date: '2027-02-12',
      move: { kind: 'plan' }
    } as unknown as CampaignCard
    expect(movedPlan([planned()], [card], 'chat')[0]!.date).toBe('2027-02-12')
    expect(movedPlan([planned()], [card], 'other')[0]!.date).toBe('2027-02-09')
  })
  it('adds an email on the next free day', () => {
    const days = { from: '2027-02-09', to: '2027-02-28' }
    expect(newPlanned([planned()], days, options).date).toBe('2027-02-10')
  })
  it('shortens a long plan without dropping an email', () => {
    let now = Array.from({ length: 16 }, () =>
      planned({ goal: 'x'.repeat(180) })
    )
    shorterPlan(
      now,
      () => JSON.stringify(now).length < 4500,
      (next) => (now = next)
    )
    expect(now).toHaveLength(16)
    expect(JSON.stringify(now).length).toBeLessThan(4500)
  })
})
