import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import { guidelineLimits } from '@/features/brand-data/guidelines'
import { ProviderFault } from '@/features/integrations/failures'
import type { Ask } from '@/features/intelligence/passes'
import { logger } from '@/lib/logger'
import { readPdf } from '@/lib/pdf'
import {
  maxReadFindings,
  readGuidelineFile,
  type GuidelineFinding
} from './reader'

type Db = SupabaseClient<Database>
type Job = Database['public']['Tables']['job_runs']['Row']

/**
 * BDI-004b: one guidelines read. Every PDF the workspace uploaded is
 * downloaded from the private bucket, checked again (the stored size,
 * pages and SHA-256 are the uploader's word: the bytes must match the
 * hash and still be a PDF of at most 20 pages), read by the Guidelines
 * reader, and the findings saved all at once (`record_guideline_findings`).
 *
 * - No files: the earlier findings are replaced by nothing (`none`).
 * - No real model, or no file could be read: nothing is replaced
 *   (`skipped`, with the reason), D16.
 * - An outage or a rate limit throws, so the job is tried again.
 */

export type GuidelinesRun = {
  state: 'ready' | 'none' | 'skipped'
  reason?: string
  files: number
  findings: number
}

type FileRow = {
  id: string
  name: string
  path: string
  sha256: string
  bytes: number
  pages: number
}

/** The table and command until the generated types are refreshed. */
type Loose = {
  from(table: string): {
    select(columns: string): {
      eq(
        column: string,
        value: string
      ): {
        order(
          column: string,
          options: { ascending: boolean }
        ): {
          limit(n: number): PromiseLike<{
            data: FileRow[] | null
            error: { code?: string } | null
          }>
        }
      }
    }
  }
  rpc(
    fn: string,
    args: Record<string, Json>
  ): PromiseLike<{ data: unknown; error: { code?: string } | null }>
}

export type GuidelinesDeps = {
  /** Null when no real model is set up: a PDF is never read by the fake. */
  ask: Ask | null
  /** The file's bytes from the private bucket, or null when unreadable. */
  download: (path: string) => Promise<Uint8Array | null>
  /** False once another file's call would no longer end in time. */
  timeLeft?: () => boolean
}

/** The bytes as uploaded: the same hash, still a PDF of at most 20 pages. */
function verified(file: FileRow, bytes: Uint8Array | null) {
  if (!bytes || bytes.length > guidelineLimits.bytes) return null
  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256)
    return null
  const pdf = readPdf(bytes)
  return pdf.ok && pdf.pages <= guidelineLimits.pages ? pdf.pages : null
}

export async function readGuidelines(
  db: Db,
  job: Job,
  deps: GuidelinesDeps
): Promise<GuidelinesRun> {
  const loose = db as unknown as Loose
  const listed = await loose
    .from('brand_guideline_files')
    .select('id,name,path,sha256,bytes,pages')
    .eq('tenant_id', job.tenant_id)
    .order('created_at', { ascending: true })
    .limit(guidelineLimits.files)
  if (listed.error) throw listed.error
  const files = listed.data ?? []
  const read: string[] = []
  const findings: (GuidelineFinding & { file: string; model: string })[] = []
  let reason: string | undefined
  if (files.length && !deps.ask) reason = 'no_model'
  else
    for (const file of files) {
      // Tried again on the next run: a read is whole or not at all.
      if (deps.timeLeft && !deps.timeLeft())
        throw new ProviderFault('transient')
      // Only this workspace's own folder is ever read.
      const bytes = file.path.startsWith(`${job.tenant_id}/`)
        ? await deps.download(file.path).catch(() => null)
        : null
      const pages = verified(file, bytes)
      if (!bytes || !pages) {
        reason ??= 'file_unreadable'
        continue
      }
      const answer = await readGuidelineFile(
        {
          name: file.name,
          pages,
          base64: Buffer.from(bytes).toString('base64')
        },
        deps.ask!,
        `guidelines:${file.id}`
      )
      if (!answer.answered) {
        reason ??= answer.reason
        continue
      }
      read.push(file.id)
      for (const f of answer.findings)
        findings.push({ ...f, file: file.id, model: answer.model })
    }
  const state: GuidelinesRun['state'] = !files.length
    ? 'none'
    : read.length
      ? 'ready'
      : 'skipped'
  const kept = state === 'ready' ? findings.slice(0, maxReadFindings) : []
  const summary = {
    state,
    ...(state === 'skipped' && reason ? { reason } : {})
  }
  const saved = await loose.rpc('record_guideline_findings', {
    job: job.id,
    lease: job.lease_token!,
    findings: kept.map((f) => ({
      topic: f.topic,
      statement: f.statement,
      evidence: {
        ref: `guidelines:${f.file}`,
        ...(f.quote ? { quote: f.quote } : {})
      },
      confidence: f.confidence,
      model: f.model
    })),
    files: read,
    summary
  })
  if (saved.error) throw saved.error
  const run: GuidelinesRun = {
    ...summary,
    files: read.length,
    findings: kept.length
  }
  logger.info('Guidelines read', run)
  return run
}
