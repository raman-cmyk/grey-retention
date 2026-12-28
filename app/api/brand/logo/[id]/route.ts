import { z } from 'zod'
import { brandLogoBucket } from '@/features/brand-look/logo-url'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * A logo the owner uploaded (UI-BRAND-6). Open to anyone with its address,
 * as an email's picture must be; the address is a random id and a replaced
 * logo keeps its own, so sent emails keep their picture.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const db = createServiceClient()
  if (!z.uuid().safeParse(id).success || !db)
    return new Response(null, { status: 404 })
  const file = await db.storage.from(brandLogoBucket).download(`${id}.png`)
  if (file.error || !file.data) return new Response(null, { status: 404 })
  return new Response(file.data, {
    headers: {
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable'
    }
  })
}
