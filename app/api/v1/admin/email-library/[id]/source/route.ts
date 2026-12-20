import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { readCatalogItem } from '@/features/admin-email-catalog/data'
import { catalogBucket } from '@/features/admin-email-catalog/contracts'
import { createServiceClient } from '@/lib/supabase/service'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
}
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if ((await resolveRequestContext('admin'))?.kind !== 'admin')
    return new Response(null, { status: 403, headers })
  const id = z.uuid().safeParse((await params).id)
  const db = createServiceClient()
  if (!id.success || !db) return new Response(null, { status: 404, headers })
  const row = await readCatalogItem(db, id.data).catch(() => null)
  const preview = new URL(request.url).searchParams.get('preview') === '1'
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
