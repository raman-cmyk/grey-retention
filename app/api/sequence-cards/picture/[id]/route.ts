import { z } from 'zod'
import { cardPictureBucket } from '@/features/campaign-workspace/sequence-cards'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * A picture a super admin put on a sequence card (SEQ-CARDS). The same one
 * shows in every store and holds nothing of a store, so it opens for anyone
 * with its address: a random id that never changes.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const db = createServiceClient()
  if (!z.uuid().safeParse(id).success || !db)
    return new Response(null, { status: 404 })
  const file = await db.storage.from(cardPictureBucket).download(`${id}.webp`)
  if (file.error || !file.data) return new Response(null, { status: 404 })
  return new Response(file.data, {
    headers: {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable'
    }
  })
}
