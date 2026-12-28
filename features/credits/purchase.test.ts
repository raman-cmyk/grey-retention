// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({
  requireRequestContext: vi.fn(),
  resolveRequestContext: vi.fn()
}))
const next = vi.hoisted(() => ({
  origin: 'https://grey-retention-app.vercel.app' as string | null
}))
const service = vi.hoisted(() => ({ client: null as unknown }))
const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }))
const redirect = vi.hoisted(() => vi.fn())
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('next/headers', () => ({
  headers: async () => new Headers(next.origin ? { origin: next.origin } : {})
}))
vi.mock('next/navigation', () => ({ redirect }))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => service.client
}))
vi.mock('@/lib/logger', () => ({ logger: log }))

import { POST } from '@/app/api/webhooks/stripe/route'
import CreditsPage from '@/app/(gros)/settings/credits/page'
import { fakePayments, type Checkout } from '@/lib/providers/payments'
import { createHmac } from 'node:crypto'
import { buyCredits } from './actions'
import { buyingFor } from './buying'
import { creditCheckout, openPurchase } from './purchase'

const tenantId = '00000000-0000-4000-8000-000000000101'
const userId = '00000000-0000-4000-8000-000000000001'
const purchase = '00000000-0000-4000-8000-0000000000f1'
const owner = { kind: 'client', userId, tenantId, tenantRole: 'owner' }
const rpc = vi.fn()
const db = { rpc } as never
const amount = (value: string) => {
  const form = new FormData()
  form.set('amount', value)
  return form
}
const answers = (over: Record<string, unknown> = {}) =>
  rpc.mockImplementation(async (name: string) =>
    name in over
      ? over[name]
      : {
          data: name === 'start_credit_purchase' ? purchase : true,
          error: null
        }
  )

beforeEach(() => {
  vi.clearAllMocks()
  next.origin = 'https://grey-retention-app.vercel.app'
  service.client = db
  auth.requireRequestContext.mockResolvedValue(owner)
  auth.resolveRequestContext.mockResolvedValue(owner)
  answers()
})
afterEach(() => vi.unstubAllEnvs())

describe('buyingFor', () => {
  const keys = { secretKey: 'k', webhookSecret: 'w' }
  it('opens for the owner once real payments are set up', async () => {
    const context = owner as never
    expect(await buyingFor(context, { mode: 'off' })).toBe('closed')
    expect(await buyingFor(context, { mode: 'live', ...keys })).toBe('open')
    expect(
      await buyingFor({ ...owner, tenantRole: 'admin' } as never, {
        mode: 'live',
        ...keys
      })
    ).toBe('not_owner')
  })

  it('lets only a super admin try Stripe’s test cards', async () => {
    const test = { mode: 'test', ...keys } as const
    for (const [admin, buying] of [
      [null, 'closed'],
      [{ kind: 'admin', adminRole: 'admin' }, 'closed'],
      [{ kind: 'admin', adminRole: 'super_admin' }, 'sample']
    ] as const) {
      auth.resolveRequestContext.mockResolvedValue(admin)
      expect(await buyingFor(owner as never, test)).toBe(buying)
    }
  })
})

describe('buyCredits', () => {
  it('opens the payment page for the chosen amount', async () => {
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    await buyCredits({}, amount('50'))
    expect(rpc).toHaveBeenCalledWith('start_credit_purchase', {
      t: tenantId,
      actor: userId,
      amount_minor: 5000,
      provider: 'fake',
      livemode: false
    })
    expect(redirect).toHaveBeenCalledWith(
      `https://grey-retention-app.vercel.app/settings/credits?session=fake_${purchase}_5000`
    )
  })

  it('starts nothing for a manager, another amount, another address or no setup', async () => {
    expect(await buyCredits({}, amount('20'))).toEqual({
      error: 'Buying credits is not open yet.'
    })
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    for (const value of ['', '21', '-20', '0', 'abc', '1e9'])
      expect(await buyCredits({}, amount(value))).toEqual({
        error: 'Choose how much to buy.'
      })
    for (const origin of [null, 'https://evil.example']) {
      next.origin = origin
      expect((await buyCredits({}, amount('20'))).error).toContain(
        'its own address'
      )
    }
    auth.requireRequestContext.mockResolvedValue({
      ...owner,
      tenantRole: 'admin'
    })
    expect(await buyCredits({}, amount('20'))).toEqual({
      error: 'Only this workspace’s owner buys credits.'
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('says why a purchase could not start', async () => {
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    for (const [hint, words] of [
      ['credits_plan_ended', 'Your plan has ended'],
      ['credits_too_many', 'Wait an hour'],
      [undefined, 'Nothing was charged']
    ] as const) {
      answers({
        start_credit_purchase: { data: null, error: { code: 'PT409', hint } }
      })
      expect((await buyCredits({}, amount('20'))).error).toContain(words)
    }
    expect(redirect).not.toHaveBeenCalled()
  })
})

describe('openPurchase', () => {
  const input = {
    db,
    tenantId,
    userId,
    amountMinor: 2000,
    origin: 'https://gros.example'
  }
  it('sends nobody to pay when the checkout could not be saved or opened', async () => {
    answers({
      set_credit_purchase_session: { data: null, error: { code: 'PT409' } }
    })
    expect(await openPurchase({ ...input, payments: fakePayments() })).toEqual({
      ok: false,
      reason: 'unavailable'
    })
    const broken = {
      ...fakePayments(),
      openCheckout: () => Promise.reject(new Error('down'))
    }
    expect(await openPurchase({ ...input, payments: broken })).toEqual({
      ok: false,
      reason: 'unavailable'
    })
  })
})

const checkout: Checkout = {
  sessionId: 'cs_test_1abc',
  purchaseId: purchase,
  paid: true,
  amountMinor: 2000,
  currency: 'USD',
  livemode: false,
  paymentId: 'pi_1'
}

describe('creditCheckout', () => {
  it('adds the credits of a paid checkout of ours only', async () => {
    expect(await creditCheckout(db, checkout)).toBe(true)
    expect(rpc).toHaveBeenCalledWith('complete_credit_purchase', {
      purchase,
      session: 'cs_test_1abc',
      amount_minor: 2000,
      currency: 'USD',
      livemode: false,
      payment: 'pi_1'
    })
    rpc.mockClear()
    expect(await creditCheckout(db, { ...checkout, paid: false })).toBe(false)
    expect(await creditCheckout(db, { ...checkout, purchaseId: null })).toBe(
      false
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('is loud when someone paid and has no credits', async () => {
    answers({
      complete_credit_purchase: { data: null, error: { code: '23514' } }
    })
    await expect(creditCheckout(db, checkout)).rejects.toMatchObject({
      code: '23514'
    })
    expect(log.error).toHaveBeenCalledWith('Paid credits were not added', {
      purchase,
      code: '23514'
    })
  })
})

describe('the Stripe webhook', () => {
  const secret = 'whsec_fixture'
  const payload = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_test_1abc',
        status: 'complete',
        payment_status: 'paid',
        amount_total: 2000,
        currency: 'usd',
        livemode: false,
        payment_intent: 'pi_1',
        metadata: { gros_credit_purchase: purchase }
      }
    }
  })
  const send = (body = payload, signed = body) => {
    const at = Math.floor(Date.now() / 1000)
    return POST(
      new Request('https://gros.example/api/webhooks/stripe', {
        method: 'POST',
        body,
        headers: {
          'stripe-signature': `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${signed}`).digest('hex')}`
        }
      })
    )
  }
  const stripeOn = () => {
    vi.stubEnv('STRIPE_SECRET_KEY', `sk_${'test'}_${'a'.repeat(24)}`)
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret)
  }

  it('adds the credits, and asks Stripe to try again when it could not', async () => {
    stripeOn()
    expect((await send()).status).toBe(200)
    expect(rpc).toHaveBeenCalledOnce()
    answers({
      complete_credit_purchase: { data: null, error: { code: '08006' } }
    })
    expect((await send()).status).toBe(500)
  })

  it('adds nothing without setup, with a bad signature or for other messages', async () => {
    expect((await send()).status).toBe(503)
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    expect((await send()).status).toBe(503)
    vi.unstubAllEnvs()
    stripeOn()
    expect((await send(payload, 'something else')).status).toBe(400)
    // A wrong saved secret must be seen in the logs.
    expect(log.warn).toHaveBeenCalledOnce()
    expect(
      (await send(JSON.stringify({ type: 'charge.refunded' }))).status
    ).toBe(200)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('coming back from the payment page', () => {
  const come = async (session?: string) => {
    redirect.mockImplementation((to: string) => {
      throw new Error(to)
    })
    const gone = await CreditsPage({
      searchParams: Promise.resolve({ session })
    }).catch((error: Error) => error.message)
    redirect.mockReset()
    return gone
  }
  it('shows the credits when they are in, else that they are being checked', async () => {
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    const paid = `fake_${purchase}_2000`
    // It keeps the checkout, so the buyer can ask again.
    const checking = `/settings?section=credits&credits=checking&session=${paid}`
    expect(await come(paid)).toBe('/settings?section=credits&credits=added')
    expect(await come('made-up&credits=added')).toBe(
      '/settings?section=credits&credits=checking&session=made-up%26credits%3Dadded'
    )
    expect(log.warn).toHaveBeenCalledWith('Payment not confirmed yet', {
      code: 'refused',
      status: undefined
    })
    answers({
      complete_credit_purchase: { data: null, error: { code: '23514' } }
    })
    expect(await come(paid)).toBe(checking)
    vi.unstubAllEnvs()
    expect(await come(paid)).toBe(checking)
  })

  it('opens the credits for a notice’s link, and nothing for the signed out', async () => {
    vi.stubEnv('PAYMENTS_MODE', 'fake')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    expect(await come()).toBe('/settings?section=credits')
    auth.requireRequestContext.mockRejectedValue(new Error('/login'))
    expect(await come(`fake_${purchase}_2000`)).toBe('/login')
    expect(rpc).not.toHaveBeenCalled()
  })
})
