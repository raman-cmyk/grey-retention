import 'server-only'
import { z } from 'zod'
import { readCatalogItem } from '@/features/admin-email-catalog/data'
import { parseCatalogUpload } from '@/features/admin-email-catalog/references'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { createServiceClient } from '@/lib/supabase/service'
import { emailInShownPack } from './access'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
}
const none = (status: number) => new Response(null, { status, headers })

/** For any signed-in store member; only emails owners were shown. */
export async function readPackEmailHtml(request: Request) {
  if ((await resolveRequestContext('client'))?.kind !== 'client')
    return none(403)
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get('email'))
  const service = createServiceClient()
  if (!id.success || !service || !(await emailInShownPack(service, id.data)))
    return none(404)
  const row = await readCatalogItem(service, id.data).catch(() => null)
  if (!row || row.deleted_at) return none(404)
  const upload = await parseCatalogUpload(service, row).catch(() => null)
  if (!upload?.html) return none(404)
  return Response.json({ html: originalPreviewHtml(upload.html) }, { headers })
}
