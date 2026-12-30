import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readPages } from '@/lib/db/read-pages'
import { readInBatches } from '@/features/inbox/in-batches'
import { observerAllowed } from '@/features/inbox/observer-access'
import {
  observerEnabled,
  observerSelection
} from '@/features/inbox/observer-sheet'
import { originalPreviews } from '@/features/inbox/original-previews'
import type { OriginalPreviewReader } from '@/features/inbox/deferred-previews'
import { isSampleDomain } from '@/features/library/inspirations/domain'
import { toSafePreview } from '@/features/email-generation/to-safe-preview'
import {
  emailFormat,
  taggedEmailType,
  type LibraryItem
} from '@/features/library/reference-library/model'

type Db = SupabaseClient<Database>

/** Shared collection, authorized through the member's own workspace first.
 * Real brands must be in the fresh Observer catalog; original provenance is
 * rechecked before any preview is returned. Never reads another store's uploads.
 * Metadata is paged without a per-brand cutoff; originals are deferred by the
 * caller until after search and pagination. No subscriptions are added. */
export async function exemplaryEmails(
  db: Db,
  service: Db,
  tenantId: string,
  options: { originals?: OriginalPreviewReader } = {}
): Promise<LibraryItem[]> {
  const [profile, hidden] = await Promise.all([
    db
      .from('brand_profiles')
      .select('synthetic')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    db.from('competitor_hidden').select('capture_id').eq('tenant_id', tenantId)
  ])
  if (profile.error) throw profile.error
  if (hidden.error) throw hidden.error
  if (!profile.data) return []
  const sample = profile.data.synthetic === true
  if (!sample && !observerEnabled()) return []
  const catalog = sample ? undefined : await observerSelection().readCatalog()
  const approved = new Set(catalog?.brands.map((b) => b.domain) ?? [])
  if (!sample && !approved.size) return []
  const captures = await readPages((from, to) =>
    service
      .from('competitor_captures')
      .select('id,domain,brand_name,synthetic')
      .eq('synthetic', sample)
      .order('id')
      .range(from, to)
  )
  if (captures.error) throw captures.error
  const hid = new Set(hidden.data.map((h) => h.capture_id))
  const brands = captures.data!.filter(
    (b) =>
      b.synthetic === sample &&
      isSampleDomain(b.domain) === sample &&
      !hid.has(b.id) &&
      (sample || approved.has(b.domain))
  )
  const brandOf = new Map(brands.map((b) => [b.id, b]))
  const read = await readInBatches(
    brands.map((b) => b.id),
    (ids) =>
      readPages((from, to) =>
        service
          .from('competitor_emails')
          .select(
            'id,capture_id,external_id,inbox_message_id,subject,text_content,safe_html,received_at,synthetic,screenshot_path,screenshot_width,screenshot_height,format_override,labels_state,email_type'
          )
          .in('capture_id', ids)
          .eq('synthetic', sample)
          .is('removed_at', null)
          .order('received_at', { ascending: false })
          .order('id')
          .range(from, to)
      )
  )
  if (read.error) throw read.error
  const emails = await observerAllowed(
    read.data.filter(
      (e) => e.synthetic === sample && brandOf.has(e.capture_id)
    ),
    catalog
      ? { read: async () => catalog.emails, readCatalog: async () => catalog }
      : undefined
  )
  const shots = [
    ...new Set(
      emails.flatMap((e) => (e.screenshot_path ? [e.screenshot_path] : []))
    )
  ]
  const signed = shots.length
    ? await service.storage.from('inbox-assets').createSignedUrls(shots, 3600)
    : { data: [], error: null }
  const shotUrl = new Map(
    (signed.data ?? []).flatMap((s) =>
      s.path && s.signedUrl && !s.error ? [[s.path, s.signedUrl] as const] : []
    )
  )
  const originals = await (options.originals ?? originalPreviews)(emails)
  return emails.map((email) => {
    const brand = brandOf.get(email.capture_id)!
    return {
      id: email.id,
      tab: 'competitors',
      source: 'competitor',
      format: emailFormat({
        ...email,
        original_format: originals.get(email.inbox_message_id ?? '')?.format
      }),
      title: email.subject,
      domain: brand.domain,
      from: brand.brand_name?.trim() || brand.domain,
      at: email.received_at,
      preview: toSafePreview(email.safe_html),
      text: email.text_content,
      sample: email.synthetic,
      emailType: taggedEmailType(email),
      original: originals.get(email.inbox_message_id ?? '') ?? null,
      screenshot:
        email.screenshot_path && shotUrl.has(email.screenshot_path)
          ? {
              url: shotUrl.get(email.screenshot_path)!,
              width: email.screenshot_width ?? 600,
              height: email.screenshot_height ?? 900
            }
          : null
    } satisfies LibraryItem
  })
}
