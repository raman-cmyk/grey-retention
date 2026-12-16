import 'server-only'
import { z } from 'zod'
import type { FigmaJob } from './jobs'
import { readCloneRuntime, type CloneStageStore } from './clone-stage-store'
import {
  latestCloneMeasurements,
  storedMeasurementsSchema,
  originalFor
} from './clone-runtime-source'
import { preparedCloneSourceSchema } from './clone-source-runtime'
import { cloneObjectMasksSchema } from './clone-object-segmenter'
import { imageDigest } from './clone-quality'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
export const cloneSourceStateCommand = z.strictObject({
  action: z.literal('source-state'),
  job: z.uuid(),
  lease: z.uuid()
})
/** Small resumable manifest. Pixel/semantic outputs are read separately to keep each response bounded. */
export async function readCloneSourceState(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore
) {
  const config = await readCloneRuntime(db, job.tenant_id),
    sourceDigest = imageDigest(originalFor(job).source),
    evidence = config?.references[sourceDigest]
  if (!evidence?.complete || !evidence.productCounts)
    throw Error('clone_source_inventory_requires_review')
  const first = await store.optional('measure', storedMeasurementsSchema)
  if (!first) return { status: 'new', sourceDigest, evidence }
  const latest = await latestCloneMeasurements(store),
    regions = []
  for (const section of latest.data.sections) {
    const preparedKey = 'source-ready:' + section.id + latest.suffix,
      prepared = await store.optional(preparedKey, preparedCloneSourceSchema)
    let objectsKey: null | string = null
    if (evidence.productCounts[section.id])
      for (let n = latest.revision; n >= 0; n--) {
        const key = 'objects-refined:' + section.id + (n ? ':' + n : '')
        if (await store.optional(key, cloneObjectMasksSchema)) {
          objectsKey = key
          break
        }
      }
    regions.push({
      id: section.id,
      index: section.index,
      box: section.box,
      sourceDigest: section.measurement.source_digest,
      prepared: !!prepared,
      preparedKey,
      objectsKey
    })
  }
  return {
    status: regions.every((r) => r.prepared) ? 'prepared' : 'measured',
    sourceDigest,
    evidence,
    revision: latest.revision,
    measureKey: 'measure' + latest.suffix,
    regions
  }
}
