import { emailSafeImage } from '@/features/client-design/assets'
import { createServiceClient } from '@/lib/supabase/service'
import { hostedClientAsset } from '@/features/client-design/engine'
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const db = createServiceClient()
  const image = db && (await hostedClientAsset(db, id))
  if (!image) return new Response(null, { status: 404 })
  const { body, type } = await emailSafeImage(image)
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400'
    }
  })
}
