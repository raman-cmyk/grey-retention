import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

/**
 * BRAND-FRESH-001: how fresh the brand's information is. For each source
 * GROS reads (website, Klaviyo products, Klaviyo emails, reviews, ads):
 * when it was last read, or that it is being read now; and what the newest
 * Brand book change was, in plain lines ("2 new products"). Pure functions
 * here; `readFreshness` reads the rows with the member's own session (RLS).
 */

export type SourceKey = 'site' | 'catalog' | 'history' | 'reviews' | 'ads'

export type SourceState =
  /** A read is waiting or running. `at`: the last finished read, if any. */
  | { state: 'checking'; at: string | null }
  | { state: 'checked'; at: string }
  /** The newest read failed; `at` is when. */
  | { state: 'failed'; at: string }
  /** Never read, or every read so far was skipped. */
  | { state: 'never' }

export type SourceFreshness = {
  key: SourceKey
  label: string
  every: 'day' | 'week'
} & SourceState

export type BookChange = { at: string; lines: string[] }

export type Freshness = {
  sources: SourceFreshness[]
  /** The newest Brand book change; null when there is none to compare. */
  change: BookChange | null
}

export const freshnessSources: readonly {
  key: SourceKey
  kind: string
  label: string
  every: 'day' | 'week'
}[] = [
  {
    key: 'catalog',
    kind: 'brand.read_catalog',
    label: 'Products (Klaviyo)',
    every: 'week'
  },
  { key: 'site', kind: 'brand.read_site', label: 'Website', every: 'week' },
  {
    key: 'history',
    kind: 'brand.read_history',
    label: 'Past emails (Klaviyo)',
    every: 'week'
  },
  {
    key: 'reviews',
    kind: 'brand.read_reviews',
    label: 'Reviews',
    every: 'week'
  },
  { key: 'ads', kind: 'brand.read_ads', label: 'Ads', every: 'week' }
]

export type ReadRow = {
  kind: string
  status: string
  created_at: string
  updated_at: string
  checkpoint: unknown
}

const waiting = new Set(['queued', 'leased', 'running', 'retry_wait'])

/** A finished read that read nothing (the ads reader with no library yet). */
const skipped = (row: ReadRow) =>
  row.kind === 'brand.read_ads' &&
  typeof row.checkpoint === 'object' &&
  row.checkpoint !== null &&
  (row.checkpoint as { state?: unknown }).state === 'skipped'

/** Each source's state from its reads, newest first or in any order. */
export function sourceStates(rows: readonly ReadRow[]): SourceFreshness[] {
  const sorted = [...rows].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  )
  return freshnessSources.map(({ key, kind, label, every }) => {
    const own = sorted.filter((r) => r.kind === kind)
    const done = own.find((r) => r.status === 'succeeded' && !skipped(r))
    const newest = own[0]
    const base = { key, label, every }
    if (newest && waiting.has(newest.status))
      return { ...base, state: 'checking', at: done?.updated_at ?? null }
    if (newest?.status === 'failed')
      return { ...base, state: 'failed', at: newest.updated_at }
    if (done) return { ...base, state: 'checked', at: done.updated_at }
    return { ...base, state: 'never' }
  })
}

/* ───────────────────────── what changed in the book ───────────────────────── */

type Book = {
  products?: { count?: unknown; bestsellers?: unknown; newArrivals?: unknown }
  facts?: unknown
  observed?: {
    offering?: unknown
    customers?: { love?: unknown; worries?: unknown }
    marketing?: unknown
    sending?: { sendsPerWeek?: unknown } | null
  }
}

const list = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : []
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
const added = (before: unknown, after: unknown) => {
  const had = new Set(list(before).map(key))
  return list(after).filter((s) => !had.has(key(s)))
}
const short = (s: string, max = 90) => {
  const t = s.trim().replace(/\s+/g, ' ')
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}
/** The same JSON whatever its keys' order (Postgres reorders jsonb keys). */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])])
    )
  return value
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null))

/** At most this many lines describe one change. */
export const maxChangeLines = 6

/**
 * What changed between two Brand books, in plain lines, most useful first:
 * products, store facts, the website's offer, reviews, ads and emails.
 * Empty when nothing the owner would notice changed.
 */
export function bookChanges(before: unknown, after: unknown): string[] {
  const a = (before ?? {}) as Book
  const b = (after ?? {}) as Book
  const lines: string[] = []
  const countA = Number(a.products?.count)
  const countB = Number(b.products?.count)
  if (Number.isFinite(countA) && Number.isFinite(countB) && countA !== countB)
    lines.push(
      countB > countA
        ? `${countB - countA} new ${countB - countA === 1 ? 'product' : 'products'} (${countB} now)`
        : `${countA - countB} ${countA - countB === 1 ? 'product' : 'products'} gone (${countB} now)`
    )
  for (const p of added(a.products?.bestsellers, b.products?.bestsellers))
    lines.push(`New best seller: ${short(p, 60)}`)
  for (const p of added(a.products?.newArrivals, b.products?.newArrivals))
    lines.push(`New arrival: ${short(p, 60)}`)
  if (!same(a.facts, b.facts))
    lines.push('Store details changed (like shipping, returns or prices)')
  for (const s of added(a.observed?.offering, b.observed?.offering))
    lines.push(`On your website: ${short(s)}`)
  for (const s of [
    ...added(a.observed?.customers?.love, b.observed?.customers?.love),
    ...added(a.observed?.customers?.worries, b.observed?.customers?.worries)
  ])
    lines.push(`From reviews: ${short(s)}`)
  for (const s of added(a.observed?.marketing, b.observed?.marketing))
    lines.push(`From your ads and emails: ${short(s)}`)
  const sendsA = Number(a.observed?.sending?.sendsPerWeek)
  const sendsB = Number(b.observed?.sending?.sendsPerWeek)
  if (Number.isFinite(sendsA) && Number.isFinite(sendsB) && sendsA !== sendsB)
    lines.push(`Emails a week: ${sendsA} → ${sendsB}`)
  if (lines.length <= maxChangeLines) return lines
  const more = lines.length - (maxChangeLines - 1)
  return [...lines.slice(0, maxChangeLines - 1), `and ${more} more changes`]
}

export type BookRowLite = {
  version: number
  content: unknown
  created_at: string
}

/**
 * The newest change among the books (newest first or in any order): the
 * newest book that differs from the one before it in a way `bookChanges`
 * names. Null with fewer than two books, or when none does.
 */
export function latestChange(books: readonly BookRowLite[]): BookChange | null {
  const sorted = [...books].sort((x, y) => y.version - x.version)
  for (let i = 0; i + 1 < sorted.length; i++) {
    const lines = bookChanges(sorted[i + 1]!.content, sorted[i]!.content)
    if (lines.length) return { at: sorted[i]!.created_at, lines }
  }
  return null
}

/** Reads looked at per source (newest first): enough for its state. */
const readsPerSource = 5
/** Brand books compared (newest first) to find the newest change. */
const booksRead = 8

/**
 * The workspace's freshness, with the member's own session: each source's
 * newest reads (one small query per source, so a source read more often
 * never pushes another out) and the newest Brand books. Null when any of
 * it could not be read (the page shows the rest of the brand anyway).
 */
export async function readFreshness(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Freshness | null> {
  const [books, ...reads] = await Promise.all([
    db
      .from('brand_books')
      .select('version,content,created_at')
      .eq('tenant_id', tenantId)
      .order('version', { ascending: false })
      .limit(booksRead),
    ...freshnessSources.map((s) =>
      db
        .from('job_runs')
        .select('kind,status,created_at,updated_at,checkpoint')
        .eq('tenant_id', tenantId)
        .eq('kind', s.kind)
        .order('created_at', { ascending: false })
        .limit(readsPerSource)
    )
  ])
  if (books.error || reads.some((r) => r.error)) return null
  return {
    sources: sourceStates(reads.flatMap((r) => (r.data ?? []) as ReadRow[])),
    change: latestChange((books.data ?? []) as BookRowLite[])
  }
}
