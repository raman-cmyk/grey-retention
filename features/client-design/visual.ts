import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'

export const visualDigest = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')

type VisualImage = { type: 'image'; mimeType: 'image/jpeg'; data: string }

export class DesignToolVisual {
  constructor(
    readonly brief: Record<string, unknown>,
    readonly images: VisualImage[]
  ) {}
}

export async function designVisual(
  bytes: Uint8Array,
  brief: Record<string, unknown>,
  tileWidth = 450
) {
  const source = sharp(bytes, { limitInputPixels: 24_000_000 })
  const { width, height } = await source.metadata()
  if (!width || !height || width > 1200 || height > 20000)
    throw new Error('The visual capture exceeds the design review bounds.')
  const tileCount = Math.min(6, Math.ceil(height / 1000))
  const images = await Promise.all(
    Array.from(
      { length: tileCount },
      async (_, index): Promise<VisualImage> => {
        const top = Math.floor((index * height) / tileCount)
        const bottom = Math.floor(((index + 1) * height) / tileCount)
        const tile = await source
          .clone()
          .extract({ left: 0, top, width, height: bottom - top })
          .resize({
            width: tileWidth,
            height: 1500,
            fit: 'inside',
            withoutEnlargement: true
          })
          .jpeg({ quality: 76 })
          .toBuffer()
        return {
          type: 'image',
          mimeType: 'image/jpeg',
          data: tile.toString('base64')
        }
      }
    )
  )
  return new DesignToolVisual(
    {
      ...brief,
      visual: {
        width,
        height,
        tiles: images.length,
        sha256: visualDigest(bytes)
      }
    },
    images
  )
}
