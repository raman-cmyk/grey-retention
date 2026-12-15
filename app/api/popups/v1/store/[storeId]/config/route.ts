import { popupStoreConfig } from '@/features/popups/public'
import {
  preflight,
  respond,
  storefrontDb,
  unavailable
} from '@/features/popups/route-helpers'

/** POP-AUTO-102: the store's live popup, for one of its allowed websites. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ storeId: string }> }
) {
  const db = storefrontDb()
  if (!db) return unavailable()
  const { storeId } = await params
  return respond(
    await popupStoreConfig(db, storeId, request.headers.get('origin'))
  )
}

export const OPTIONS = preflight
