import { describe, expect, it, vi } from 'vitest'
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
  it('takes people who bought as he says, readers or not', () => {
    const p = read({ include: [rule('purchased', { at_least: 2 })] })
    expect(p.who).toEqual(['have ever placed at least 2 orders'])
    expect(p.segment.name).toBe('Repeat buyers')
    expect(p.segment.include).toHaveLength(1)
    for (const bought of [
      rule('purchased_between', { from: '2026-12-20', to: '2026-12-27' }),
      rule('bought_product', { products: ['Clay Mask'] }),
      rule('spent', { at_least: 100 })
    ])
      expect(read({ include: [bought] }).segment.include).toHaveLength(1)
    const quiet = rule('engaged', {
      action: 'opened_or_clicked',
      within_days: 365
    })
    expect(
      read({ include: [rule('purchased')], exclude: [quiet] }).not
    ).toHaveLength(1)
  })

  it('shows the engaged rule it adds for anyone else', () => {
    const viewed = rule('viewed', { within_days: 30 })
    const p = read({ include: [viewed] })
    expect(p.who.at(-1)).toBe('opened or clicked an email in the last 90 days')
    expect(p.segment.name).toBe('Repeat buyers')
    const quiet = (days: number) =>
      heard({
        include: [viewed],
        exclude: [
          rule('engaged', { action: 'opened_or_clicked', within_days: days })
        ]
      })
    expect(proposeSegment(quiet(90), 'email', [])).toMatchObject({
      who: [expect.anything(), expect.stringContaining('180 days')]
    })
    expect(proposeSegment(quiet(365), 'email', [])).toEqual({
      error: expect.stringContaining('180 days')
    })
  })

  it('keeps his own engaged rule and adds none', () => {
    const p = read({
      include: [rule('engaged', { action: 'clicked', within_days: 30 })]
    })
    expect(p.segment.include).toHaveLength(1)
  })

  it('does not count an old open as engaged', () => {
    const p = read({
      include: [rule('engaged', { action: 'opened', within_days: 365 })]
    })
    expect(p.who).toHaveLength(2)
  })

  it('takes "everyone except" as engaged people without that group', () => {
    const p = read({ exclude: [rule('purchased', { within_days: 30 })] })
    expect(p.who).toEqual(['opened or clicked an email in the last 90 days'])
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

  it('keeps “bought from the 20th” open for orders still to come', () => {
    const p = read({
      include: [rule('purchased_between', { from: '2026-12-20' })]
    })
    expect(p.segment.include).toEqual([
      { kind: 'purchased_between', from: '2026-12-20', to: null }
    ])
    expect(p.who).toEqual(['placed an order on or after December 20, 2026'])
  })

  it('says what no rule can express, and never makes the rest of it', () => {
    expect(
      proposeSegment(
        heard({
          include: [rule('purchased')],
          left_out: 'Birthdays are not known.'
        }),
        'email',
        []
      )
    ).toEqual({ error: expect.stringContaining('Birthdays are not known.') })
    expect(
      proposeSegment(
        heard({ left_out: 'Birthdays are not known.' }),
        'email',
        []
      )
    ).toEqual({ error: expect.stringContaining('Birthdays are not known.') })
    expect(proposeSegment('words', 'email', [])).toHaveProperty('error')
  })

  it('never becomes the default of another campaign', () => {
    const p = read({
      name: 'Engaged 90 days buyers',
      include: [rule('purchased')]
    })
    expect(p.segment.name).toBe('Engaged buyers')
    expect(defaultAudience([{ id: 'Made', label: p.segment.name }])).toBe('')
  })

  it('leaves an SMS segment without email rules', () => {
    const p = read({ include: [rule('viewed', { within_days: 30 })] }, 'sms')
    expect(p.who).toHaveLength(1)
  })

  it('keeps every name short and free of quotes', () => {
    const segment = safeSegment(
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
