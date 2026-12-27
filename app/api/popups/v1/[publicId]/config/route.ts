import { groupParam, popupConfig } from '@/features/popups/public'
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
  // `?group=`: what one group of shoppers sees instead (POP-OFFER-202).
  const query = new URL(request.url).searchParams
  return respond(
    await popupConfig(db, publicId, request.headers.get('origin'), {
      group: groupParam(query.get('group')),
      arm: query.get('arm') === 'b' ? 'b' : 'a'
    })
  )
}

export const OPTIONS = preflight
