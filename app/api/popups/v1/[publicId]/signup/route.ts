import { popupSignup } from '@/features/popups/public'
import {
  clientIp,
  preflight,
  respond,
  smallJson,
  storefrontDb,
  unavailable
} from '@/features/popups/route-helpers'

/** POP-001: a visitor's sign-up from an allowed storefront. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> }
) {
  const db = storefrontDb()
  if (!db) return unavailable()
  const { publicId } = await params
  return respond(
    await popupSignup(
      db,
      publicId,
      request.headers.get('origin'),
      clientIp(request),
      await smallJson(request)
    )
  )
}

export const OPTIONS = preflight
