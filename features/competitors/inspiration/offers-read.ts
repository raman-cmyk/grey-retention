import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { brandEmails, reportOriginals } from './breakdown-run'
import { offerInventory } from './offers'

type UserDb = NonNullable<Awaited<ReturnType<typeof createClient>>>

/** Recheck this workspace's active follow and hide decisions before any original read. */
async function followedCapture(db: UserDb, tenant: string, domain: string) {
  const followed = await db
    .from('competitor_subscriptions')
    .select('capture_id,competitor_captures!inner(domain)')
    .eq('tenant_id', tenant)
    .eq('active', true)
    .eq('competitor_captures.domain', domain)
    .limit(1)
  if (followed.error) throw Error('Offer sources unavailable')
  const capture = followed.data?.[0]?.capture_id
  if (!capture) return null
  const hidden = await db
    .from('competitor_hidden')
    .select('capture_id')
    .eq('tenant_id', tenant)
    .eq('capture_id', capture)
    .limit(1)
  if (hidden.error) throw Error('Offer sources unavailable')
  return hidden.data?.length ? null : capture
}

/** Read-only evidence: independent of AI report generation, including older saved reports. */
export async function readCompetitorOffers(
  tenant: string,
  domain: string,
  now = Date.now()
) {
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return null
  const capture = await followedCapture(db, tenant, domain)
  if (!capture) return null
  const service = createServiceClient()
  if (!service) return null
  return offerInventory(
    await brandEmails(service, capture, now, { includeOffers: true }),
    now
  )
}

export type OfferEmailPreview = {
  id: string
  subject: string
  at: string
  html: string | null
  text: string
}
export type OfferPreviewResult =
  { ok: true; email: OfferEmailPreview } | { ok: false; error: string }

/** Source IDs from an old report never grant access after removal, hiding or unfollowing. */
export async function readOfferEmail(
  tenant: string,
  domain: string,
  id: string,
  now = Date.now()
): Promise<OfferPreviewResult> {
  const refused = {
    ok: false as const,
    error:
      'This email is no longer available. Refresh the report to see current sources.'
  }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return refused
  const capture = await followedCapture(db, tenant, domain)
  if (!capture) return refused
  const got = await db
    .from('competitor_emails')
    .select(
      'id,capture_id,subject,received_at,safe_html,text_content,external_id,inbox_message_id,synthetic'
    )
    .eq('id', id)
    .eq('capture_id', capture)
    .is('removed_at', null)
    .gte('received_at', new Date(now - 90 * 86400000).toISOString())
    .limit(1)
  if (got.error) throw Error('Offer source unavailable')
  const row = (await observerAllowed(got.data ?? []))[0]
  if (!row || Date.parse(row.received_at) > now) return refused
  const originals = await reportOriginals([row])
  return {
    ok: true,
    email: {
      id: row.id,
      subject: row.subject,
      at: row.received_at,
      html: originals.get(row.inbox_message_id ?? '')?.html ?? null,
      text: row.text_content
    }
  }
}
