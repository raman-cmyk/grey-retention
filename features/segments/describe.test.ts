import { describe, expect, it, vi } from 'vitest'
import {
  safeEngagedName,
  sendableName
} from '@/features/email-replica/campaign-checks'
import { defaultAudience } from '@/features/campaign-workspace/setup-defaults'
import { proposeSegment, safeSegment } from './describe'

vi.mock('server-only', () => ({}))

const rule = (kind: string, more: object = {}) => ({
  kind,
  action: null,
  at_least: null,
  within_days: null,
  from: null,
  to: null,
  products: [],
  countries: [],
  ...more
})
const heard = (more: object) => ({
  name: 'Repeat buyers',
  include: [],
  exclude: [],
  left_out: null,
  ...more
})
const read = (
  more: object,
  channel: 'email' | 'sms' = 'email',
  products = ['Clay Mask', 'Night Serum']
) => {
  const answer = proposeSegment(heard(more), channel, products, 'USD')
  if ('error' in answer) throw new Error(answer.error)
  return answer
}

describe('a described segment (SEG-DESCRIBE-001)', () => {
  it('adds an engaged rule to an email segment and says so in its name', () => {
    const p = read({ include: [rule('purchased', { at_least: 2 })] })
    expect(p.who).toEqual(['have ever placed at least 2 orders'])
    expect(p.added).toBe('opened or clicked an email in the last 90 days')
    expect(p.segment.name).toBe('Repeat buyers · Engaged 90 days')
    expect(p.segment.include).toHaveLength(2)
    expect(safeEngagedName(p.segment.name)).toBe(true)
  })

  it('looks back 180 days for people who went quiet', () => {
    const p = read({
      include: [rule('purchased', { at_least: 1 })],
      exclude: [
        rule('engaged', { action: 'opened_or_clicked', within_days: 90 })
      ]
    })
    expect(p.segment.name).toBe('Repeat buyers · Engaged 180 days')
    expect(p.added).toContain('180 days')
  })

  it('refuses a group that stopped reading long ago', () => {
    const answer = proposeSegment(
      heard({
        include: [rule('purchased', { at_least: 1 })],
        exclude: [
          rule('engaged', { action: 'opened_or_clicked', within_days: 365 })
        ]
      }),
      'email',
      []
    )
    expect(answer).toEqual({ error: expect.stringContaining('180 days') })
  })

  it('keeps his own engaged rule and adds none', () => {
    const p = read({
      include: [rule('engaged', { action: 'clicked', within_days: 30 })]
    })
    expect(p.added).toBeNull()
    expect(p.segment.include).toHaveLength(1)
    expect(p.segment.name).toContain('Engaged 90 days')
  })

  it('does not count an old open as engaged', () => {
    const p = read({
      include: [rule('engaged', { action: 'opened', within_days: 365 })]
    })
    expect(p.added).toContain('90 days')
  })

  it('takes "everyone except" as engaged people without that group', () => {
    const p = read({ exclude: [rule('purchased', { within_days: 30 })] })
    expect(p.who).toEqual([])
    expect(p.added).toContain('90 days')
    expect(p.not).toEqual(['placed an order in the last 30 days'])
  })

  it('names the days of a fixed time, and only the store’s products', () => {
    const p = read({
      include: [
        rule('purchased_between', { from: '2026-12-20', to: '2026-12-27' }),
        rule('bought_product', { products: ['clay  mask'] })
      ]
    })
    expect(p.who).toEqual([
      'placed an order from December 20, 2026 to December 27, 2026',
      'have bought Clay Mask'
    ])
    expect(
      proposeSegment(
        heard({ include: [rule('bought_product', { products: ['Kettle'] })] }),
        'email',
        ['Clay Mask']
      )
    ).toHaveProperty('error')
  })

  it('says what no rule can express, and stops when that is all', () => {
    expect(
      read({
        include: [rule('purchased')],
        left_out: 'Birthdays are not known.'
      }).leftOut
    ).toBe('Birthdays are not known.')
    expect(
      proposeSegment(
        heard({ left_out: 'Birthdays are not known.' }),
        'email',
        []
      )
    ).toEqual({ error: expect.stringContaining('Birthdays are not known.') })
    expect(proposeSegment('words', 'email', [])).toHaveProperty('error')
  })

  it('lets news about an order reach recent buyers who never open', () => {
    const p = read({
      include: [
        rule('purchased_between', { from: '2026-12-20', to: '2026-12-27' })
      ],
      order_update: true
    })
    expect(p.order).toMatchObject({
      on: true,
      segment: {
        name: 'Repeat buyers · Order update',
        include: [
          { kind: 'purchased_between' },
          { kind: 'purchased', atLeast: 1, withinDays: 60 }
        ]
      }
    })
    expect(sendableName(p.order!.segment.name)).toBe(true)
    expect(safeEngagedName(p.order!.segment.name)).toBe(false)
    // The rule stays on unless he says so.
    expect(read({ include: [rule('purchased')] }).order?.on).toBe(false)
  })

  it('makes only the order segment for buyers who never open', () => {
    const p = read({
      include: [rule('purchased', { within_days: 30 })],
      exclude: [
        rule('engaged', { action: 'opened_or_clicked', within_days: 365 })
      ],
      order_update: true
    })
    expect(p.order).toMatchObject({ on: true, only: true })
    expect(p.segment.name).toBe('Repeat buyers · Order update')
    expect(p.not).toHaveLength(1)
  })

  it('never becomes the default of another campaign', () => {
    const p = read({ include: [rule('purchased')] })
    const made = [
      { id: 'Made', label: p.segment.name },
      { id: 'Order', label: p.order!.segment.name }
    ]
    expect(defaultAudience(made)).toBe('')
    expect(
      defaultAudience([...made, { id: 'Own', label: 'G | Engaged 90 Days' }])
    ).toBe('Own')
  })

  it('offers it to buyers only', () => {
    expect(read({ include: [rule('viewed', { within_days: 30 })] }).order).toBe(
      null
    )
    expect(
      read({
        include: [rule('purchased')],
        exclude: [rule('purchased', { within_days: 90 })]
      }).order
    ).toBe(null)
    expect(read({ include: [rule('purchased')] }, 'sms').order).toBe(null)
  })

  it('leaves an SMS segment without email rules', () => {
    const p = read({ include: [rule('purchased')] }, 'sms')
    expect(p.added).toBeNull()
    expect(p.segment.name).toBe('Repeat buyers · SMS')
  })

  it('keeps every name short and free of quotes', () => {
    const { segment } = safeSegment(
      {
        name: `“"VIP" \\ ${'long '.repeat(30)}`.slice(0, 60),
        include: [{ kind: 'purchased', atLeast: 1, withinDays: null }],
        exclude: []
      },
      'email'
    )
    expect(segment.name).not.toMatch(/["\\]/)
    expect(segment.name.length).toBeLessThanOrEqual(58)
  })
})
