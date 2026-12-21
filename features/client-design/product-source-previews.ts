import 'server-only'
import sharp from 'sharp'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import { pictureFor } from '@/features/popups/photo-check-worker'
import type { ClientDesignDb } from './store'
import { canPlaceProductPhoto, type ProductPhoto } from './product-photos'

const sourceFetcher = createImageFetcher({
  accept: 'image/webp,image/png,image/jpeg',
  protocols: ['https:'],
  ports: ['443']
})

export async function recoverProductSource(
  db: ClientDesignDb,
  folder: string,
  photo: ProductPhoto
) {
  const storage = db.storage.from('reference-campaigns')
  const path = `${folder}/claude-product-source-${photo.id}.jpg`
  const existing = await storage.createSignedUrl(path, 7200)
  if (!existing.error && existing.data?.signedUrl)
    return existing.data.signedUrl

  try {
    const image = await pictureFor(sourceFetcher, photo.url, {
      timeoutMs: 3000
    })
    if ('failure' in image) return null
    const source = sharp(Buffer.from(image.base64, 'base64'), {
      limitInputPixels: 32_000_000
    })
    const stats = await source.stats()
    if (
      stats.channels.every(({ min, max }) => max - min <= 2) ||
      stats.channels[3]?.max === 0
    )
      return null
    const bytes = await source
      .autoOrient()
      .resize({
        width: 900,
        height: 1200,
        fit: 'inside',
        withoutEnlargement: true
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer()
    const saved = await storage.upload(path, bytes, {
      contentType: 'image/jpeg',
      upsert: true
    })
    if (saved.error) return null
    return (await storage.createSignedUrl(path, 7200)).data?.signedUrl ?? null
  } catch {
    return null
  }
}

export async function productPhotoOptions(
  db: ClientDesignDb,
  folder: string,
  inventory: { photos: ProductPhoto[]; cutout: ProductPhoto | null }
) {
  const ordered = [
    ...inventory.photos.filter((photo) => photo.has_claims !== null),
    ...(inventory.cutout ? [inventory.cutout] : [])
  ]
    .map((photo) => ({
      ...photo,
      usage: canPlaceProductPhoto(photo)
        ? 'email_or_reference'
        : 'reference_only'
    }))
    .sort(
      (a, b) =>
        a.usage.localeCompare(b.usage) ||
        Number(b.visual_label?.packaging === 'clear') -
          Number(a.visual_label?.packaging === 'clear') ||
        Number(b.kind === 'packshot') - Number(a.kind === 'packshot')
    )
  if (ordered.some(({ usage }) => usage === 'email_or_reference'))
    return ordered

  // A store can have valid product art with callouts and no clean packshot.
  // Give Claude a GROS-hosted copy of the best actual packaging reference.
  const references = ordered.length ? ordered : inventory.photos
  for (const photo of references.slice(0, 3)) {
    const previewUrl = await recoverProductSource(db, folder, photo)
    if (previewUrl)
      return [
        {
          ...photo,
          url: previewUrl,
          original_catalog_url: photo.url,
          usage: 'reference_only'
        },
        ...ordered.filter(({ id }) => id !== photo.id)
      ]
  }
  if (ordered.length) return ordered

  return []
}
