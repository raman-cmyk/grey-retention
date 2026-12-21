import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import { sniffImage } from '@/features/competitors/inbox/images'
import type { FigmaJob } from './jobs'
import type { CloneStageStore } from './clone-stage-store'
import { brandArchiveSchema } from './archive'
import { cloneAssetMetadata } from './clone-asset-metadata'
import { inspectedAssetsSchema } from './clone-inspected-assets'
export const cloneAssetRecheckSchema = z
  .array(
    z.object({
      url: z.url(),
      available: z.boolean(),
      metadata: z.record(z.string(), z.json()).optional()
    })
  )
  .max(112)
export const cloneAssetRecheckCommand = z.strictObject({
  action: z.literal('refresh-assets'),
  job: z.uuid(),
  lease: z.uuid(),
  round: z.int().min(0).max(2)
})
/** Retry only known unavailable owned assets. Standard Node headers preserve the same host, DNS, redirect, byte and type guards. */
export async function recheckCloneAssets(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown
) {
  void db
  const input = cloneAssetRecheckCommand.parse(raw),
    archive = brandArchiveSchema.parse(job.request.archive),
    inspected = await store.read('asset-inspection', inspectedAssetsSchema),
    urls = inspected
      .flatMap((s) => s.assets)
      .filter(
        (a) =>
          !a.available &&
          archive.assets.some((x) => x.url === a.url && x.active)
      )
      .map((a) => a.url),
    hosts = z.array(z.string()).parse(job.request.assetHosts),
    reader = createImageFetcher({
      protocols: ['https:'],
      ports: ['443'],
      allowHost: (h) => hosts.includes(h),
      types: /^image\/(png|jpeg|webp|gif)\b/i,
      userAgent: 'node',
      accept: '*/*'
    })
  return store.run(
    'asset-rechecks:' + input.round,
    { urls, hosts },
    cloneAssetRecheckSchema,
    async () => {
      const result = []
      for (const url of urls) {
        const fetched = await reader.fetch(url, {
          maxBytes: 8000000,
          timeoutMs: 15000
        })
        if (!fetched.ok || !sniffImage(fetched.bytes)) {
          result.push({ url, available: false })
          continue
        }
        result.push({
          url,
          available: true,
          metadata: await cloneAssetMetadata(Buffer.from(fetched.bytes))
        })
      }
      return result
    }
  )
}
