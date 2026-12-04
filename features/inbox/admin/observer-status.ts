import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readPages } from '@/lib/db/read-pages'
import type { ObserverSelection } from '../observer-sheet'

/**
 * GROS-OBS-002: the admin's view of the Observer source. With
 * `OBSERVER_SOURCE=sheet` the Gmail inbox is no longer scanned: only the
 * emails a person rated Exemplary in the Observer Sheet are fetched. This
 * says how many the Sheet approves, how many reached GROS, and how the
 * last Gmail check went, so an empty page is never a mystery.
 */
export type SheetBrand = {
  domain: string
  /** Emails the Sheet approves now (Exemplary with a reviewer). */
  approved: number
  /** Of those, the ones GROS has imported. */
  imported: number
}

export type ObserverStatus = {
  sheet: { state: 'read'; brands: SheetBrand[] } | { state: 'failed' }
  /** The last Gmail check (the sweep's inbox step). */
  check: {
    at: string | null
    /** A fixed code when the last check failed, else null. */
    error: string | null
    /** Approved emails the last check could not find in Gmail. */
    notFound: number | null
    /** The check stopped for time and continues on the next run. */
    more: boolean
  }
}

type Db = SupabaseClient<Database>

const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/** Reads the Sheet's selection and the inbox's own records. Throws on a database failure. */
export async function observerStatus(
  db: Db,
  selection: ObserverSelection
): Promise<ObserverStatus> {
  const [rows, imported, mailbox, last] = await Promise.all([
    selection.read().catch(() => null),
    readPages((from, to) =>
      db
        .from('inbox_messages')
        .select('id,transport_id')
        .like('transport_id', 'observer:%')
        .order('id')
        .range(from, to)
    ),
    db
      .from('inbox_mailboxes')
      .select('last_polled_at,last_error_code')
      .eq('key', 'gmail')
      .maybeSingle(),
    db
      .from('platform_jobs')
      .select('status,last_error_code,result,finished_at')
      .eq('kind', 'inbox.poll')
      .eq('subject_key', 'gmail')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
  ])
  if (imported.error) throw imported.error
  if (mailbox.error) throw mailbox.error
  if (last.error) throw last.error
  const done = new Set(
    (imported.data ?? []).map((m) => String(m.transport_id).slice(9))
  )
  let sheet: ObserverStatus['sheet'] = { state: 'failed' }
  if (rows) {
    const byDomain = new Map<string, SheetBrand>()
    for (const row of rows) {
      const brand = byDomain.get(row.domain) ?? {
        domain: row.domain,
        approved: 0,
        imported: 0
      }
      brand.approved++
      if (done.has(row.id)) brand.imported++
      byDomain.set(row.domain, brand)
    }
    sheet = {
      state: 'read',
      brands: [...byDomain.values()].sort(
        (a, b) => b.approved - a.approved || a.domain.localeCompare(b.domain)
      )
    }
  }
  const result = (last.data?.result ?? {}) as Record<string, unknown>
  return {
    sheet,
    check: {
      at: mailbox.data?.last_polled_at ?? null,
      error:
        mailbox.data?.last_error_code ??
        (last.data?.status === 'failed' || last.data?.status === 'retry_wait'
          ? (last.data.last_error_code ?? 'inbox_check_failed')
          : null),
      notFound: number(result.notFound),
      more: result.more === true
    }
  }
}

/**
 * Tasks the old whole-inbox scanner raised (an unknown sender, a sign-up
 * to confirm, an unsubscribe, a brand that never wrote). With the Sheet as
 * the source, Grey Observer does all subscribing and only approved emails
 * are fetched, so these no longer need a person here.
 */
export const scannerTaskKinds: readonly string[] = [
  'inbox_unknown_sender',
  'inbox_opt_in',
  'inbox_unsubscribed',
  'inbox_pending_subscription'
]
