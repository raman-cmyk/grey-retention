import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readInBatches } from '@/features/competitors/inbox/in-batches'
import { observerAllowed } from '@/features/competitors/inbox/observer-access'
import { originalPreviews } from '@/features/competitors/inbox/original-previews'
import type { OriginalPreviewReader } from '@/features/competitors/inbox/deferred-previews'
import { observerEnabled } from '@/features/competitors/inbox/observer-sheet'
import { isSampleDomain } from '@/features/competitors/library/inspirations/domain'
import {
  emailFormat,
  taggedEmailType,
  type LibraryItem
} from '@/features/competitors/library/reference-library/model'
import type { Database } from '@/lib/supabase/database.types'

type Db = SupabaseClient<Database>

/** The latest picks read: far more than the team keeps at a time. */
export const picksRead = 200

/**
 * GROS best picks (GROS-INS-003, owner decision of 4 Dec 2026: the team
 * chooses). The competitor emails the platform team picked by hand on
 * Admin > Inbox, each with its one sentence on why, for every store. The
 * store's own rows (its kind, real or sample, and the brands it hid) are
 * read with the member's own client first: no brand profile, no picks (the
 * kind is not known). The picks and their emails are read with the
 * server's client (members cannot read them), and only what the page shows
 * leaves the server. A store sees only picks of its own kind, never of a
 * brand it hid or an email the team removed; a real brand's only with the
 * Observer source on, and then only while Observer's people rate the brand
 * Exemplary (`observerAllowed`). Brands of the store's niche or that it
 * follows (`near`) come first, then the newest picks. A failed read throws.
 */
export async function bestPicks(
  db: Db,
  service: Db,
  tenantId: string,
  near: ReadonlySet<string>,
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
  const picks = await service
    .from('competitor_best_picks')
    .select('email_id,note,picked_at')
    .order('picked_at', { ascending: false })
    .order('email_id')
    .limit(picksRead)
  if (picks.error) throw picks.error
  if (!picks.data.length) return []
  // Up to 200 ids: read 100 at a time, so the address stays short.
  const read = await readInBatches(
    picks.data.map((p) => p.email_id),
    (ids) =>
      service
        .from('competitor_emails')
        .select(
          'id,capture_id,external_id,inbox_message_id,subject,text_content,safe_html,received_at,synthetic,screenshot_path,screenshot_width,screenshot_height,format_override,labels_state,email_type'
        )
        .in('id', ids)
        .is('removed_at', null)
        .eq('synthetic', sample)
  )
  if (read.error) throw read.error
  const hid = new Set(hidden.data.map((h) => h.capture_id))
  const shown = read.data.filter((e) => !hid.has(e.capture_id))
  if (!shown.length) return []
  const captures = await readInBatches(
    [...new Set(shown.map((e) => e.capture_id))],
    (ids) =>
      service
        .from('competitor_captures')
        .select('id,domain,brand_name,synthetic')
        .in('id', ids)
  )
  if (captures.error) throw captures.error
  const brandOf = new Map(captures.data.map((c) => [c.id, c]))
  const emails = (
    await observerAllowed(
      // A sample brand's emails are sample content and a real brand's are
      // real: never the other kind under a brand's name.
      shown.filter((e) => {
        const brand = brandOf.get(e.capture_id)
        return (
          !!brand &&
          brand.synthetic === e.synthetic &&
          isSampleDomain(brand.domain) === e.synthetic
        )
      })
    )
  ).map((e) => [e.id, e] as const)
  const byId = new Map(emails)
  const noteOf = new Map(picks.data.map((p) => [p.email_id, p.note]))
  // The newest picks first (the order they were read), brands near the
  // store before the others.
  const ordered = picks.data
    .flatMap((p) => (byId.has(p.email_id) ? [byId.get(p.email_id)!] : []))
    .map((e, i) => ({
      e,
      i,
      near: near.has(brandOf.get(e.capture_id)?.domain ?? '')
    }))
    .sort((a, b) => Number(b.near) - Number(a.near) || a.i - b.i)
    .map((o) => o.e)
  const shots = [
    ...new Set(
      ordered.flatMap((e) => (e.screenshot_path ? [e.screenshot_path] : []))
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
  const originals = await (options.originals ?? originalPreviews)(ordered)
  return ordered.map((email) => {
    const brand = brandOf.get(email.capture_id)
    return {
      id: email.id,
      tab: 'best',
      source: 'competitor',
      format: emailFormat({
        ...email,
        original_format: originals.get(email.inbox_message_id ?? '')?.format
      }),
      title: email.subject,
      domain: brand?.domain ?? null,
      from: brand?.brand_name?.trim() || brand?.domain || '',
      at: email.received_at,
      // The grid shows the screenshot or the words, never the markup.
      preview: null,
      text: email.text_content,
      sample: email.synthetic,
      emailType: taggedEmailType(email),
      original: originals.get(email.inbox_message_id ?? '') ?? null,
      note: noteOf.get(email.id) ?? '',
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
