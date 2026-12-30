import { servePicture } from '@/features/admin-console/store-picture'
import { cardPictureBucket } from '@/features/campaign-workspace/sequence-cards'

/** A picture a super admin put on a sequence card (SEQ-CARDS). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return servePicture(cardPictureBucket, (await context.params).id)
}
