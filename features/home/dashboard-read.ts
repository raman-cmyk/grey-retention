import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { getServerEnvironment } from '@/lib/env/server'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { factsSchema } from '@/features/competitors/inbox/brand-summary'
import { domainLimit } from '@/features/competitors/library/inspirations/domain'
import { resultLine } from '@/features/klaviyo/results/read-model'
import { listSentEmailResults } from '@/features/klaviyo/results/read'
import { accountCurrency } from './read-model'
import {
  campaignPerformance,
  type AutomationBrand,
  type HomeDashboardView
} from './dashboard-model'

type Db = SupabaseClient<Database>

/** Small metadata reads only: no email HTML, image signing or AI on Home. */
export async function automationBrands(
  db: Db,
  tenantId: string,
  now: Date
): Promise<AutomationBrand[]> {
  const subscriptions = await db
    .from('competitor_subscriptions')
    .select('capture_id,label')
    .eq('tenant_id', tenantId)
    .eq('active', true)
    .order('label')
    .limit(domainLimit)
  if (subscriptions.error) throw subscriptions.error
  const ids = [...new Set((subscriptions.data ?? []).map((s) => s.capture_id))]
  if (!ids.length) return []
  const captures = await db
    .from('competitor_captures')
    .select('id,domain')
    .in('id', ids)
    .eq('synthetic', false)
  if (captures.error) throw captures.error
  return Promise.all(
    (captures.data ?? []).map(async (capture) => {
      const brand = {
        id: capture.id,
        name:
          subscriptions.data?.find((s) => s.capture_id === capture.id)?.label ||
          capture.domain,
        domain: capture.domain
      }
      try {
        const read = await db
          .from('competitor_emails')
          .select(
            'id,subject,received_at,facts,external_id,inbox_message_id,synthetic'
          )
          .eq('capture_id', capture.id)
          .eq('synthetic', false)
          .is('removed_at', null)
          .gte(
            'received_at',
            new Date(now.getTime() - 90 * 86_400_000).toISOString()
          )
          .lte('received_at', now.toISOString())
          .order('received_at', { ascending: false })
          .order('id')
          .limit(30)
        if (read.error) throw read.error
        // Respect the same current provenance/curation rules as Competitors.
        const emails = await observerAllowed(read.data ?? [])
        return {
          ...brand,
          emails: emails.map((email) => {
            const facts = factsSchema.safeParse(email.facts)
            return {
              id: email.id,
              subject: email.subject,
              at: email.received_at,
              angle: facts.success ? facts.data.angle : null
            }
          })
        }
      } catch {
        // Fail closed for this source without hiding other authorized brands.
        return { ...brand, emails: [], unavailable: true }
      }
    })
  )
}

export async function homeDashboardRead(
  context: ClientRequestContext,
  now = new Date()
): Promise<HomeDashboardView> {
  const db = await createClient()
  const base = {
    owner: context.tenantRole === 'owner',
    timezone: context.timezone,
    currency: null,
    brands: null,
    performance: null,
    capped: false
  }
  if (!db || getServerEnvironment().AUTH_MODE === 'demo') return base
  const [brands, results, currency] = await Promise.all([
    automationBrands(db, context.tenantId, now).catch(() => null),
    listSentEmailResults(
      db,
      context.tenantId,
      new Date(now.getTime() - 30 * 86_400_000).toISOString(),
      now.toISOString(),
      200
    )
      .then((rows) => rows.map(resultLine))
      .catch(() => null),
    accountCurrency(db, context.tenantId).catch(() => null)
  ])
  return {
    ...base,
    brands,
    currency,
    performance: results ? campaignPerformance(results, now) : null,
    capped: results?.length === 200
  }
}
