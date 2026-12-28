/**
 * Card payments for GROS credits (GROS-CREDITS-001), through Stripe's own
 * checkout page: GROS never sees a card number.
 *
 * Set up by the platform owner with `STRIPE_SECRET_KEY` (a standard or a
 * restricted key) and `STRIPE_WEBHOOK_SECRET`; both are needed, else buying
 * is off. The key itself says whether money is real: `sk_test_…` is
 * Stripe's test mode, `sk_live_…` charges cards. `PAYMENTS_MODE=fake`
 * swaps in a sample payment for local runs and browser journeys; it works
 * only with a database on this computer, because its "payments" add credits.
 * Neither key is ever logged.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export type StripeKeys = { secretKey: string; webhookSecret: string }
export type PaymentsSetup =
  { mode: 'off' } | { mode: 'fake' } | ({ mode: 'test' | 'live' } & StripeKeys)

export function paymentsSetup(
  env: Record<string, string | undefined> = process.env
): PaymentsSetup {
  if (env.PAYMENTS_MODE?.trim() === 'fake')
    return (env.VERCEL_ENV && env.VERCEL_ENV !== 'development') ||
      !localDatabase(env.NEXT_PUBLIC_SUPABASE_URL)
      ? { mode: 'off' }
      : { mode: 'fake' }
  const secretKey = env.STRIPE_SECRET_KEY?.trim()
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim()
  const kind = secretKey?.match(/^(?:sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/)?.[1]
  if (!secretKey || !kind || !webhookSecret?.startsWith('whsec_'))
    return { mode: 'off' }
  return { mode: kind === 'live' ? 'live' : 'test', secretKey, webhookSecret }
}

function localDatabase(url: string | undefined) {
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(url ?? '').hostname)
  } catch {
    return false
  }
}

/** A checkout as the payment company describes it. */
export type Checkout = {
  sessionId: string
  /** The credit purchase it was opened for; null when it is not ours. */
  purchaseId: string | null
  paid: boolean
  amountMinor: number
  currency: string
  livemode: boolean
  paymentId: string
}

export interface PaymentsProvider {
  name: 'stripe' | 'fake'
  livemode: boolean
  /** Opens a checkout page for one purchase; asking twice opens it once. */
  openCheckout(input: {
    purchaseId: string
    amountMinor: number
    /** Where the buyer lands after paying; `?session=` is added. */
    paidUrl: string
    cancelUrl: string
  }): Promise<{ sessionId: string; url: string }>
  readCheckout(sessionId: string): Promise<Checkout>
}

export class PaymentsError extends Error {
  constructor(
    /** `refused`: the key or request is wrong; `unavailable`: try later. */
    readonly code: 'refused' | 'unavailable',
    readonly status?: number
  ) {
    super(`Payments: ${code}${status ? ` (${status})` : ''}`)
    this.name = 'PaymentsError'
  }
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
/** The mark on our own checkouts; the Stripe account may sell other things. */
const purchaseMark = 'gros_credit_purchase'

/** A Stripe Checkout Session object as a `Checkout`; null when malformed. */
export function stripeCheckout(value: unknown): Checkout | null {
  const s = value as Record<string, unknown> | null
  if (!s || s.object !== 'checkout.session' || typeof s.id !== 'string')
    return null
  const mark = (s.metadata as Record<string, unknown> | null)?.[purchaseMark]
  return {
    sessionId: s.id,
    purchaseId: typeof mark === 'string' && uuid.test(mark) ? mark : null,
    paid: s.status === 'complete' && s.payment_status === 'paid',
    amountMinor: typeof s.amount_total === 'number' ? s.amount_total : -1,
    currency: typeof s.currency === 'string' ? s.currency.toUpperCase() : '',
    livemode: s.livemode === true,
    paymentId:
      typeof s.payment_intent === 'string' && s.payment_intent
        ? s.payment_intent
        : s.id
  }
}

const timeoutMs = 15_000

export function stripePayments(
  keys: Pick<StripeKeys, 'secretKey'>,
  fetcher: Fetch = fetch
): PaymentsProvider {
  const livemode = /^(?:sk|rk)_live_/.test(keys.secretKey)
  const call = async (path: string, init: RequestInit = {}) => {
    let response: Response
    try {
      response = await fetcher(`https://api.stripe.com/v1/${path}`, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          ...init.headers,
          authorization: `Bearer ${keys.secretKey}`,
          // The first version that knows `adaptive_pricing`.
          'stripe-version': '2024-12-18.acacia'
        }
      })
    } catch {
      throw new PaymentsError('unavailable')
    }
    if (!response.ok)
      throw new PaymentsError(
        response.status === 429 || response.status >= 500
          ? 'unavailable'
          : 'refused',
        response.status
      )
    return (await response.json().catch(() => null)) as unknown
  }
  return {
    name: 'stripe',
    livemode,
    async openCheckout({ purchaseId, amountMinor, paidUrl, cancelUrl }) {
      const body = new URLSearchParams({
        mode: 'payment',
        'payment_method_types[0]': 'card',
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(amountMinor),
        'line_items[0][price_data][product_data][name]': 'GROS credits',
        // Always charged in dollars: a price in the buyer's own currency
        // would come back as another amount than the purchase.
        'adaptive_pricing[enabled]': 'false',
        client_reference_id: purchaseId,
        [`metadata[${purchaseMark}]`]: purchaseId,
        [`payment_intent_data[metadata][${purchaseMark}]`]: purchaseId,
        // Stripe fills in the id; the braces must arrive as they are.
        success_url: `${paidUrl}?session={CHECKOUT_SESSION_ID}`,
        cancel_url: cancelUrl
      })
      const session = (await call('checkout/sessions', {
        method: 'POST',
        body: body.toString(),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': purchaseId
        }
      })) as { id?: unknown; url?: unknown } | null
      if (
        typeof session?.id !== 'string' ||
        typeof session.url !== 'string' ||
        !session.url.startsWith('https://')
      )
        throw new PaymentsError('unavailable')
      return { sessionId: session.id, url: session.url }
    },
    async readCheckout(sessionId) {
      if (!/^cs_[A-Za-z0-9_]{5,200}$/.test(sessionId))
        throw new PaymentsError('refused')
      const checkout = stripeCheckout(
        await call(`checkout/sessions/${sessionId}`)
      )
      if (!checkout) throw new PaymentsError('unavailable')
      return checkout
    }
  }
}

/** A sample payment: "paid" at once, no card and no money. */
export function fakePayments(): PaymentsProvider {
  return {
    name: 'fake',
    livemode: false,
    async openCheckout({ purchaseId, amountMinor, paidUrl }) {
      const sessionId = `fake_${purchaseId}_${amountMinor}`
      return { sessionId, url: `${paidUrl}?session=${sessionId}` }
    },
    async readCheckout(sessionId) {
      const [, purchaseId = '', amount = ''] =
        sessionId.match(/^fake_([0-9a-f-]{36})_(\d{3,6})$/) ?? []
      if (!uuid.test(purchaseId)) throw new PaymentsError('refused')
      return {
        sessionId,
        purchaseId,
        paid: true,
        amountMinor: Number(amount),
        currency: 'USD',
        livemode: false,
        paymentId: sessionId
      }
    }
  }
}

export function paymentsProvider(
  setup: PaymentsSetup = paymentsSetup()
): PaymentsProvider | null {
  if (setup.mode === 'off') return null
  return setup.mode === 'fake' ? fakePayments() : stripePayments(setup)
}

/** How old a signed message may be, as Stripe's own libraries allow. */
const toleranceSeconds = 300

/**
 * The checkout a Stripe webhook message says was paid. `invalid` when the
 * signature is not Stripe's (or too old); null for any other message.
 */
export function paidCheckoutEvent(
  payload: string,
  signature: string | null,
  webhookSecret: string,
  now = Date.now()
): Checkout | null | 'invalid' {
  const parts = (signature ?? '').split(',').map((p) => p.trim().split('='))
  const at = parts.find(([k]) => k === 't')?.[1] ?? ''
  if (
    !/^\d{1,12}$/.test(at) ||
    Math.abs(now / 1000 - Number(at)) > toleranceSeconds
  )
    return 'invalid'
  const expected = createHmac('sha256', webhookSecret)
    .update(`${at}.${payload}`)
    .digest()
  // Stripe signs with each secret while one is being replaced.
  const signed = parts.some(([k, v]) => {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v ?? '')) return false
    return timingSafeEqual(Buffer.from(v!, 'hex'), expected)
  })
  if (!signed) return 'invalid'
  let event: { type?: unknown; data?: { object?: unknown } } | null
  try {
    event = JSON.parse(payload)
  } catch {
    return 'invalid'
  }
  if (event?.type !== 'checkout.session.completed') return null
  const checkout = stripeCheckout(event.data?.object)
  return checkout?.purchaseId && checkout.paid ? checkout : null
}
