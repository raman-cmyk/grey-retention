import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { readPages } from '@/lib/db/read-pages'
import { readInBatches } from '../in-batches'
import { observerSelection, type ObserverCatalog } from '../observer-sheet'
import { observerAllowed } from '../observer-access'
import { originalPreviews, type OriginalPreview } from '../original-previews'
import { industries, type Industry } from '@/features/intelligence/taxonomy'
import { emailFormat } from '@/features/library/reference-library/model'
import { inboxConfig } from '../config'
import {
  collectorOf,
  type Collector,
  type FollowedBrand,
  type AdminEmail
} from './competitors'
import {
  adminEmailsPerPage,
  type CuratedBrand,
  type CuratedSelection
} from './curated-model'

export type CuratedEmail = AdminEmail & { original: OriginalPreview | null }
export type CuratedAdminData = {
  sheetUrl: string | null
  brands: CuratedBrand[]
  emails: CuratedEmail[]
  totalEmails: number
  matchingEmails: number
  requests: FollowedBrand[]
  collector: Collector
  manualConnected?: boolean
}

/** Admin-session reads only. The fresh Sheet catalog determines every brand;
 * no raw sender backlog or unrelated capture can enter this screen. */
export async function curatedAdminData(
  selection: CuratedSelection,
  source: { readCatalog(): Promise<ObserverCatalog> } = observerSelection()
): Promise<CuratedAdminData> {
  const db = await createClient()
  if (!db) throw Error('Admin session unavailable')
  const catalog = await source.readCatalog()
  const config = inboxConfig()
  const [captures, mailbox, requests] = await Promise.all([
    readInBatches(
      catalog.brands.map((b) => b.domain).filter(Boolean),
      (domains) =>
        db
          .from('competitor_captures')
          .select('id,domain,brand_name,niche,synthetic')
          .in('domain', domains)
          .eq('synthetic', false)
    ),
    db
      .from('inbox_mailboxes')
      .select('last_polled_at,last_error_code,paused_until')
      .eq('key', config.ready ? config.transport.mailbox : 'gmail')
      .maybeSingle(),
    db.rpc('admin_followed_brands')
  ])
  if (captures.error || mailbox.error || requests.error)
    throw Error('Competitor inbox unavailable')
  const read = await readInBatches(
    captures.data.map((c) => c.id),
    (ids) =>
      readPages((from, to) =>
        db
          .from('competitor_emails')
          .select(
            'id,capture_id,external_id,inbox_message_id,subject,received_at,synthetic,format_override,removed_at'
          )
          .in('capture_id', ids)
          .eq('synthetic', false)
          .order('received_at', { ascending: false })
          .order('id')
          .range(from, to)
      )
  )
  if (read.error) throw Error('Competitor emails unavailable')
  const approved = await observerAllowed(read.data, {
    read: async () => catalog.emails,
    readCatalog: async () => catalog
  })
  const picks = approved.length
    ? await readInBatches(
        approved.map((e) => e.id),
        (ids) =>
          db
            .from('competitor_best_picks')
            .select('email_id,note')
            .in('email_id', ids)
      )
    : { data: [], error: null }
  if (picks.error) throw Error('Best picks unavailable')
  const noteOf = new Map(picks.data.map((p) => [p.email_id, p.note]))
  const byDomain = new Map(captures.data.map((c) => [c.domain, c]))
  const brands = catalog.brands.map((b) => {
    const capture = byDomain.get(b.domain)
    const emails = approved.filter(
      (e) => e.capture_id === capture?.id && !e.removed_at
    )
    return {
      ...b,
      captureId: capture?.id ?? null,
      name: b.name || capture?.brand_name?.trim() || b.domain,
      niche: industries.includes(capture?.niche as Industry)
        ? (capture!.niche as Industry)
        : null,
      emails: emails.length,
      lastEmailAt:
        emails
          .map((e) => e.received_at)
          .sort()
          .at(-1) ?? null
    } satisfies CuratedBrand
  })
  const brandOf = new Map(
    brands.filter((b) => b.captureId).map((b) => [b.captureId!, b])
  )
  const search = selection.search.toLowerCase()
  const filtered = approved
    .filter((e) => {
      const brand = brandOf.get(e.capture_id)
      return (
        !!brand &&
        (!selection.brand || brand.domain === selection.brand) &&
        (selection.emailState === 'removed' ? !!e.removed_at : !e.removed_at) &&
        (selection.emailState !== 'picks' || noteOf.has(e.id)) &&
        (!search ||
          `${e.subject} ${brand.name} ${brand.domain}`
            .toLowerCase()
            .includes(search))
      )
    })
    .sort(
      (a, b) =>
        b.received_at.localeCompare(a.received_at) || a.id.localeCompare(b.id)
    )
  const page =
    selection.view === 'emails'
      ? filtered.slice(
          (selection.page - 1) * adminEmailsPerPage,
          selection.page * adminEmailsPerPage
        )
      : []
  // Brand management needs counts and metadata only. Fetch bodies only for
  // the already-approved page the admin actually opens.
  const [originals, bodies] = await Promise.all([
    originalPreviews(page),
    readInBatches(
      page.map((e) => e.id),
      (ids) =>
        db
          .from('competitor_emails')
          .select('id,safe_html,text_content')
          .in('id', ids)
    )
  ])
  if (bodies.error) throw Error('Email previews unavailable')
  const bodyOf = new Map(bodies.data.map((e) => [e.id, e]))
  return {
    sheetUrl: /^[\w-]+$/.test(process.env.OBSERVER_SPREADSHEET_ID ?? '')
      ? `https://docs.google.com/spreadsheets/d/${process.env.OBSERVER_SPREADSHEET_ID}/edit`
      : null,
    brands,
    totalEmails: approved.filter((e) => !e.removed_at).length,
    matchingEmails: filtered.length,
    collector: collectorOf(process.env, mailbox.data),
    manualConnected:
      !catalog.manual?.length ||
      !!(
        process.env.INBOX_MANUAL_IMAP_USER?.trim() &&
        process.env.INBOX_MANUAL_IMAP_APP_PASSWORD?.trim()
      ),
    // Only genuine store requests, and only pending: already approved brands
    // are managed in Brands instead of appearing twice.
    requests: requests.data
      .filter(
        (r) => r.subscription_status === 'pending' && !byDomain.has(r.domain)
      )
      .map((r) => ({
        captureId: r.capture_id,
        domain: r.domain,
        name: r.brand_name?.trim() || r.domain,
        status: r.subscription_status,
        requestedAt: r.pending_since,
        approved: r.approved,
        stores: Array.isArray(r.workspaces)
          ? r.workspaces.filter(
              (w): w is { name: string; since: string } =>
                !!w &&
                typeof w === 'object' &&
                'name' in w &&
                'since' in w &&
                typeof w.name === 'string' &&
                typeof w.since === 'string'
            )
          : []
      })),
    emails: page.map((e) => {
      const brand = brandOf.get(e.capture_id)!,
        original = originals.get(e.inbox_message_id ?? '') ?? null
      const body = bodyOf.get(e.id) ?? { safe_html: null, text_content: '' }
      const rule =
        original?.format ?? emailFormat({ ...body, format_override: null })
      return {
        id: e.id,
        subject: e.subject,
        brand: brand.name,
        domain: brand.domain,
        sender: null,
        receivedAt: e.received_at,
        sample: false,
        format: emailFormat({
          ...body,
          format_override: e.format_override,
          original_format: rule
        }),
        rule,
        corrected: !!e.format_override,
        removed: !!e.removed_at,
        pick: noteOf.get(e.id) ?? null,
        original
      }
    })
  }
}
