import { popupConfig } from '@/features/popups/public'
import {
  preflight,
  respond,
  storefrontDb,
  unavailable
} from '@/features/popups/route-helpers'

/** POP-001: a published popup for an allowed storefront. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> }
) {
  const db = storefrontDb()
  if (!db) return unavailable()
  const { publicId } = await params
  return respond(await popupConfig(db, publicId, request.headers.get('origin')))
}

export const OPTIONS = preflight
