// @vitest-environment node
import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  fakePayments,
  paidCheckoutEvent,
  paymentsProvider,
  paymentsSetup,
  stripePayments
} from './payments'

const purchase = '00000000-0000-4000-8000-0000000000f1'
const testKey = `sk_${'test'}_${'a'.repeat(24)}`
const liveKey = `rk_${'live'}_${'a'.repeat(24)}`
const webhookSecret = 'whsec_fixture'
const session = (over: Record<string, unknown> = {}) => ({
  object: 'checkout.session',
  id: 'cs_test_1abc',
  status: 'complete',
  payment_status: 'paid',
  amount_total: 2000,
  currency: 'usd',
  livemode: false,
  payment_intent: 'pi_1',
  metadata: { gros_credit_purchase: purchase },
  ...over
})
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

describe('paymentsSetup', () => {
  it('is off until both Stripe values are there, and the key says test or live', () => {
    expect(paymentsSetup({})).toEqual({ mode: 'off' })
    expect(paymentsSetup({ STRIPE_SECRET_KEY: testKey }).mode).toBe('off')
    expect(paymentsSetup({ STRIPE_WEBHOOK_SECRET: webhookSecret }).mode).toBe(
      'off'
    )
    expect(
      paymentsSetup({
        STRIPE_SECRET_KEY: `pk_${'test'}_${'a'.repeat(24)}`,
        STRIPE_WEBHOOK_SECRET: webhookSecret
      }).mode
    ).toBe('off')
    expect(
      paymentsSetup({
        STRIPE_SECRET_KEY: testKey,
        STRIPE_WEBHOOK_SECRET: webhookSecret
      }).mode
    ).toBe('test')
    expect(
      paymentsSetup({
        STRIPE_SECRET_KEY: liveKey,
        STRIPE_WEBHOOK_SECRET: webhookSecret
      }).mode
    ).toBe('live')
  })

  it('takes sample payments only with a database on this computer', () => {
    const local = {
      PAYMENTS_MODE: 'fake',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321'
    }
    expect(paymentsSetup(local).mode).toBe('fake')
    for (const over of [
      { VERCEL_ENV: 'production' },
      { VERCEL_ENV: 'preview' },
      { NEXT_PUBLIC_SUPABASE_URL: undefined },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://127.0.0.1.example.com' },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://store.supabase.example' }
    ])
      expect(paymentsSetup({ ...local, ...over }).mode).toBe('off')
    expect(paymentsProvider({ mode: 'off' })).toBeNull()
  })
})

describe('stripePayments', () => {
  it('opens a card checkout for exactly this purchase', async () => {
    const fetcher = vi.fn(async () =>
      json({ id: 'cs_test_1abc', url: 'https://checkout.stripe.com/c/1' })
    )
    const stripe = stripePayments({ secretKey: testKey }, fetcher)
    expect(stripe.livemode).toBe(false)
    expect(stripePayments({ secretKey: liveKey }, fetcher).livemode).toBe(true)
    await expect(
      stripe.openCheckout({
        purchaseId: purchase,
        amountMinor: 2000,
        paidUrl: 'https://gros.example/settings/credits',
        cancelUrl: 'https://gros.example/settings'
      })
    ).resolves.toEqual({
      sessionId: 'cs_test_1abc',
      url: 'https://checkout.stripe.com/c/1'
    })
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit & { headers: Record<string, string> }
    ]
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions')
    // A repeated request opens the same checkout, not a second one.
    expect(init.headers['idempotency-key']).toBe(purchase)
    const sent = Object.fromEntries(new URLSearchParams(String(init.body)))
    expect(sent).toMatchObject({
      mode: 'payment',
      'payment_method_types[0]': 'card',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': '2000',
      // A buyer abroad pays in dollars too, so the amount still matches.
      'adaptive_pricing[enabled]': 'false',
      'metadata[gros_credit_purchase]': purchase,
      success_url:
        'https://gros.example/settings/credits?session={CHECKOUT_SESSION_ID}'
    })
  })

  it('reads a checkout, and refuses ids that are not Stripe’s', async () => {
    const fetcher = vi.fn(async () => json(session()))
    const stripe = stripePayments({ secretKey: testKey }, fetcher)
    await expect(stripe.readCheckout('cs_test_1abc')).resolves.toEqual({
      sessionId: 'cs_test_1abc',
      purchaseId: purchase,
      paid: true,
      amountMinor: 2000,
      currency: 'USD',
      livemode: false,
      paymentId: 'pi_1'
    })
    fetcher.mockClear()
    await expect(stripe.readCheckout('../customers')).rejects.toMatchObject({
      code: 'refused'
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('says whether trying again can help, without the key in the error', async () => {
    for (const [status, code] of [
      [401, 'refused'],
      [429, 'unavailable'],
      [500, 'unavailable']
    ] as const) {
      const stripe = stripePayments({ secretKey: testKey }, async () =>
        json({ error: { message: `Invalid key ${testKey}` } }, status)
      )
      const error = await stripe.readCheckout('cs_test_1abc').catch((e) => e)
      expect(error).toMatchObject({ code, status })
      expect(String(error.message)).not.toContain(testKey)
    }
    const down = stripePayments({ secretKey: testKey }, async () => {
      throw new Error('socket')
    })
    await expect(down.readCheckout('cs_test_1abc')).rejects.toMatchObject({
      code: 'unavailable'
    })
  })
})

describe('paidCheckoutEvent', () => {
  const now = Date.UTC(2026, 11, 27)
  const at = Math.floor(now / 1000)
  const sign = (payload: string, time = at, secret = webhookSecret) =>
    `t=${time},v1=${createHmac('sha256', secret).update(`${time}.${payload}`).digest('hex')}`
  const event = (object: unknown, type = 'checkout.session.completed') =>
    JSON.stringify({ type, data: { object } })
  const read = (payload: string, signature: string | null) =>
    paidCheckoutEvent(payload, signature, webhookSecret, now)

  it('reads a paid checkout that Stripe signed', () => {
    const payload = event(session())
    expect(read(payload, sign(payload))).toMatchObject({
      purchaseId: purchase,
      amountMinor: 2000,
      paid: true
    })
    // While the secret is being replaced Stripe sends two signatures.
    expect(
      read(
        payload,
        `${sign(payload, at, 'whsec_old')},${sign(payload).split(',')[1]}`
      )
    ).toMatchObject({ purchaseId: purchase })
  })

  it('refuses a changed, unsigned, wrongly signed or old message', () => {
    const payload = event(session())
    const changed = event(session({ amount_total: 10000 }))
    for (const [body, signature] of [
      [changed, sign(payload)],
      [payload, null],
      [payload, ''],
      [payload, `t=${at},v1=abc`],
      [payload, `t=${at},v0=${sign(payload).split('v1=')[1]}`],
      [payload, sign(payload, at, 'whsec_other')],
      [payload, sign(payload, at - 301)],
      [payload, sign(payload, at + 301)],
      ['not json', sign('not json')]
    ] as const)
      expect(read(body, signature)).toBe('invalid')
  })

  it('leaves alone unpaid checkouts, other messages and other products', () => {
    for (const payload of [
      event(session({ payment_status: 'unpaid' })),
      event(session({ status: 'open' })),
      event(session(), 'checkout.session.expired'),
      event(session({ metadata: {} })),
      event(session({ metadata: { gros_credit_purchase: 'x' } })),
      event({ object: 'charge', id: 'ch_1' })
    ])
      expect(read(payload, sign(payload))).toBeNull()
  })
})

describe('fakePayments', () => {
  it('pays at once for the amount asked, never as real money', async () => {
    const fake = fakePayments()
    const opened = await fake.openCheckout({
      purchaseId: purchase,
      amountMinor: 5000,
      paidUrl: 'http://127.0.0.1:3100/settings/credits',
      cancelUrl: 'http://127.0.0.1:3100/settings'
    })
    expect(new URL(opened.url).searchParams.get('session')).toBe(
      opened.sessionId
    )
    await expect(fake.readCheckout(opened.sessionId)).resolves.toMatchObject({
      purchaseId: purchase,
      amountMinor: 5000,
      paid: true,
      livemode: false
    })
    await expect(fake.readCheckout('cs_test_1abc')).rejects.toThrow()
  })
})
