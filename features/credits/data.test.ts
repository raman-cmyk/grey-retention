import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientRequestContext } from '@/features/auth/domain/types'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
const buying = vi.hoisted(() => ({ for: vi.fn(async () => 'open') }))
vi.mock('./buying', () => ({ buyingFor: buying.for }))
import { creditRefusal, planningRefusal } from './data'
import type { CreditDb } from './rpc'

const context = {
  tenantId: 'store-1',
  tenantRole: 'owner'
} as ClientRequestContext
const db = (over: object | null) => {
  const rpc = vi.fn(async () =>
    over
      ? {
          data: {
            plan: 'Starter',
            endsAt: null,
            includedMicro: 30_000_000,
            freeLeftMicro: 0,
            boughtLeftMicro: 0,
            dailyLimitMicro: 10_000_000,
            usedMicro: 0,
            stop: null,
            planOpen: true,
            added: [],
            ...over
          },
          error: null
        }
      : { data: null, error: { code: '42501' } }
  )
  return { rpc } as unknown as CreditDb
}

beforeEach(() => {
  buying.for.mockClear()
})

describe('the credit check before AI work', () => {
  it('lets a store with credits go on without asking who can buy', async () => {
    expect(await creditRefusal(db({}), context)).toBeNull()
    expect(await planningRefusal(db({}), context)).toBeNull()
    expect(buying.for).not.toHaveBeenCalled()
  })

  it('says what this person can do when credits ran out', async () => {
    for (const check of [creditRefusal, planningRefusal])
      expect(await check(db({ stop: 'empty' }), context)).toBe(
        'You are out of GROS credits. Buy more in Settings, under Credits.'
      )
    buying.for.mockResolvedValueOnce('closed')
    expect(await creditRefusal(db({ stop: 'empty' }), context)).toBe(
      'You are out of GROS credits. Ask GROS support for more.'
    )
  })

  it('stops planning when the plan ended, whatever credits are left', async () => {
    const ended = { planOpen: false, boughtLeftMicro: 9_000_000 }
    expect(await planningRefusal(db(ended), context)).toBe(
      'Your plan has ended. Ask GROS support to start it again.'
    )
    // An email's own command says it for emails.
    expect(await creditRefusal(db(ended), context)).toBeNull()
  })

  it('never blocks when credits cannot be read', async () => {
    expect(await creditRefusal(db(null), context)).toBeNull()
    expect(await planningRefusal(db(null), context)).toBeNull()
  })
})
