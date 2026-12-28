import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({}) }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  ...auth,
  activeTenantCookieName: 'gr-active-tenant'
}))
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => ({ AUTH_MODE: 'supabase' })
}))
vi.mock('./agents', () => ({ editableAgent: () => null }))
vi.mock('./tiers', () => ({ tierModels: () => [] }))

import {
  adjustCredits,
  savePlan,
  setCreditRate,
  setStoreBilling,
  setStorePlan
} from './actions'
import { planStop } from '@/features/email-build/plan-stop'

const store = '00000000-0000-4000-8000-000000000102'
const plan = '00000000-0000-4000-8000-0000000000d1'
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}
const growth = {
  name: ' Growth ',
  price: '$149.00',
  cycleDays: '30',
  emails: '30',
  trialDays: '14',
  budget: '20',
  daily: '2.50',
  description: 'An email most days'
}

let rpc: ReturnType<typeof vi.fn>
beforeEach(() => {
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin'
  })
  rpc = vi.fn(async () => ({ data: plan, error: null }))
  supabase.createClient.mockResolvedValue({ rpc })
})
afterEach(() => vi.clearAllMocks())

describe('savePlan (ADM-PLANS)', () => {
  it('creates a plan in cents and micro-dollars', async () => {
    expect(await savePlan({}, form(growth))).toEqual({
      message: 'Created Growth.'
    })
    expect(rpc).toHaveBeenCalledWith('admin_save_plan', {
      plan: null,
      revision: null,
      plan_name: 'Growth',
      price_minor: 14900,
      cycle_days: 30,
      allocation_micro: 20_000_000,
      daily_micro: 2_500_000,
      emails_per_month: 30,
      trial_days: 14,
      description: 'An email most days',
      active: true
    })
  })

  it('changes a plan with the revision the page showed, and no limit when empty', async () => {
    const answer = await savePlan(
      {},
      form({ ...growth, plan, revision: '3', emails: '', active: 'no' })
    )
    expect(answer.message).toMatch(/next cycle/)
    expect(rpc).toHaveBeenCalledWith(
      'admin_save_plan',
      expect.objectContaining({
        plan,
        revision: 3,
        emails_per_month: null,
        active: false
      })
    )
  })

  it('refuses part cents, a daily limit above the free credits, and too many emails', async () => {
    expect(
      (await savePlan({}, form({ ...growth, price: '1.005' }))).error
    ).toBe('Write the price in whole cents.')
    expect((await savePlan({}, form({ ...growth, daily: '30' }))).error).toBe(
      'The daily limit cannot be above the free credits.'
    )
    expect(
      (await savePlan({}, form({ ...growth, emails: '5000' }))).error
    ).toMatch(/1 to 1,000/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses a comma, an empty price and free credits over $1,000', async () => {
    expect(
      (await savePlan({}, form({ ...growth, price: '49,99' }))).error
    ).toBe('Write the price in dollars with a dot, such as 49.00.')
    expect((await savePlan({}, form({ ...growth, price: '' }))).error).toBe(
      'Write the price in dollars with a dot, such as 49.00.'
    )
    expect(
      (await savePlan({}, form({ ...growth, budget: '1000.01' }))).error
    ).toBe('The free amount is at most $1,000.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when the name is taken', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Plan name taken' }
    })
    expect(await savePlan({}, form(growth))).toEqual({
      error: 'Another plan has this name. Choose another.'
    })
  })
})

describe('store plans and billing (ADM-PLANS)', () => {
  it('starts a plan with a trial', async () => {
    expect(
      await setStorePlan(
        {},
        form({
          store,
          plan,
          billing: 'trial',
          trialDays: '14',
          note: ' Pilot '
        })
      )
    ).toEqual({
      message: 'Saved. A new cycle started now with this plan’s limits.'
    })
    expect(rpc).toHaveBeenCalledWith('admin_set_store_plan', {
      store,
      plan,
      billing: 'trial',
      trial_days: 14,
      note: 'Pilot',
      shown_cycle: null
    })
  })

  it('uses the plan’s own trial when the days are empty, and sends the cycle the page showed', async () => {
    const cycle = '00000000-0000-4000-8000-0000000000f1'
    await setStorePlan({}, form({ store, plan, billing: 'trial', cycle }))
    expect(rpc).toHaveBeenCalledWith(
      'admin_set_store_plan',
      expect.objectContaining({ trial_days: null, shown_cycle: cycle })
    )
  })

  it('needs a plan, a real cycle id, and trial days for a billing-only trial', async () => {
    expect(
      (await setStorePlan({}, form({ store, billing: 'paying' }))).error
    ).toBe('Choose a plan.')
    expect(
      (
        await setStorePlan(
          {},
          form({ store, plan, billing: 'paying', cycle: 'x' })
        )
      ).error
    ).toBe('Reload the page and try again.')
    expect(
      (await setStoreBilling({}, form({ store, billing: 'trial' }))).error
    ).toBe('Say how many days the trial runs.')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says when another admin changed the plan first', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'Plan changed elsewhere' }
    })
    expect(
      (await setStorePlan({}, form({ store, plan, billing: 'paying' }))).error
    ).toBeTruthy()
  })

  it('changes only the billing status', async () => {
    await setStoreBilling({}, form({ store, billing: 'past_due', note: '' }))
    expect(rpc).toHaveBeenCalledWith('admin_set_store_billing', {
      store,
      billing: 'past_due',
      trial_days: null,
      note: null
    })
  })

  it('says when AI work is running', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT409', message: 'AI work running' }
    })
    expect(
      (await setStorePlan({}, form({ store, plan, billing: 'paying' }))).error
    ).toMatch(/AI work is running/)
  })
})

describe('the owner hears why a plan stops an email (ADM-PLANS)', () => {
  it('names the limit, the ended trial and the cancelled plan', () => {
    expect(planStop({ code: 'PT409', hint: 'plan_email_limit' })).toMatch(
      /emails for this cycle are used up/
    )
    expect(planStop({ code: 'PT409', hint: 'plan_trial_ended' })).toMatch(
      /trial has ended/
    )
    expect(planStop({ code: 'PT409', hint: 'plan_cancelled' })).toMatch(
      /plan is cancelled/
    )
    expect(planStop({ code: 'PT409' })).toBeNull()
  })
})

describe('GROS credits (GROS-CREDITS-001)', () => {
  it('saves the rate as a percent of real cost, never below cost', async () => {
    expect(
      await setCreditRate({}, form({ rate: '2.50', revision: '3' }))
    ).toEqual({ message: 'Rate saved. New AI work uses it from now on.' })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_set_credit_markup', {
      markup: 250,
      shown_revision: 3
    })
    for (const [rate, words] of [
      ['0.99', 'below it, GROS loses money'],
      ['10.01', 'at most $10'],
      ['2,5', 'with a dot'],
      ['', 'with a dot']
    ])
      expect(
        (await setCreditRate({}, form({ rate, revision: '3' }))).error
      ).toContain(words)
    expect(rpc).toHaveBeenCalledOnce()
  })

  it('adds or removes a store’s credits with a reason', async () => {
    const asked = {
      store,
      direction: 'add',
      amount: '$15.50',
      reason: ' Sorry for the slow week ',
      entries: '2'
    }
    expect(await adjustCredits({}, form(asked))).toEqual({
      message: 'Credits added.'
    })
    expect(rpc).toHaveBeenLastCalledWith('admin_adjust_credits', {
      store,
      amount_micro: 15_500_000,
      reason: 'Sorry for the slow week',
      shown_entries: 2
    })
    await adjustCredits({}, form({ ...asked, direction: 'remove' }))
    expect(rpc).toHaveBeenLastCalledWith(
      'admin_adjust_credits',
      expect.objectContaining({ amount_micro: -15_500_000 })
    )
    rpc.mockClear()
    for (const wrong of [
      { amount: '0' },
      { amount: '-5' },
      { amount: '1000.01' },
      { reason: ' ' },
      { direction: '' }
    ])
      expect(
        (await adjustCredits({}, form({ ...asked, ...wrong }))).error
      ).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('says why credits did not change', async () => {
    const asked = {
      store,
      direction: 'remove',
      amount: '5',
      reason: 'Refund',
      entries: '0'
    }
    for (const [message, words] of [
      ['Not enough bought credits to remove', 'fewer extra credits'],
      ['Credits changed elsewhere', 'Reload it']
    ]) {
      rpc.mockResolvedValueOnce({
        data: null,
        error: { code: 'PT409', message }
      })
      expect((await adjustCredits({}, form(asked))).error).toContain(words)
    }
  })
})
