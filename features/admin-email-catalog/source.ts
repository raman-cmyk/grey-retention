import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { readCatalogItem } from '@/features/admin-email-catalog/data'
import { catalogBucket } from '@/features/admin-email-catalog/contracts'
import { createServiceClient } from '@/lib/supabase/service'
import { escapeHtml } from '@/features/blocks/render'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { parseCatalogUpload } from './references'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
}
export async function readCatalogSource(request: Request) {
  if ((await resolveRequestContext('admin'))?.kind !== 'admin')
    return new Response(null, { status: 403, headers })
  const query = new URL(request.url).searchParams
  const id = z.uuid().safeParse(query.get('id'))
  const db = createServiceClient()
  if (!id.success || !db) return new Response(null, { status: 404, headers })
  const row = await readCatalogItem(db, id.data).catch(() => null)
  if (row?.deleted_at) return new Response(null, { status: 404, headers })
  if (query.get('view') === 'html') {
    const upload = row
      ? await parseCatalogUpload(db, row).catch(() => null)
      : null
    const html =
      upload?.html ??
      (upload?.text
        ? `<pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(upload.text)}</pre>`
        : null)
    if (!html) return new Response(null, { status: 404, headers })
    return Response.json({ html: originalPreviewHtml(html) }, { headers })
  }
  const preview = query.get('preview') === '1'
  const path = preview ? row?.preview_path : row?.source_path
  if (!path) return new Response(null, { status: 404, headers })
  const result = await db.storage.from(catalogBucket).download(path)
  if (result.error || !result.data)
    return new Response(null, { status: 404, headers })
  return new Response(result.data.stream(), {
    headers: {
      ...headers,
      'Content-Type': preview ? 'image/jpeg' : 'application/octet-stream',
      ...(preview
        ? {}
        : {
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row!.title).replace(/'/g, '%27')}`
          })
    }
  })
}
