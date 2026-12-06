import { sameGrosOrigin } from '@/features/gros/request-origin'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { prepareAttachment, attachmentMaxBytes } from '@/features/gros/files'
import { fileRpc, publicFileSchema } from '@/features/gros/file-store'
export const runtime = 'nodejs'
const headers = { 'cache-control': 'no-store' }
export async function POST(request: NextRequest) {
  if (!sameGrosOrigin(request))
    return NextResponse.json(
      { error: 'Origin refused.' },
      { status: 403, headers }
    )
  const ctx = await resolveRequestContext('client')
  if (!ctx || ctx.kind !== 'client')
    return NextResponse.json(
      { error: 'Sign in to attach files.' },
      { status: 401, headers }
    )
  if (
    Number(request.headers.get('content-length') ?? 0) >
    attachmentMaxBytes + 65536
  )
    return NextResponse.json(
      { error: 'Use files up to 3 MB each.' },
      { status: 413, headers }
    )
  const db = await createClient(),
    service = createServiceClient()
  if (!db || !service)
    return NextResponse.json(
      { error: 'File uploads are unavailable.' },
      { status: 503, headers }
    )
  let path: string | null = null
  try {
    const form = await request.formData(),
      file = form.get('file')
    if (!(file instanceof File) || !file.size || file.size > attachmentMaxBytes)
      throw new Error('Choose a file up to 3 MB.')
    const name = file.name
      .replace(/[\u0000-\u001f\u007f/\\]/g, '_')
      .slice(0, 200)
    const bytes = new Uint8Array(await file.arrayBuffer()),
      prepared = prepareAttachment(name, bytes),
      id = randomUUID()
    path = `${ctx.tenantId}/${ctx.userId}/${id}.${prepared.extension}`
    const upload = await service.storage
      .from('gros-chat-files')
      .upload(path, bytes, { contentType: prepared.mediaType, upsert: false })
    if (upload.error)
      throw new Error('This file could not be uploaded. Try again.')
    const r = await fileRpc(db)('register_gros_file', {
      t: ctx.tenantId,
      file: id,
      name,
      extension: prepared.extension,
      media_type: prepared.mediaType,
      bytes: bytes.length,
      pages: prepared.pages
    })
    const metadata = publicFileSchema.safeParse(r.data)
    if (r.error || !metadata.success)
      throw new Error(
        r.error?.code === '23514'
          ? 'The upload limit was reached. Wait before attaching another file.'
          : 'This file could not be saved. Try again.'
      )
    path = null
    return NextResponse.json(metadata.data, { headers })
  } catch (error) {
    if (path)
      await service.storage
        .from('gros-chat-files')
        .remove([path])
        .catch(() => undefined)
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'This file could not be attached.'
      },
      { status: 400, headers }
    )
  }
}
