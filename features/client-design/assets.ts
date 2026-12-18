import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import type { Store } from '@/features/email-build/ports'
import {
  designDb,
  designRpc,
  type ClientDesignDb,
  type DesignActor,
  type DesignAsset,
  type DesignJob
} from './store'

const bucket = 'client-design-assets'
const assetFetcher = createImageFetcher({
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443']
})
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export const clientAssetUrl = (origin: string, id: string) =>
  `${origin}/api/client-design/assets/${id}`

export const brandLogoUrls = (brand: Store['brand']) => [
  ...new Set(
    [brand.logo, brand.logoOnDark].flatMap((url) => (url ? [url] : []))
  )
]

type AssetSource = {
  url: string
  role: DesignAsset['role']
  productId?: string
  fetchUrl?: string
  read?: () => Promise<Uint8Array>
}

export async function saveClientAsset(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  source: AssetSource
) {
  const read = () =>
    designDb(db)
      .from('client_design_assets')
      .select('id')
      .eq('job_id', job.id)
      .eq('source_url', source.url)
      .eq('role', source.role)
      .maybeSingle()
  const seen = await read()
  if (seen.error) throw new Error('The saved asset could not be checked.')
  const result = (id: string) => ({
    asset_id: id,
    url: clientAssetUrl(origin, id)
  })
  if (seen.data) return result(seen.data.id)
  const bytes = source.read
    ? await source.read()
    : await (async () => {
        const address = source.fetchUrl ?? source.url
        if (new URL(address).origin === origin)
          throw new Error(
            'Use the original photo URL or reuse the registered asset ID.'
          )
        const image = await assetFetcher.fetch(address, {
          maxBytes: 3000000,
          timeoutMs: 12000
        })
        if (!image.ok)
          throw new Error(
            'The image could not be downloaded. Use a direct HTTPS image under 3 MB.'
          )
        return image.bytes
      })()
  const format = sniffImage(bytes)
  if (
    !format ||
    !imageTypes.includes(format.contentType) ||
    bytes.byteLength > 3000000
  )
    throw new Error('Use a JPEG, PNG, WebP or GIF under 3 MB.')
  const decoded = await sharp(bytes, {
    limitInputPixels: 32_000_000
  }).metadata()
  if (
    !decoded.width ||
    !decoded.height ||
    decoded.width * decoded.height > 32_000_000
  )
    throw new Error('The image is too large to render safely.')
  const id = randomUUID()
  const path = `${actor.tenant_id}/${job.id}/${id}`
  const storage = db.storage.from(bucket)
  const saved = await storage.upload(path, bytes, {
    contentType: format.contentType,
    upsert: false
  })
  if (saved.error) throw new Error('The image could not be stored.')
  try {
    const asset = (await designRpc(db, 'client_design_add_asset', {
      t: actor.tenant_id,
      actor: actor.actor_id,
      job: job.id,
      p_lease: job.lease,
      p_asset: id,
      p_source: source.url,
      p_path: path,
      p_role: source.role,
      p_product: source.productId ?? null
    })) as unknown as DesignAsset
    if (asset.id !== id) await storage.remove([path])
    return result(asset.id)
  } catch (error) {
    const state = await read()
    if (state.data && state.data.id !== id) await storage.remove([path])
    if (state.data) return result(state.data.id)
    throw error
  }
}

export async function hostedClientAsset(db: ClientDesignDb, id: string) {
  const assetId = z.uuid().safeParse(id)
  if (!assetId.success) return null
  const result = await designDb(db)
    .from('client_design_assets')
    .select('path')
    .eq('id', assetId.data)
    .maybeSingle()
  if (result.error || !result.data) return null
  const image = await db.storage.from(bucket).download(result.data.path)
  if (image.error || !image.data || !imageTypes.includes(image.data.type))
    return null
  return image.data
}
