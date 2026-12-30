import 'server-only'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { importable } from '@/features/klaviyo-push/html'
import { createServiceClient } from '@/lib/supabase/service'
import { campaignPictures, type CampaignPicture } from './campaign-pictures'

const name = (value: string | null | undefined) =>
  (value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/**
 * The pictures of the email a design was made from. `own` only when that
 * email is the store's own: another brand's pictures are never used
 * (VISION rule 8), they only show what the owner means.
 */
export async function referencePictures(
  tenant: string,
  reference: string,
  brandName: string | null | undefined
): Promise<{ own: boolean; pictures: CampaignPicture[] }> {
  const db = createServiceClient()
  const original = db
    ? await readReferenceOriginal(db, tenant, reference).catch(() => null)
    : null
  if (!original) return { own: false, pictures: [] }
  const seen = new Set<string>()
  return {
    own: !!name(brandName) && name(original.brand) === name(brandName),
    pictures: campaignPictures(original.html).filter(
      ({ src }) => importable(src) && !seen.has(src) && !!seen.add(src)
    )
  }
}
