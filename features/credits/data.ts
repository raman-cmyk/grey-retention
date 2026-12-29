import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { buyingFor } from './buying'
import { creditRpc, type CreditDb } from './rpc'
import {
  creditStopWords,
  creditSummarySchema,
  creditUsageSchema,
  type CreditSummary,
  type CreditUsage
} from './summary'

async function summaryFor(
  db: CreditDb,
  tenantId: string
): Promise<CreditSummary | null> {
  const { data, error } = await creditRpc(db)('credit_summary', { t: tenantId })
  if (error) return null
  const parsed = creditSummarySchema.safeParse(data)
  return parsed.success ? parsed.data : null
}

/** The store's credits for its owner and managers; null when unread. */
export async function readCredits(
  context: ClientRequestContext
): Promise<CreditSummary | null> {
  if (context.tenantRole === 'staff' || process.env.AUTH_MODE === 'demo')
    return null
  try {
    const db = await createClient()
    return db ? await summaryFor(db, context.tenantId) : null
  } catch {
    return null
  }
}

/** What used this month's credits (CREDITS-002); null when unread. */
export async function readCreditUsage(
  context: ClientRequestContext
): Promise<CreditUsage | null> {
  if (context.tenantRole === 'staff' || process.env.AUTH_MODE === 'demo')
    return null
  try {
    const db = await createClient()
    if (!db) return null
    const { data, error } = await creditRpc(db)('credit_usage', {
      t: context.tenantId
    })
    if (error) return null
    const parsed = creditUsageSchema.safeParse(data)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Asked before the owner's click starts AI work, so a store without credits
 * is told what to do instead of getting a weaker result. Unread credits
 * never block the click: the database refuses each AI call by itself.
 */
export async function creditRefusal(
  db: CreditDb,
  context: ClientRequestContext
): Promise<string | null> {
  const credits = await summaryFor(db, context.tenantId)
  return credits?.stop
    ? creditStopWords(credits, await buyingFor(context))
    : null
}

/**
 * The same before planning, which has no plan check of its own (an email's
 * command refuses an ended plan in its own words).
 */
export async function planningRefusal(
  db: CreditDb,
  context: ClientRequestContext
): Promise<string | null> {
  const credits = await summaryFor(db, context.tenantId)
  if (credits && !credits.planOpen)
    return 'Your plan has ended. Ask GROS support to start it again.'
  return credits?.stop
    ? creditStopWords(credits, await buyingFor(context))
    : null
}
