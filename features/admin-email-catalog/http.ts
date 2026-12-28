import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { after, NextResponse } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createServiceClient } from '@/lib/supabase/service'
import { safeFileName } from '@/features/email-import/limits'
import { readBounded } from '@/lib/providers/bounded-read'
import {
  catalogBucket,
  catalogOrigins,
  catalogFileBytes,
  catalogFileKind,
  catalogJob,
  catalogQueueEndpoint,
  figmaLink,
  parseFigmaTarget
} from './contracts'
import {
  enqueueCatalog,
  readCatalogItem,
  trashCatalogItem,
  type CatalogDb
} from './data'
import { addUploadToPack } from '@/features/design-packs/data'
import { figmaConfigured } from './figma'
import { runCatalogQueue } from './worker'

const response = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function drainCatalog(db: CatalogDb) {
  const { processed, deferred } = await runCatalogQueue(db)
  if (!processed || deferred) return
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || secret.length < 32) return
  const { data, error } = await db
    .from('platform_jobs')
    .select('id')
    .eq('kind', catalogJob)
    .in('status', ['queued', 'retry_wait'])
    .lte('available_at', new Date().toISOString())
    .limit(1)
  if (error || !data.length) return
  // Resolve the continuation from server configuration, never the request Host.
  const root = new URL(
    process.env.NEXT_PUBLIC_APP_URL || 'https://grey-retention-app.vercel.app'
  )
  if (root.username || root.password || root.protocol !== 'https:') return
  await fetch(new URL(catalogQueueEndpoint, root), {
    headers: { authorization: `Bearer ${secret}` },
    redirect: 'error',
    signal: AbortSignal.timeout(6000)
  }).catch(() => undefined)
}

function wake(db: CatalogDb) {
  after(() => drainCatalog(db).catch(() => undefined))
}

export async function submitCatalog(request: Request) {
  const auth = await resolveRequestContext('admin')
  if (auth?.kind !== 'admin' || auth.adminRole !== 'super_admin')
    return response({ error: 'Super admin access is required.' }, 403)
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return response({ error: 'Request origin is invalid.' }, 403)
  const db = createServiceClient()
  if (!db) return response({ error: 'Email library is unavailable.' }, 503)
  const type = request.headers.get('content-type') ?? ''
  try {
    if (type.startsWith('multipart/form-data')) {
      if (
        Number(request.headers.get('content-length') ?? 0) >
        catalogFileBytes + 32_768
      )
        return response({ error: 'Use files up to 4 MB.' }, 413)
      const form = await request.formData()
      const file = form.get('file')
      const origin = z
        .enum(catalogOrigins)
        .optional()
        .safeParse(form.get('origin') || undefined)
      if (!origin.success)
        return response({ error: 'Choose a source from the list.' }, 400)
      if (!(file instanceof File) || !file.size || file.size > catalogFileBytes)
        return response({ error: 'Choose a file up to 4 MB.' }, 400)
      const name = safeFileName(file.name)
      const kind = catalogFileKind(name)
      if (!kind)
        return response(
          { error: 'Use EML, HTML, TXT, PNG, JPG, WebP or PDF.' },
          400
        )
      const pack = z
        .uuid()
        .optional()
        .safeParse(form.get('pack') || undefined)
      if (!pack.success)
        return response({ error: 'Open the design pack again.' }, 400)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const sha = createHash('sha256').update(bytes).digest('hex')
      const path = `originals/${sha}`
      const saved = await db.storage.from(catalogBucket).upload(path, bytes, {
        contentType: 'application/octet-stream',
        upsert: true
      })
      if (saved.error) throw saved.error
      const sourceKey = `upload:${kind}:${sha}`
      const queued = await enqueueCatalog(db, auth.userId, [
        {
          kind: 'upload',
          source_key: sourceKey,
          title: name,
          source_path: path,
          source_data: {
            name,
            ...(origin.data ? { origin: origin.data } : {})
          }
        }
      ])
      if (pack.data) {
        const added = await addUploadToPack(db, pack.data, sourceKey)
        if (added.error) return response({ error: added.error }, 409)
      }
      return response({ queued })
    }
    if (!type.startsWith('application/json'))
      return response({ error: 'Unsupported request.' }, 415)
    const body = JSON.parse(
      await readBounded(new Response(request.body), 4096)
    ) as {
      wake?: boolean
      retry?: string
      figmaUrl?: string
      action?: string
      id?: string
      deletedAt?: string
    } | null
    if (body?.action === 'delete' || body?.action === 'restore') {
      const parsed = z
        .object({
          action: z.enum(['delete', 'restore']),
          id: z.uuid(),
          deletedAt: z.iso.datetime({ offset: true }).optional()
        })
        .safeParse(body)
      if (
        !parsed.success ||
        (parsed.data.action === 'restore' && !parsed.data.deletedAt)
      )
        return response({ error: 'The delete request is invalid.' }, 400)
      const result = await trashCatalogItem(
        db,
        parsed.data.id,
        auth.userId,
        parsed.data.action === 'restore' ? parsed.data.deletedAt : undefined
      )
      if (!result)
        return response(
          {
            error:
              'This email changed or is no longer available. Reload and try again.'
          },
          409
        )
      return response(result)
    }
    if (body?.retry) {
      const id = z.uuid().safeParse(body.retry)
      const row = id.success ? await readCatalogItem(db, id.data) : null
      if (!row || row.deleted_at)
        return response({ error: 'Email library entry is missing.' }, 404)
      const queued = await enqueueCatalog(db, auth.userId, [
        {
          kind: row.kind,
          title: row.title,
          source_key: row.source_key,
          source_data: row.source_data,
          source_path: row.source_path ?? undefined
        }
      ])
      if (queued) wake(db)
      return response({ queued })
    }
    if (body?.wake === true) {
      wake(db)
      return response({ started: true })
    }
    const target =
      typeof body?.figmaUrl === 'string'
        ? parseFigmaTarget(body.figmaUrl)
        : null
    if (!target)
      return response(
        { error: 'Paste a Figma design file or frame link.' },
        400
      )
    if (!figmaConfigured())
      return response(
        { error: 'Connect Figma with a read-only file access token first.' },
        409
      )
    const queued = await enqueueCatalog(db, auth.userId, [
      {
        kind: 'figma_file',
        source_key: `figma-file:${target.file}:${target.node ?? 'all'}`,
        title: figmaLink(target.file, target.node),
        source_data: target
      }
    ])
    wake(db)
    return response({ queued })
  } catch {
    return response(
      { error: 'The email library request failed. Try again.' },
      503
    )
  }
}
