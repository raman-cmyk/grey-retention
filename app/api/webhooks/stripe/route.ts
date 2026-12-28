import { NextResponse } from 'next/server'
import { creditCheckout } from '@/features/credits/purchase'
import { logger } from '@/lib/logger'
import { paidCheckoutEvent, paymentsSetup } from '@/lib/providers/payments'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'

/** Stripe's messages are a few KB; nothing larger is read. */
const maxBytes = 512_000

/**
 * GROS-CREDITS-001: Stripe says a card payment went through. Only a message
 * signed with the webhook secret counts. An error answer makes Stripe send
 * it again later; a message already handled adds nothing twice.
 */
export async function POST(request: Request) {
  const setup = paymentsSetup()
  const db = createServiceClient()
  if ((setup.mode !== 'test' && setup.mode !== 'live') || !db)
    return NextResponse.json({ error: 'Not set up.' }, { status: 503 })
  if (Number(request.headers.get('content-length')) > maxBytes)
    return NextResponse.json({ error: 'Too large.' }, { status: 413 })
  const checkout = paidCheckoutEvent(
    await request.text(),
    request.headers.get('stripe-signature'),
    setup.webhookSecret
  )
  if (checkout === 'invalid') {
    // Every message fails like this when the saved webhook secret is wrong.
    logger.warn('Stripe message refused: its signature did not match')
    return NextResponse.json({ error: 'Bad signature.' }, { status: 400 })
  }
  try {
    if (checkout) await creditCheckout(db, checkout)
  } catch {
    return NextResponse.json({ error: 'Try again.' }, { status: 500 })
  }
  return NextResponse.json({ received: true })
}
