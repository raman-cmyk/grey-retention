import 'server-only'
import { z } from 'zod'
import { readPages } from '@/lib/db/read-pages'
import type { Industry } from '@/features/intelligence/taxonomy'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { anyWordQuery, queryWords, rankCatalog, type Match } from './recommend'
import { labelMatch, qualityValues, type CatalogFilters } from './filters'
import {
  catalogJob,
  catalogLabelsSchema,
  storedCatalogLabelsSchema
} from './contracts'

export type CatalogEntry = {
  source_key: string
  kind: 'upload' | 'figma_file' | 'figma_batch' | 'figma_frame'
  title: string
  source_data: Record<string, Json>
  source_path?: string
}

export const entryRow = z.object({
  id: z.uuid(),
  source_key: z.string(),
  title: z.string(),
  kind: z.enum(['upload', 'figma_file', 'figma_batch', 'figma_frame']),
  labels: storedCatalogLabelsSchema.nullable().catch(null),
  source_path: z.string().nullable(),
  preview_path: z.string().nullable(),
  source_data: z.record(z.string(), z.json()),
  created_by: z.uuid(),
  created_at: z.string(),
  deleted_at: z.string().nullable().optional()
})
export type CatalogRow = z.infer<typeof entryRow>
export type CatalogDb = SupabaseClient<Database>
type CatalogDatabase = Database & {
  public: {
    Tables: {
      admin_email_catalog: {
        Row: CatalogRow & { search_words: string; origin: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}

const select =
  'id,source_key,title,kind,labels,source_path,preview_path,source_data,created_by,created_at,deleted_at'
const table = (db: CatalogDb) =>
  (db as unknown as SupabaseClient<CatalogDatabase>).from('admin_email_catalog')
const rpc = (db: CatalogDb) =>
  db.rpc.bind(db) as unknown as (
    name:
      | 'enqueue_admin_email_catalog'
      | 'finish_admin_email_catalog'
      | 'defer_admin_email_catalog'
      | 'search_admin_email_catalog'
      | 'count_admin_email_catalog'
      | 'align_admin_email_catalog_niche'
      | 'trash_admin_email_catalog',
    args: Record<string, Json | undefined>
  ) => PromiseLike<{ data: Json | null; error: unknown }>

export async function enqueueCatalog(
  db: CatalogDb,
  actor: string,
  entries: CatalogEntry[]
) {
  if (!entries.length) return 0
  const { data, error } = await rpc(db)('enqueue_admin_email_catalog', {
    actor,
    entries: entries satisfies Json
  })
  if (error) throw new Error('catalog_queue_unavailable')
  return z.number().int().parse(data)
}

export async function finishCatalog(
  db: CatalogDb,
  input: {
    job: string
    lease: string
    labels?: z.infer<typeof catalogLabelsSchema>
    preview?: string
    outcome?: Record<string, Json>
  }
) {
  const { error } = await rpc(db)('finish_admin_email_catalog', {
    job: input.job,
    lease: input.lease,
    result_labels: input.labels,
    preview: input.preview,
    outcome: input.outcome
  })
  if (error) throw new Error('catalog_save_unavailable')
}

export async function deferCatalog(
  db: CatalogDb,
  job: string,
  lease: string,
  reason: string,
  seconds: number
) {
  const result = await rpc(db)('defer_admin_email_catalog', {
    job,
    lease,
    reason,
    delay_seconds: Math.max(1, Math.min(seconds, 86400))
  })
  if (result.error) throw new Error('catalog_defer_unavailable')
}

export async function readCatalogItem(db: CatalogDb, id: string) {
  const result = await table(db).select(select).eq('id', id).maybeSingle()
  if (result.error) throw result.error
  return entryRow.nullable().parse(result.data)
}

export async function trashCatalogItem(
  db: CatalogDb,
  id: string,
  actor: string,
  restoreAt?: string
) {
  const result = await rpc(db)('trash_admin_email_catalog', {
    entry: id,
    actor,
    restore_at: restoreAt ?? null
  })
  if (result.error) throw new Error('catalog_delete_unavailable')
  return z
    .object({ id: z.uuid(), deletedAt: z.string().nullable() })
    .nullable()
    .parse(result.data)
}

/** ADM-EMAIL-CATALOG-003: copy briefs and blank canvases never show. */
export const shownLabels =
  'labels.is.null,labels->>isCopyBrief.is.null,labels->>isCopyBrief.neq.true'

/**
 * ADM-EMAIL-CATALOG-003: give every email from one brand that brand's most
 * common niche, so a brand's emails are found together. Best effort: a
 * failure leaves the labels as the model wrote them.
 */
export async function alignBrandNiche(db: CatalogDb, brand: string) {
  if (!brand.trim()) return 0
  try {
    const { data, error } = await rpc(db)('align_admin_email_catalog_niche', {
      brand
    })
    if (error) return 0
    return z.number().int().catch(0).parse(data)
  } catch {
    return 0
  }
}

/** Labelled individual emails from the shared catalog. Batch records stay in Admin. */
export async function readCatalogIndustry(
  db: CatalogDb,
  industry: Industry,
  /** FLOW-102: only these kinds of email, when given. */
  emailTypes?: readonly string[]
) {
  const result = await readPages((from, to) => {
    const rows = table(db)
      .select(select)
      .in('kind', ['upload', 'figma_frame'])
      .is('deleted_at', null)
      .eq('labels->>industry', industry)
      .or(shownLabels)
    return (emailTypes ? rows.in('labels->>emailType', [...emailTypes]) : rows)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to)
  })
  if (result.error) throw result.error
  return z.array(entryRow).parse(result.data)
}

const tally = z.record(z.string(), z.number().int())
const countsRow = z.object({
  total: z.number().int(),
  brands: z.number().int(),
  niches: tally,
  types: tally,
  origins: tally
})
export type CatalogCounts = z.infer<typeof countsRow>

/**
 * ADM-EMAIL-CATALOG-010: how many emails match, per source, niche and type.
 * Null when the count fails, so the library itself still opens.
 */
export async function countCatalog(
  db: CatalogDb,
  filters: CatalogFilters
): Promise<CatalogCounts | null> {
  try {
    const { data, error } = await rpc(db)('count_admin_email_catalog', {
      query: anyWordQuery(queryWords(filters.q)) || undefined,
      industry: filters.picks.niche,
      email_type: filters.picks.type,
      stage: filters.picks.stage,
      label_match: labelMatch(filters) ?? undefined,
      min_quality: filters.quality ?? undefined,
      from_origin: filters.origin ?? undefined
    })
    return error ? null : (countsRow.safeParse(data).data ?? null)
  } catch {
    return null
  }
}

/** ADM-EMAIL-CATALOG-008: card pictures load near the viewport, so a long page stays light. */
export const rowsPerPage = 200
/** Matches ranked per search; the best of them are shown page by page. */
export const rankPool = 400
const emptyId = '00000000-0000-0000-0000-000000000000'
export async function readCatalog(db: CatalogDb, filters: CatalogFilters) {
  const { niche, type, stage } = filters.picks
  const match = labelMatch(filters)
  const qualities = qualityValues(filters.quality)
  let query = table(db)
    .select(select, { count: 'exact' })
    .in('kind', ['upload', 'figma_frame'])
    .is('deleted_at', null)
    .or(shownLabels)
  // ADM-EMAIL-CATALOG-002: a search finds emails sharing any of its words,
  // then ranks them by how well the profile matches (niche, purpose, stage,
  // moment) and how good a reference each one is.
  const words = queryWords(filters.q)
  const terms = anyWordQuery(words)
  const ranked = Boolean(terms)
  if (ranked) {
    const closest = await rpc(db)('search_admin_email_catalog', {
      query: terms,
      industry: niche,
      email_type: type,
      stage,
      label_match: match ?? undefined,
      min_quality: filters.quality ?? undefined,
      // Sent only when chosen, so search keeps working while a release lands.
      ...(filters.origin ? { from_origin: filters.origin } : {}),
      max_rows: rankPool
    })
    if (closest.error) throw new Error('catalog_read_unavailable')
    const ids = z
      .array(z.object({ id: z.uuid() }))
      .parse(closest.data ?? [])
      .map((row) => row.id)
    query = query.in('id', ids.length ? ids : [emptyId])
  }
  if (niche) query = query.eq('labels->>industry', niche)
  if (type) query = query.eq('labels->>emailType', type)
  if (stage) query = query.eq('labels->>sequenceRole', stage)
  if (match) query = query.contains('labels', match)
  if (qualities) query = query.in('labels->>designQuality', qualities)
  if (filters.origin === 'unknown') query = query.is('origin', null)
  else if (filters.origin) query = query.eq('origin', filters.origin)
  const start = (filters.page - 1) * rowsPerPage
  const [results, imports, catalogFailures, pending] = await Promise.all([
    ranked
      ? query.limit(rankPool)
      : query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(start, start + rowsPerPage - 1),
    table(db)
      .select(select)
      .eq('kind', 'figma_file')
      .order('created_at', { ascending: false })
      .limit(8),
    db
      .from('platform_jobs')
      .select('subject_key')
      .eq('kind', catalogJob)
      .or('status.eq.failed,result->>stage.eq.figma_batch')
      .order('updated_at', { ascending: false })
      .limit(16),
    db
      .from('platform_jobs')
      .select('id')
      .eq('kind', catalogJob)
      .in('status', ['queued', 'leased', 'retry_wait'])
      .lte('available_at', new Date(Date.now() + 60_000).toISOString())
      .limit(1)
  ])
  if (results.error || imports.error || catalogFailures.error)
    throw new Error('catalog_read_unavailable')
  const found = z.array(entryRow).parse(results.data)
  const matches = new Map<string, Match>()
  const list = ranked
    ? rankCatalog(found, filters.q)
        .slice(start, start + rowsPerPage)
        .map(({ row, match }) => {
          matches.set(row.id, match)
          return row
        })
    : found
  const failedIds = (catalogFailures.data ?? []).map((job) => job.subject_key)
  const failedBatches = failedIds.length
    ? await table(db)
        .select(select)
        .eq('kind', 'figma_batch')
        .in('id', failedIds)
        .limit(8)
    : { data: [], error: null }
  if (failedBatches.error) throw new Error('catalog_read_unavailable')
  const files = z
    .array(entryRow)
    .parse([...(imports.data ?? []), ...(failedBatches.data ?? [])])
  const ids = [...list, ...files].map((row) => row.id)
  const jobs = ids.length
    ? await db
        .from('platform_jobs')
        .select('subject_key,status,last_error_code,result')
        .eq('kind', catalogJob)
        .in('subject_key', ids)
    : { data: [], error: null }
  if (jobs.error) throw new Error('catalog_read_unavailable')
  const byId = new Map((jobs.data ?? []).map((job) => [job.subject_key, job]))
  return {
    entries: list.map((row) => ({
      row,
      job: byId.get(row.id),
      match: matches.get(row.id) ?? null
    })),
    imports: files.map((row) => ({ row, job: byId.get(row.id) })),
    total: ranked
      ? Math.min(results.count ?? 0, rankPool)
      : (results.count ?? 0),
    ranked,
    active: Boolean(pending.data?.length)
  }
}
