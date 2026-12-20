import 'server-only'
import sharp from 'sharp'
import type { AiImage } from './contracts'

/**
 * ADM-EMAIL-CATALOG-002: Claude refuses a picture with a side over 8,000
 * pixels and shrinks the long side to about 1,568, so a full-height email
 * screenshot would be refused or unreadable. Tall pictures are sent as
 * ordered slices instead, top to bottom, each easy to read.
 */
const sliceHeight = 1_400
const maxWidth = 1_000
const maxSlices = 8
const tallFrom = 2_000

export async function claudeReadyImages(images: AiImage[] = []) {
  const ready: AiImage[] = []
  for (const image of images) {
    if (image.mediaType === 'application/pdf') {
      ready.push(image)
      continue
    }
    try {
      const bytes = Buffer.from(image.base64, 'base64')
      const meta = await sharp(bytes, {
        limitInputPixels: 60_000_000
      }).metadata()
      const width = meta.width ?? 0
      const height = meta.height ?? 0
      if (height <= tallFrom && width <= maxWidth * 2) {
        ready.push(image)
        continue
      }
      const scaled = await sharp(bytes, { limitInputPixels: 60_000_000 })
        .rotate()
        .flatten({ background: '#ffffff' })
        .resize({ width: Math.min(width, maxWidth), withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer({ resolveWithObject: true })
      const tall = scaled.info.height
      const count = Math.min(
        maxSlices,
        Math.max(1, Math.ceil(tall / sliceHeight))
      )
      for (let index = 0; index < count; index++) {
        const top = Math.floor((index * tall) / count)
        const bottom = Math.floor(((index + 1) * tall) / count)
        const slice = await sharp(scaled.data)
          .extract({
            left: 0,
            top,
            width: scaled.info.width,
            height: bottom - top
          })
          .jpeg({ quality: 82 })
          .toBuffer()
        ready.push({
          mediaType: 'image/jpeg',
          base64: slice.toString('base64')
        })
      }
    } catch {
      // An unreadable picture is sent as it is; the provider then answers.
      ready.push(image)
    }
  }
  return ready
}
