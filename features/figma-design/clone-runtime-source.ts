import sharp from 'sharp'
import { z } from 'zod'
import { blueprintSchema } from '@/features/email/design-engine/blueprint'
import { cloneBoxSchema, imageDigest } from './clone-quality'
import { detectedSectionSchema } from './clone-detection'
import {
  verifyMeasuredReference,
  type MeasuredReferenceSection
} from './clone-measure-reference'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
export const storedMeasurementsSchema = z.object({
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  sections: z
    .array(
      z.strictObject({
        index: z.int().nonnegative(),
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        box: cloneBoxSchema,
        measurement: detectedSectionSchema
      })
    )
    .min(1)
    .max(100)
})
export async function latestCloneMeasurements(store: CloneStageStore) {
  let data = await store.read('measure', storedMeasurementsSchema),
    revision = 0
  for (let n = 1; n <= 3; n++) {
    const next = await store.optional('measure:' + n, storedMeasurementsSchema)
    if (!next) break
    data = next
    revision = n
  }
  return { data, revision, suffix: revision ? ':' + revision : '' }
}
export function originalFor(job: FigmaJob) {
  const source = z
    .object({
      referenceImage: z.object({ base64: z.string().min(1).max(2000000) }),
      swap: z.object({ source: blueprintSchema })
    })
    .parse(job.request)
  return {
    source: Buffer.from(source.referenceImage.base64, 'base64'),
    blueprint: source.swap.source
  }
}
export async function hydrated(
  job: FigmaJob,
  data: z.infer<typeof storedMeasurementsSchema>
): Promise<MeasuredReferenceSection[]> {
  const original = originalFor(job)
  if (data.sourceDigest !== imageDigest(original.source))
    throw Error('clone_measurement_source_changed')
  const png = await sharp(original.source)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer()
  const sections = []
  for (const section of data.sections) {
    const top = Math.round(section.box.y),
      height = Math.round(section.box.y + section.box.height) - top
    sections.push({
      ...section,
      png: await sharp(png)
        .extract({ left: 0, top, width: original.blueprint.width, height })
        .png()
        .toBuffer()
    })
  }
  const verified = await verifyMeasuredReference(
    original.source,
    original.blueprint,
    sections
  )
  if (!verified.geometryCertified)
    throw Error('clone_source_requires_canonical_refresh')
  return sections
}

export async function latestSectionAnalysis(
  store: CloneStageStore,
  sectionId: string,
  suffix: string
) {
  const key = 'analyse:' + sectionId + suffix
  const batched = await store.optional(
    key + ':batched',
    measuredReferenceAnalysisSchema
  )
  if (batched) return batched
  for (let n = 3; n >= 1; n--) {
    const repaired = await store.optional(
      key + ':repair:' + n,
      measuredReferenceAnalysisSchema
    )
    if (repaired) return repaired
  }
  return store.read(key, measuredReferenceAnalysisSchema)
}
