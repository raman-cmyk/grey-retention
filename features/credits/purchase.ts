import 'server-only'
import { logger } from '@/lib/logger'
import {
  paymentsProvider,
  type Checkout,
  type PaymentsProvider
} from '@/lib/providers/payments'
import { createServiceClient } from '@/lib/supabase/service'
import { creditRpc, type CreditDb } from './rpc'

/**
 * GROS-CREDITS-001: buying credits. The purchase is recorded first, then
 * the payment page opens for exactly that amount; the credits are added
 * only from the payment company's own answer, and only once.
 */
export type OpenedPurchase =
  | { ok: true; url: string }
  | { ok: false; reason: 'plan_ended' | 'too_many' | 'unavailable' }

export async function openPurchase({
  db,
  payments,
  tenantId,
  userId,
  amountMinor,
  origin
}: {
  db: CreditDb
  payments: PaymentsProvider
  tenantId: string
  userId: string
  amountMinor: number
  origin: string
}): Promise<OpenedPurchase> {
  const rpc = creditRpc(db)
  const started = await rpc('start_credit_purchase', {
    t: tenantId,
    actor: userId,
    amount_minor: amountMinor,
    provider: payments.name,
    livemode: payments.livemode
  })
  if (started.error?.hint === 'credits_plan_ended')
    return { ok: false, reason: 'plan_ended' }
  if (started.error?.hint === 'credits_too_many')
    return { ok: false, reason: 'too_many' }
  if (started.error || !started.data) {
    logger.error('Credit purchase could not start', {
      code: started.error?.code
    })
    return { ok: false, reason: 'unavailable' }
  }
  const purchase = started.data
  try {
    const checkout = await payments.openCheckout({
      purchaseId: purchase,
      amountMinor,
      paidUrl: `${origin}/settings/credits`,
      cancelUrl: `${origin}/settings?section=credits&credits=cancelled`
    })
    // Without its session no payment could be matched, so nobody is sent to
    // pay before it is saved.
    const saved = await rpc('set_credit_purchase_session', {
      purchase,
      session: checkout.sessionId
    })
    if (saved.error) throw saved.error
    return { ok: true, url: checkout.url }
  } catch (error) {
    logger.error('Checkout could not open', {
      purchase,
      code: (error as { code?: string }).code
    })
    return { ok: false, reason: 'unavailable' }
  }
}

/** Adds the credits of a paid checkout; throws when they could not be added. */
export async function creditCheckout(db: CreditDb, checkout: Checkout) {
  if (!checkout.paid || !checkout.purchaseId) return false
  const { error } = await creditRpc(db)('complete_credit_purchase', {
    purchase: checkout.purchaseId,
    session: checkout.sessionId,
    amount_minor: checkout.amountMinor,
    currency: checkout.currency,
    livemode: checkout.livemode,
    payment: checkout.paymentId
  })
  if (error) {
    // Someone paid and has no credits yet: this must be seen.
    logger.error('Paid credits were not added', {
      purchase: checkout.purchaseId,
      code: error.code
    })
    throw error
  }
  return true
}

/**
 * The buyer is back from the payment page. The payment company is asked
 * about the checkout, so the credits are usually there at once; when
 * anything is unclear, its webhook adds them a little later. Safe to repeat.
 */
export async function confirmPayment(
  session: string
): Promise<'added' | 'checking'> {
  const payments = paymentsProvider()
  const db = createServiceClient()
  if (!payments || !db) return 'checking'
  try {
    const checkout = await payments.readCheckout(session)
    return (await creditCheckout(db, checkout)) ? 'added' : 'checking'
  } catch (error) {
    logger.warn('Payment not confirmed yet', {
      code: (error as { code?: string }).code,
      status: (error as { status?: number }).status
    })
    return 'checking'
  }
}
