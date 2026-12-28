import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { brandLogoBucket, brandLogoFile } from '@/features/brand-look/logo-url'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import type { FetchedImage } from '@/lib/providers/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import { createServiceClient } from '@/lib/supabase/service'
import { connectorOrigin } from './config'
import type { Store } from '@/features/email-build/ports'
import {
  designDb,
  designRpc,
  type ClientDesignDb,
  type DesignActor,
  type DesignAsset,
  type DesignJob
} from './store'

export const clientAssetBucket = 'client-design-assets'
const assetFetcher = createImageFetcher({
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443'],
  types:
    /^(?:image\/(?:png|jpeg|webp|gif|avif)|application\/octet-stream)(?:;|$)/i,
  reportHttpDetails: true
})
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export const maxAssetDownload = 20_000_000

export class ClientImageUnavailable extends Error {}

export function assetDownloadError(
  image: Extract<FetchedImage, { ok: false }>
) {
  if (image.status) return `The image host returned HTTP ${image.status}.`
  if (image.failure === 'timeout') return 'The image download timed out.'
  if (image.failure === 'too_large') return 'The image download exceeded 20 MB.'
  if (image.failure === 'not_image')
    return `The host returned an unsupported content type (${image.contentType || 'missing'}). Use PNG, JPEG or WebP.`
  if (image.failure === 'blocked')
    return 'The image address is unavailable to the public HTTPS fetcher.'
  return 'The image could not be reached or the host closed the download.'
}

export async function downloadClientImage(url: string) {
  const image = await assetFetcher.fetch(url, {
    maxBytes: maxAssetDownload,
    timeoutMs: 20000
  })
  if (!image.ok) {
    const message = assetDownloadError(image)
    if (
      image.status === 404 ||
      image.status === 410 ||
      image.failure === 'not_image' ||
      image.failure === 'too_large'
    )
      throw new ClientImageUnavailable(message)
    throw new Error(message)
  }
  return image.bytes
}

export async function normalizeClientImage(bytes: Uint8Array) {
  if (bytes.byteLength > maxAssetDownload)
    throw new Error('The image exceeded 20 MB.')
  const format = sniffImage(bytes)
  const avif =
    Buffer.from(bytes.subarray(4, 12)).toString('ascii') === 'ftypavif'
  if ((!format || !imageTypes.includes(format.contentType)) && !avif)
    throw new Error('Unexpected image bytes. Use PNG, JPEG or WebP.')
  const source = sharp(bytes, { limitInputPixels: 32_000_000 })
  let hasAlpha: boolean | undefined
  try {
    const metadata = await source.metadata()
    if (!metadata.width || !metadata.height)
      throw new Error('Missing dimensions.')
    hasAlpha = metadata.hasAlpha
  } catch {
    throw new Error(
      'The image is corrupt or exceeds the supported pixel dimensions.'
    )
  }
  const resized = source.autoOrient().resize({
    width: 1200,
    height: 1800,
    fit: 'inside',
    withoutEnlargement: true
  })
  const contentType: 'image/png' | 'image/webp' = hasAlpha
    ? 'image/png'
    : 'image/webp'
  let data = hasAlpha
    ? await resized.png().toBuffer()
    : await resized.webp({ quality: 84 }).toBuffer()
  if (data.length > 3_000_000)
    data = await sharp(data)
      .resize({ width: 800, height: 800, fit: 'inside' })
      .toFormat(hasAlpha ? 'png' : 'webp')
      .toBuffer()
  if (data.length > 3_000_000)
    throw new Error('The resized image still exceeds the hosted asset limit.')
  return { data, contentType }
}

/** A logo the owner uploaded is served by this app: read its file, never
 * its address (an address of our own is refused below). */
export function ownLogoRead(
  db: Pick<NonNullable<ReturnType<typeof createServiceClient>>, 'storage'>,
  origin: string,
  url: string
): { read?: () => Promise<Uint8Array> } {
  const file = brandLogoFile(origin, url)
  if (!file) return {}
  return {
    read: async () => {
      const { data, error } = await db.storage
        .from(brandLogoBucket)
        .download(file)
      if (error || !data) throw new Error('The brand logo could not be loaded.')
      return new Uint8Array(await data.arrayBuffer())
    }
  }
}

/** Klaviyo and older inboxes do not take WebP, so it is served as JPEG, or
 * as PNG when it is transparent. */
export async function emailSafeImage(image: Blob) {
  if (image.type !== 'image/webp') return { body: image, type: image.type }
  const source = sharp(Buffer.from(await image.arrayBuffer()))
  const type = (await source.metadata()).hasAlpha ? 'image/png' : 'image/jpeg'
  const data = await (
    type === 'image/png' ? source.png() : source.jpeg({ quality: 86 })
  ).toBuffer()
  return { body: new Blob([new Uint8Array(data)], { type }), type }
}

/** The hosted addresses of the images registered to one design job. The
 * caller has already read that job's campaign under the owner's own access. */
export async function registeredAssetUrls(tenantId: string, jobId: string) {
  const db = createServiceClient()
  const origin = connectorOrigin()
  const result =
    db &&
    origin &&
    (await designDb(db)
      .from('client_design_assets')
      .select('id,path,role,source_url,uploaded_at')
      .eq('job_id', jobId))
  if (!result || result.error)
    throw new Error('The images in this email could not be checked. Try again.')
  return new Set(
    (result.data ?? [])
      .filter(
        (asset) =>
          asset.path.startsWith(`${tenantId}/${jobId}/`) &&
          (asset.role !== 'design' ||
            !asset.source_url.startsWith('upload:') ||
            !!asset.uploaded_at)
      )
      .map((asset) => clientAssetUrl(origin, asset.id))
  )
}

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
  sourcePhotoId?: string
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
      .select('id,product_id,source_photo_id')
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
  if (seen.data) {
    if (
      seen.data.product_id !== (source.productId ?? null) ||
      seen.data.source_photo_id !== (source.sourcePhotoId ?? null)
    )
      throw new Error('The saved image has different product provenance.')
    return result(seen.data.id)
  }
  const bytes = source.read
    ? await source.read()
    : await (async () => {
        const address = source.fetchUrl ?? source.url
        if (new URL(address).origin === origin)
          throw new Error(
            'Use the original photo URL or reuse the registered asset ID.'
          )
        return downloadClientImage(address)
      })()
  const { data, contentType } = await normalizeClientImage(bytes)
  const id = randomUUID()
  const path = `${actor.tenant_id}/${job.id}/${id}`
  const storage = db.storage.from(clientAssetBucket)
  const saved = await storage.upload(path, data, {
    contentType,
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
      p_product: source.productId ?? null,
      p_source_photo: source.sourcePhotoId ?? null
    })) as unknown as DesignAsset
    if (asset.id !== id) await storage.remove([path])
    return result(asset.id)
  } catch (error) {
    const state = await read()
    if (state.data && state.data.id !== id) await storage.remove([path])
    if (
      state.data &&
      state.data.product_id === (source.productId ?? null) &&
      state.data.source_photo_id === (source.sourcePhotoId ?? null)
    )
      return result(state.data.id)
    throw error
  }
}

export async function hostedClientAsset(
  db: ClientDesignDb,
  id: string,
  jobId?: string
) {
  const assetId = z.uuid().safeParse(id)
  if (!assetId.success) return null
  const query = designDb(db)
    .from('client_design_assets')
    .select('path,role,source_url,uploaded_at')
    .eq('id', assetId.data)
  const result = await (jobId ? query.eq('job_id', jobId) : query).maybeSingle()
  if (
    result.error ||
    !result.data ||
    (result.data.role === 'design' &&
      result.data.source_url.startsWith('upload:') &&
      !result.data.uploaded_at)
  )
    return null
  const image = await db.storage
    .from(clientAssetBucket)
    .download(result.data.path)
  if (image.error || !image.data || !imageTypes.includes(image.data.type))
    return null
  return image.data
}
