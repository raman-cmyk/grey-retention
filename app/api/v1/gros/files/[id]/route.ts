import { sameGrosOrigin } from '@/features/gros/request-origin'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fileRpc, storedFileSchema } from '@/features/gros/file-store'
const headers = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff'
}
type Params = { params: Promise<{ id: string }> }
export async function GET(_request: NextRequest, { params }: Params) {
  const ctx = await resolveRequestContext('client'),
    { id } = await params
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.json(
      { error: 'Sign in to view this file.' },
      { status: 401, headers }
    )
  if (!z.uuid().safeParse(id).success)
    return NextResponse.json(
      { error: 'File not found.' },
      { status: 404, headers }
    )
  const db = await createClient(),
    service = createServiceClient()
  if (!db || !service)
    return NextResponse.json(
      { error: 'Files unavailable.' },
      { status: 503, headers }
    )
  const r = await fileRpc(db)('gros_file_access', {
      t: ctx.tenantId,
      file: id
    }),
    file = storedFileSchema.safeParse(r.data)
  if (r.error || !file.success)
    return NextResponse.json(
      { error: 'File not found.' },
      { status: 404, headers }
    )
  const data = await service.storage
    .from('gros-chat-files')
    .download(file.data.path)
  if (data.error || !data.data)
    return NextResponse.json(
      { error: 'File unavailable.' },
      { status: 503, headers }
    )
  return new NextResponse(data.data, {
    headers: {
      ...headers,
      'content-type': file.data.mediaType,
      'content-disposition': `${file.data.mediaType.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.data.name)}`,
      'content-security-policy': "default-src 'none'; sandbox"
    }
  })
}
export async function DELETE(request: NextRequest, { params }: Params) {
  if (!sameGrosOrigin(request))
    return NextResponse.json(
      { error: 'Origin refused.' },
      { status: 403, headers }
    )
  const ctx = await resolveRequestContext('client'),
    { id } = await params
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.json(
      { error: 'Sign in to remove this file.' },
      { status: 401, headers }
    )
  if (!z.uuid().safeParse(id).success)
    return NextResponse.json(
      { error: 'File not found.' },
      { status: 404, headers }
    )
  const db = await createClient()
  if (!db)
    return NextResponse.json(
      { error: 'Files unavailable.' },
      { status: 503, headers }
    )
  const r = await fileRpc(db)('discard_gros_file', {
    t: ctx.tenantId,
    file: id
  })
  if (!r.error && typeof r.data === 'string') {
    const service = createServiceClient()
    if (service)
      await service.storage
        .from('gros-chat-files')
        .remove([r.data])
        .catch(() => undefined)
  }
  return NextResponse.json(
    r.error ? { error: 'The file could not be removed.' } : { removed: true },
    { status: r.error ? 400 : 200, headers }
  )
}
