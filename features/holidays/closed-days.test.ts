import { describe, expect, it } from 'vitest'
import {
  closedDates,
  closedWords,
  openDay,
  readClosedDays
} from './closed-days'

const db = (result: unknown, calls: unknown[][] = []) => {
  const chain: Record<string, unknown> = {
    then: (done: (value: unknown) => unknown) =>
      Promise.resolve(result).then(done)
  }
  for (const name of ['from', 'select', 'eq', 'gte', 'order', 'limit'])
    chain[name] = (...args: unknown[]) => {
      calls.push([name, ...args])
      return chain
    }
  return chain
}

describe('closed days', () => {
  it('lists each closed day of a window once', () => {
    expect(
      closedDates(
        [
          { from: '2026-12-28', to: '2027-01-02' },
          { from: '2027-01-02', to: '2027-01-03' },
          { from: '2027-01-14', to: '2027-02-20' }
        ],
        '2027-01-01',
        '2027-01-15'
      )
    ).toEqual([
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-14',
      '2027-01-15'
    ])
    expect(closedDates([], '2027-01-01', '2027-01-15')).toEqual([])
    expect(closedWords({ from: '2027-01-03', to: '2027-01-10' })).toBe(
      'Sun 3 January to Sun 10 January 2027'
    )
  })

  it('moves a suggested day to the first one he is open', () => {
    const closed = [
      { from: '2027-01-06', to: '2027-01-08' },
      { from: '2027-01-03', to: '2027-01-05' }
    ]
    expect(openDay('2027-01-03', closed)).toBe('2027-01-09')
    expect(openDay('2027-01-02', closed)).toBe('2027-01-02')
    expect(openDay('2027-01-03', null)).toBe('2027-01-03')
  })

  it('reads this store’s days that are not over', async () => {
    const calls: unknown[][] = []
    expect(
      await readClosedDays(
        db(
          {
            data: [{ id: 'a', starts_on: '2027-01-03', ends_on: '2027-01-10' }],
            error: null
          },
          calls
        ),
        'tenant',
        '2027-01-05'
      )
    ).toEqual([{ id: 'a', from: '2027-01-03', to: '2027-01-10' }])
    expect(calls).toContainEqual(['eq', 'tenant_id', 'tenant'])
    expect(calls).toContainEqual(['gte', 'ends_on', '2027-01-05'])
  })

  it('never says "none" for a failed read, only before the table exists', async () => {
    await expect(
      readClosedDays(
        db({ data: null, error: { code: '57014' } }),
        'tenant',
        '2027-01-05'
      )
    ).rejects.toMatchObject({ code: 'closed_days_unreadable' })
    expect(
      await readClosedDays(
        db({ data: null, error: { code: 'PGRST205' } }),
        'tenant',
        '2027-01-05'
      )
    ).toEqual([])
  })
})
