import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { nativeFigmaLocationSchema } from './clone-result-link'
import { imageDigest } from './clone-quality'
import { originalFor } from './clone-runtime-source'
import { cloneNativeReadbackSchema } from './clone-native-readback'
import { referenceRegions } from './clone-images'
export const cloneNativeAssetReceiptsSchema = z
  .record(
    z.url(),
    z.object({
      nodeId: z.string().regex(/^\d+:\d+$/),
      imageHash: z.string().regex(/^[a-f0-9]{40}$/),
      sourceDigest: z.string().regex(/^[a-f0-9]{64}$/)
    })
  )
  .refine((v) => Object.keys(v).length <= 112)
export const nativeCloneEvidenceSchema = z.strictObject({
  figma: nativeFigmaLocationSchema,
  readback: cloneNativeReadbackSchema.optional(),
  assetReceipts: cloneNativeAssetReceiptsSchema.optional(),
  desktopPath: z.string(),
  phonePath: z.string().nullable(),
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  nativeDigest: z.string().regex(/^[a-f0-9]{64}$/),
  round: z.int().min(0).max(3)
})
export const nativeCloneEvidenceCommand = z.strictObject({
  action: z.literal('native-result'),
  job: z.uuid(),
  lease: z.uuid(),
  round: z.int().min(0).max(3),
  figma: nativeFigmaLocationSchema,
  readback: cloneNativeReadbackSchema.optional(),
  assetReceipts: cloneNativeAssetReceiptsSchema.optional(),
  previews: z
    .array(
      z.strictObject({
        mediaType: z.enum(['image/png', 'image/jpeg']),
        base64: z.string().min(1).max(2500000)
      })
    )
    .min(1)
    .max(2)
})
export async function recordNativeCloneEvidence(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown
) {
  const input = nativeCloneEvidenceCommand.parse(raw),
    binding = z
      .object({ fileKey: z.string() })
      .parse(job.request.workspaceBinding)
  if (input.figma.fileKey !== binding.fileKey)
    throw Error('clone_evidence_wrong_brand_file')
  const source = originalFor(job),
    geometry = referenceRegions(source.blueprint),
    digests = input.previews.map((p) =>
      imageDigest(Buffer.from(p.base64, 'base64'))
    )
  return store.run(
    'native-evidence:' + input.round,
    {
      figma: input.figma,
      round: input.round,
      digests,
      ...(input.readback ? { readback: input.readback } : {}),
      ...(input.assetReceipts ? { assetReceipts: input.assetReceipts } : {})
    },
    nativeCloneEvidenceSchema,
    async () => {
      const paths = []
      for (const [i, p] of input.previews.entries()) {
        const bytes = Buffer.from(p.base64, 'base64'),
          meta = await sharp(bytes, { limitInputPixels: 32000000 }).metadata()
        if (
          bytes.length > 1800000 ||
          meta.width !== [geometry.width, 375][i] ||
          !meta.height ||
          meta.height > 20000 ||
          (i === 0 && meta.height !== geometry.height) ||
          !['png', 'jpeg'].includes(meta.format ?? '') ||
          (p.mediaType === 'image/png') !== (meta.format === 'png')
        )
          throw Error('clone_evidence_invalid_preview')
        const path = `${job.tenant_id}/${job.id}/preview-${i === 0 ? 'desktop' : 'phone'}-${digests[i]}.${meta.format === 'png' ? 'png' : 'jpg'}`
        const r = await db.storage
          .from('figma-designs')
          .upload(path, bytes, { contentType: p.mediaType, upsert: true })
        if (r.error) throw Error('clone_evidence_preview_storage_failed')
        paths.push(path)
      }
      return {
        figma: input.figma,
        ...(input.readback ? { readback: input.readback } : {}),
        ...(input.assetReceipts ? { assetReceipts: input.assetReceipts } : {}),
        desktopPath: paths[0],
        phonePath: paths[1] ?? null,
        sourceDigest: imageDigest(source.source),
        nativeDigest: digests[0],
        round: input.round
      }
    }
  )
}
