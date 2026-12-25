import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { cappedAiEnv } from '@/features/ai/setup'
import { cleanText } from '@/features/email-import/parse'
import { inboxTagging } from '@/features/intelligence/live'
import { TagError, waitFor } from '@/features/intelligence/passes'
import { emailCatalogClassifier } from './agent'
import {
  catalogBucket,
  catalogJob,
  storedCatalogLabelsSchema,
  figmaFrameSchema,
  figmaTargetSchema
} from './contracts'
import {
  alignBrandNiche,
  deferCatalog,
  enqueueCatalog,
  finishCatalog,
  readCatalogItem,
  type CatalogDb,
  type CatalogRow
} from './data'
import {
  downloadFigmaExport,
  SourceUnreadable,
  uploadEvidence,
  visualEvidence
} from './evidence'
import { FigmaImportError, liveFigmaReader, type FigmaReader } from './figma'

const chunkSize = 30
const queueMax = 6000
const figmaBatch = figmaTargetSchema.extend({
  frames: z.array(figmaFrameSchema).min(1).max(chunkSize)
})
const figmaSource = figmaTargetSchema.extend({
  node: z.string(),
  image: z.string().url().nullable()
})
const sourceTitle = (name: string) =>
  cleanText(name, 200).value || 'Email design'
const digest = (words: string[]) =>
  createHash('sha256').update(JSON.stringify(words)).digest('hex')
const sourceKey = (file: string, node: string) => `figma-frame:${file}:${node}`

async function queueFigmaFile(
  db: CatalogDb,
  row: CatalogRow,
  figma: FigmaReader
) {
  const target = figmaTargetSchema.parse(row.source_data)
  const { frames, title } = await figma.discover(target)
  if (!frames.length) throw new FigmaImportError('figma_no_email_frames')
  if (frames.length > queueMax)
    throw new FigmaImportError('figma_too_many_frames')
  const chunks = []
  for (let i = 0; i < frames.length; i += chunkSize) {
    const batch = frames.slice(i, i + chunkSize)
    chunks.push({
      kind: 'figma_batch' as const,
      source_key: `figma-batch:${target.file}:${digest(batch.map((frame) => frame.id))}`,
      title: sourceTitle(title),
      source_data: { file: target.file, frames: batch }
    })
  }
  await enqueueCatalog(db, row.created_by, chunks)
  return { frames: frames.length }
}

async function exportFigmaBatch(
  db: CatalogDb,
  row: CatalogRow,
  figma: FigmaReader
) {
  const { file, frames } = figmaBatch.parse(row.source_data)
  const images = await figma.render(
    file,
    frames.map((frame) => frame.id)
  )
  const queued = await enqueueCatalog(
    db,
    row.created_by,
    frames.map((frame) => ({
      source_key: sourceKey(file, frame.id),
      title: frame.title,
      kind: 'figma_frame',
      source_data: { file, node: frame.id, image: images[frame.id] ?? null }
    }))
  )
  return { queued }
}

async function evidence(db: CatalogDb, row: CatalogRow, figma: FigmaReader) {
  const bucket = db.storage.from(catalogBucket)
  if (row.kind === 'upload') {
    const name = z.string().parse(row.source_data.name)
    if (!row.source_path) throw new SourceUnreadable('missing_upload')
    const download = await bucket.download(row.source_path)
    if (download.error || !download.data)
      throw new Error('catalog_download_unavailable')
    return uploadEvidence(
      name,
      new Uint8Array(await download.data.arrayBuffer())
    )
  }

  const preview = await bucket.download(`previews/${row.id}.jpg`)
  if (!preview.error && preview.data) {
    return {
      subject: '',
      text: '',
      ...(await visualEvidence(
        new Uint8Array(await preview.data.arrayBuffer())
      ))
    }
  }
  const frame = figmaSource.parse(row.source_data)
  let bytes = frame.image
    ? await downloadFigmaExport(frame.image).catch(() => null)
    : null
  if (!bytes) {
    const image = (await figma.render(frame.file, [frame.node]))[frame.node]
    if (!image) throw new SourceUnreadable('figma_frame_unrenderable')
    bytes = await downloadFigmaExport(image)
  }
  return { subject: '', text: '', ...(await visualEvidence(bytes)) }
}

const leaseSchema = z.object({
  id: z.uuid(),
  lease_token: z.uuid(),
  subject_key: z.uuid()
})
type Lease = z.infer<typeof leaseSchema>

const permanentFigmaErrors = new Set([
  'figma_setup_required',
  'figma_file_access',
  'figma_frame_missing',
  'figma_no_email_frames',
  'figma_too_many_frames'
])

async function processCatalogJob(
  db: CatalogDb,
  lease: Lease,
  figma: FigmaReader,
  env: NodeJS.ProcessEnv
) {
  const claim = { job: lease.id, lease: lease.lease_token }
  let stage: CatalogRow['kind'] | undefined
  try {
    const row = await readCatalogItem(db, lease.subject_key)
    if (!row) throw new SourceUnreadable('catalog_source_missing')
    if (row.deleted_at) {
      const result = await db.rpc('finish_platform_job', {
        ...claim,
        outcome: { skipped: 'deleted', review: 'deleted' }
      })
      if (result.error) throw result.error
      return false
    }
    stage = row.kind
    if (row.kind === 'figma_file') {
      await finishCatalog(db, {
        ...claim,
        outcome: await queueFigmaFile(db, row, figma)
      })
      return false
    }
    if (row.kind === 'figma_batch') {
      await finishCatalog(db, {
        ...claim,
        outcome: await exportFigmaBatch(db, row, figma)
      })
      return false
    }
    const input = await evidence(db, row, figma)
    let preview: string | undefined
    if (input.preview) {
      preview = `previews/${row.id}.jpg`
      const saved = await db.storage
        .from(catalogBucket)
        .upload(preview, input.preview, {
          contentType: 'image/jpeg',
          upsert: true
        })
      if (saved.error) throw new Error('catalog_preview_unavailable')
    }
    const { ask, pictures } = inboxTagging(db, env)
    if (!input.text.trim() && (!input.visuals.length || !pictures)) {
      await finishCatalog(db, {
        ...claim,
        preview,
        outcome: {
          review: input.visuals.length
            ? 'visual_classifier_unavailable'
            : 'no_readable_email_content'
        }
      })
      return false
    }
    const result = await ask(
      emailCatalogClassifier,
      {
        name: row.title,
        subject: input.subject,
        text: input.text,
        visuals: pictures ? input.visuals : []
      },
      {
        callerKey: `admin-email-catalog:${row.id}`,
        tier: 'label',
        industry: null
      }
    )
    if (!result.ok) {
      if (['invalid_output', 'refused'].includes(result.code)) {
        await finishCatalog(db, {
          ...claim,
          preview,
          outcome: { review: 'classification_uncertain' }
        })
        return false
      }
      throw new TagError(result.code, result.retryAfterSeconds)
    }
    if (result.provider === 'fake') {
      await finishCatalog(db, {
        ...claim,
        preview,
        outcome: { review: 'classifier_unavailable' }
      })
      return false
    }
    const labels = storedCatalogLabelsSchema.parse(result.content)
    await finishCatalog(db, {
      ...claim,
      labels,
      preview,
      outcome: { review: labels.confidence < 0.6 ? 'low_confidence' : null }
    })
    // Best effort: the label is already saved, so a failed alignment must
    // not fail the finished job.
    if (!labels.isCopyBrief)
      await alignBrandNiche(db, labels.brand).catch(() => 0)
    return false
  } catch (error) {
    const delay = waitFor(error)
    if (delay || (error instanceof FigmaImportError && error.seconds)) {
      await deferCatalog(
        db,
        lease.id,
        lease.lease_token,
        delay?.reason ?? 'figma_rate_limited',
        delay?.delaySeconds ?? (error as FigmaImportError).seconds!
      )
      return true
    }

    const permanent =
      error instanceof SourceUnreadable ||
      (error instanceof FigmaImportError &&
        permanentFigmaErrors.has(error.code))
    if (permanent) {
      await finishCatalog(db, {
        ...claim,
        outcome: {
          review: (error as SourceUnreadable | FigmaImportError).code,
          stage: stage ?? null
        }
      })
      return false
    }
    const result = await db.rpc('fail_platform_job', {
      ...claim,
      failure: 'unavailable',
      error_code:
        error instanceof SourceUnreadable ||
        error instanceof TagError ||
        error instanceof FigmaImportError
          ? error.code
          : 'catalog_worker_error'
    })
    if (result.error) throw result.error
    return false
  }
}

export async function runCatalogQueue(
  db: CatalogDb,
  options: {
    figma?: FigmaReader
    timeMs?: number
    env?: NodeJS.ProcessEnv
  } = {}
) {
  const figma = options.figma ?? liveFigmaReader()
  const deadline = Date.now() + (options.timeMs ?? 25_000)
  const env = cappedAiEnv('label', options.env ?? process.env, 12_000)
  let processed = 0
  while (Date.now() < deadline) {
    const jobs = await Promise.all(
      Array.from({ length: 3 }, async () => {
        const result = await db.rpc('claim_platform_job', {
          kinds: [catalogJob]
        })
        if (result.error) throw result.error
        return leaseSchema.optional().parse(result.data?.[0])
      })
    )
    const claims = jobs.filter((job): job is Lease => Boolean(job))
    if (!claims.length) break
    const deferred = await Promise.all(
      claims.map((claim) => processCatalogJob(db, claim, figma, env))
    )
    processed += claims.length
    if (deferred.some(Boolean)) return { processed, deferred: true }
  }
  return { processed, deferred: false }
}
