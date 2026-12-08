import { popupSignup } from '@/features/popups/public'
import {
  clientIp,
  preflight,
  respond,
  smallJson,
  unavailable
} from '@/features/popups/route-helpers'
import { popupSubscriber } from '@/features/popups/subscribe'
import { createServiceClient } from '@/lib/supabase/service'

/** POP-001: a visitor's sign-up from an allowed storefront. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> }
) {
  const service = createServiceClient()
  if (!service) return unavailable()
  const db = service as unknown as Parameters<typeof popupSignup>[0]
  const { publicId } = await params
  return respond(
    await popupSignup(
      db,
      publicId,
      request.headers.get('origin'),
      clientIp(request),
      await smallJson(request),
      popupSubscriber(service)
    )
  )
}

export const OPTIONS = preflight
