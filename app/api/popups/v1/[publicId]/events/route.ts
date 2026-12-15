import { popupEvent } from '@/features/popups/public'
import {
  clientIp,
  preflight,
  respond,
  smallJson,
  storefrontDb,
  unavailable
} from '@/features/popups/route-helpers'

/** POP-001: a popup view (one per visitor per day), or a test exposure. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> }
) {
  const db = storefrontDb()
  if (!db) return unavailable()
  const { publicId } = await params
  return respond(
    await popupEvent(
      db,
      publicId,
      request.headers.get('origin'),
      await smallJson(request),
      clientIp(request)
    )
  )
}

export const OPTIONS = preflight
