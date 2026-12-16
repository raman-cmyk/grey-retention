import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { nativeInkFitSchema } from './clone-native-text'
import { imageDigest } from './clone-quality'
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const cloneGlyphEvidenceCommand = z.strictObject({
  action: z.literal('glyph-evidence'),
  job: z.uuid(),
  lease: z.uuid(),
  mapRound: z.int().min(0).max(3),
  copyRound: z.int().min(0).max(3),
  images: z
    .array(z.strictObject({ digest, base64: z.string().min(1).max(500000) }))
    .min(1)
    .max(12)
})
export const cloneGlyphEvidenceSchema = z.strictObject({
  digest,
  path: z.string()
})
export async function recordCloneGlyphEvidence(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown
) {
  const input = cloneGlyphEvidenceCommand.parse(raw),
    fits = await store.read(
      'fit:' + input.mapRound + ':' + input.copyRound,
      z.array(nativeInkFitSchema)
    ),
    results = []
  for (const image of input.images) {
    const matches = fits.filter((f) => f.screenshotDigest === image.digest)
    if (!matches.length) throw Error('clone_glyph_unbound_to_native_fit')
    const bytes = Buffer.from(image.base64, 'base64')
    if (imageDigest(bytes) !== image.digest)
      throw Error('clone_glyph_digest_mismatch')
    const meta = await sharp(bytes, { limitInputPixels: 8000000 }).metadata()
    if (
      meta.format !== 'png' ||
      !meta.width ||
      !meta.height ||
      matches.some(
        (f) =>
          Math.abs(meta.width! - f.frame.width - 40) > 1 ||
          Math.abs(meta.height! - f.frame.height - 40) > 1
      )
    )
      throw Error('clone_glyph_geometry_mismatch')
    const path = `${job.tenant_id}/${job.id}/glyph-${image.digest}.png`
    results.push(
      await store.run(
        'glyph:' + image.digest,
        { digest: image.digest },
        cloneGlyphEvidenceSchema,
        async () => {
          const saved = await db.storage
            .from('figma-designs')
            .upload(path, bytes, { contentType: 'image/png', upsert: true })
          if (saved.error) throw Error('clone_glyph_storage_failed')
          return { digest: image.digest, path }
        }
      )
    )
  }
  return { stored: results.length }
}
