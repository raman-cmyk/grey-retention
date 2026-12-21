import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readCatalogReference } from '@/features/admin-email-catalog/references'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { originalPreviews } from '@/features/competitors/inbox/original-previews'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { sectionEmail } from '@/features/competitors/inbox/sections'
import { readCompetitorSuggestions } from '@/features/brand/onboarding/suggested-competitors'
import { maxAgeDays } from '@/features/email/build/reference'

type ReferenceOriginal = {
  id: string
  subject: string
  preview: string | null
  angle: string | null
  emailType: string | null
  offerType: string | null
  html: string
  hasOriginal: boolean
  captureId: string | null
  catalogImagePath?: string | null
  catalogLeadArtwork?: boolean
  brand?: string | null
  receivedAt?: string
}

/** A selected original can be read before the background labeler finishes.
 * The privileged reader repeats workspace, followed-or-niche, hide and curation gates.
 * Raw markup is server-only input for replication and sandboxed comparison.
 * The ordinary inspiration tool returns structural summaries only.
 */
export async function readReferenceOriginal(
  db: SupabaseClient<Database>,
  tenant: string,
  id: string,
  now: number = Date.now()
): Promise<ReferenceOriginal | null> {
  const [subscriptions, hidden] = await Promise.all([
    db
      .from('competitor_subscriptions')
      .select('capture_id')
      .eq('tenant_id', tenant)
      .eq('active', true),
    db.from('competitor_hidden').select('capture_id').eq('tenant_id', tenant)
  ])
  if (subscriptions.error || hidden.error) throw Error('Reference unavailable')
  const denied = new Set(hidden.data.map((row) => row.capture_id))
  const ids = subscriptions.data
    .map((row) => row.capture_id)
    .filter((capture) => !denied.has(capture))
  const read = (captures: string[]) =>
    db
      .from('competitor_emails')
      .select(
        'id,capture_id,external_id,subject,preview_text,angle,email_type,offer_type,safe_html,inbox_message_id,synthetic,received_at,competitor_captures(brand_name)'
      )
      .eq('id', id)
      .in('capture_id', captures)
      .eq('synthetic', false)
      .is('removed_at', null)
      .gte('received_at', new Date(now - maxAgeDays * 86400000).toISOString())
      .limit(1)
  let result = ids.length ? await read(ids) : { data: [], error: null }
  if (result.error) throw Error('Reference unavailable')
  let row = result.data?.find((email) => ids.includes(email.capture_id))
  if (!row) {
    // Same current workspace suggestions as Niche emails. This reader receives
    // a privileged server client only after the chat authorizes its tenant.
    // A failed niche lookup never grants access or hides a followed reference.
    const niche = await readCompetitorSuggestions(db, tenant, {
      service: db,
      now: new Date(now)
    }).catch(() => [])
    const nicheIds = [...new Set(niche.map((brand) => brand.captureId))].filter(
      (capture) => !denied.has(capture)
    )
    if (nicheIds.length) {
      result = await read(nicheIds)
      if (result.error) throw Error('Reference unavailable')
      row = result.data?.find((email) => nicheIds.includes(email.capture_id))
    }
  }
  if (!row) {
    // The browser and setup both resolve catalog IDs through the same current
    // store industry before allowing access to the private preview.
    const service = createServiceClient()
    return service ? readCatalogReference(service, tenant, id) : null
  }
  if (row.synthetic || !(await observerAllowed([row])).length) return null
  const originals = await originalPreviews([row])
  const original = originals.get(row.inbox_message_id ?? '')
  const html = original?.html ?? row.safe_html
  if (!html || html.length > 2_000_000) return null
  return {
    id: row.id,
    subject: row.subject ?? 'Reference email',
    preview: row.preview_text,
    angle: row.angle,
    emailType: row.email_type,
    offerType: row.offer_type,
    brand: row.competitor_captures?.brand_name ?? null,
    receivedAt: row.received_at,
    html,
    hasOriginal: !!original,
    captureId: row.capture_id
  }
}

export async function campaignOpeningReference(
  tenant: string,
  id: string,
  authorizedClient?: SupabaseClient<Database>
) {
  const db = authorizedClient ?? createServiceClient() ?? (await createClient())
  if (!db) return null
  const original = await readReferenceOriginal(db, tenant, id)
  return original
    ? {
        id: original.id,
        subject: original.subject,
        html: originalPreviewHtml(original.html)
      }
    : null
}

export async function originalReferenceLayout(
  db: SupabaseClient<Database>,
  tenant: string,
  id: string,
  now: number
) {
  const original = await readReferenceOriginal(db, tenant, id, now)
  if (!original) return null
  const sections = sectionEmail(original.html).sections.map((section) => ({
    type:
      section.images > 1
        ? 'image_group'
        : section.wideImages
          ? 'wide_image'
          : section.images
            ? 'image'
            : section.links.length && section.words < 12
              ? 'call_to_action'
              : 'text',
    height: null,
    purpose: section.kind === 'design' ? 'Visual section' : 'Copy section',
    styles: [] as string[]
  }))
  if (!sections.length) return null
  return {
    id: original.id,
    subject: original.subject.slice(0, 300),
    sections,
    note: 'Authorized original HTML structure, in top-to-bottom order. Section types are inferred from markup; exact heights and editorial labels are not available yet. Adapt the layout with our own brand assets and fresh copy. Competitor copy, images, HTML and private paths are not provided.'
  }
}
