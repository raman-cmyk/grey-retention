'use server'

import type { Route } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { permittedOrigin } from '@/features/gros/mcp-connection'
import { paymentsProvider } from '@/lib/providers/payments'
import { createServiceClient } from '@/lib/supabase/service'
import { buyingFor } from './buying'
import { openPurchase } from './purchase'
import { creditPacks } from './summary'

const refusals = {
  plan_ended:
    'Your plan has ended. Ask GROS support to start it, then buy credits.',
  too_many: 'You opened many payment pages. Wait an hour, then try again.',
  unavailable:
    'The payment page could not open. Nothing was charged. Try again.'
}

const amounts = z.coerce
  .number()
  .refine((n) => (creditPacks as readonly number[]).includes(n))

/** "Buy credits": only the store's owner, on the payment company's page. */
export async function buyCredits(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  const buying = await buyingFor(context)
  if (buying === 'not_owner')
    return { error: 'Only this workspace’s owner buys credits.' }
  const payments = buying === 'closed' ? null : paymentsProvider()
  if (!payments) return { error: 'Buying credits is not open yet.' }
  const amount = amounts.safeParse(form.get('amount'))
  if (!amount.success) return { error: 'Choose how much to buy.' }
  const origin = (await headers()).get('origin')
  if (!origin || !permittedOrigin(origin))
    return { error: 'Open GROS at its own address to buy credits.' }
  const db = createServiceClient()
  if (!db) return { error: refusals.unavailable }
  const opened = await openPurchase({
    db,
    payments,
    tenantId: context.tenantId,
    userId: context.userId,
    amountMinor: amount.data * 100,
    origin
  })
  if (!opened.ok) return { error: refusals[opened.reason] }
  redirect(opened.url as Route)
}
