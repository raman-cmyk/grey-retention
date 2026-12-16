import sharp from 'sharp'
import 'server-only'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { figmaTable, figmaJobSchema } from './jobs'
import { workerBrandContext } from './prepare'
export const artworkUploadSchema = z.strictObject({
  job: z.uuid(),
  lease: z.uuid(),
  nodeId: z.string().regex(/^\d+:\d+$/),
  mediaType: z.enum(['image/png', 'image/jpeg']),
  base64: z.string().min(1).max(2400000)
})
/** Private storage; one-year image links support the draft preview and later explicit email review. */
export async function storeNativeArtwork(
  db: SupabaseClient<Database>,
  raw: unknown
) {
  const input = artworkUploadSchema.parse(raw)
  const r = await figmaTable(db).select('*').eq('id', input.job).maybeSingle()
  if (r.error || !r.data) throw Error('Artwork job unavailable')
  const job = figmaJobSchema.parse(r.data)
  if (
    job.state !== 'leased' ||
    job.lease_token !== input.lease ||
    !job.lease_until ||
    Date.parse(job.lease_until) <= Date.now()
  )
    throw Error('Artwork lease changed')
  await workerBrandContext(db, job.tenant_id, job.actor_id)
  const bytes = Buffer.from(input.base64, 'base64')
  const png =
    bytes.length >= 24 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpeg =
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  if (bytes.length > 1800000 || !(input.mediaType === 'image/png' ? png : jpeg))
    throw Error('Invalid artwork image')
  const size = await sharp(bytes, { limitInputPixels: 8000000 }).metadata()
  if (!size.width || !size.height || size.width > 2000 || size.height > 4000)
    throw Error('Invalid artwork dimensions')
  const digest = createHash('sha256').update(bytes).digest('hex')
  const path = `${job.tenant_id}/${job.id}/artwork/${input.nodeId.replace(':', '-')}-${digest}.${png ? 'png' : 'jpg'}`
  const bucket = db.storage.from('figma-designs')
  const saved = await bucket.upload(path, bytes, {
    contentType: input.mediaType,
    upsert: true
  })
  if (saved.error) throw Error('Artwork could not be stored')
  const signed = await bucket.createSignedUrl(path, 31536000)
  if (signed.error || !signed.data?.signedUrl)
    throw Error('Artwork link unavailable')
  return {
    nodeId: input.nodeId,
    url: signed.data.signedUrl,
    path,
    expiresIn: 31536000
  }
}
