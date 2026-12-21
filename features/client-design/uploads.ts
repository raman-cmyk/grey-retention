import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { sniffImage } from '@/features/competitors/inbox/images'
import { validateStandaloneVector } from '@/features/email-replica/v9/asset-raster'
import { clientAssetBucket, clientAssetUrl } from './assets'
import {
  designRpc,
  type ClientDesignDb,
  type DesignActor,
  type DesignJob,
  type DesignAsset
} from './store'

const stagingBucket = 'client-design-upload'
export const artworkTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml'
] as const

export async function reserveArtworkUpload(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  contentType: (typeof artworkTypes)[number]
) {
  const id = randomUUID()
  const path = `${actor.tenant_id}/${job.id}/${id}`
  const upload = await db.storage
    .from(stagingBucket)
    .createSignedUploadUrl(path)
  if (!upload.data?.signedUrl || upload.error)
    throw new Error('The artwork upload link could not be created.')
  await designRpc(db, 'client_design_add_asset', {
    t: actor.tenant_id,
    actor: actor.actor_id,
    job: job.id,
    p_lease: job.lease,
    p_asset: id,
    p_source: `upload:${id}:${contentType}`,
    p_path: path,
    p_role: 'design',
    p_product: null
  })
  return {
    asset_id: id,
    upload_url: upload.data.signedUrl,
    method: 'PUT',
    content_type: contentType,
    url: clientAssetUrl(origin, id)
  }
}

export async function rasterizeArtwork(bytes: Buffer, type: string) {
  if (type === 'image/svg+xml') {
    if (bytes.length > 250_000)
      throw new Error('Keep the SVG source under 250 KB.')
    validateStandaloneVector(bytes.toString('utf8').trim())
  } else if (
    !artworkTypes.some((kind) => kind === type) ||
    sniffImage(bytes)?.contentType !== type
  ) {
    throw new Error(
      'Upload a PNG, JPEG, WebP or standalone SVG with the declared content type.'
    )
  }
  const png = await sharp(bytes, { limitInputPixels: 32_000_000 })
    .resize({
      width: 1200,
      height: 1200,
      fit: 'inside',
      withoutEnlargement: true
    })
    .png()
    .toBuffer()
  if (png.length > 3_000_000)
    return sharp(png)
      .resize({
        width: 800,
        height: 800,
        fit: 'inside',
        withoutEnlargement: true
      })
      .png()
      .toBuffer()
  return png
}

export async function finishArtworkUpload(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  asset: DesignAsset
) {
  if (asset.role !== 'design' || asset.uploaded_at) return
  const prefix = `upload:${asset.id}:`
  if (!asset.source_url.startsWith(prefix))
    throw new Error('The design asset has no pending upload.')
  const staging = db.storage.from(stagingBucket)
  const file = await staging.download(asset.path)
  if (file.error || !file.data)
    throw new Error('Upload the artwork to its signed URL before previewing.')
  const png = await rasterizeArtwork(
    Buffer.from(await file.data.arrayBuffer()),
    asset.source_url.slice(prefix.length)
  )
  const saved = await db.storage
    .from(clientAssetBucket)
    .upload(asset.path, png, { contentType: 'image/png', upsert: true })
  if (saved.error) throw new Error('The cleaned artwork could not be stored.')
  await designRpc(db, 'client_design_complete_upload', {
    t: actor.tenant_id,
    actor: actor.actor_id,
    job: job.id,
    p_lease: job.lease,
    asset: asset.id
  })
  await staging.remove([asset.path])
}
