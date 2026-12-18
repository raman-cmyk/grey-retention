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
  maxWidth = 450,
  visualFormat: 'full_screenshot' | 'photo' = 'full_screenshot'
) {
  const source = sharp(bytes, { limitInputPixels: 24_000_000 })
  const { width, height, format } = await source.metadata()
  if (!width || !height || width > 1200 || height > 20000)
    throw new Error('The visual capture exceeds the design review bounds.')

  // Keep the whole canvas inside Claude's image limits and the MCP response budget.
  const scale = Math.min(
    1,
    maxWidth / width,
    8000 / height,
    Math.sqrt(3_000_000 / (width * height))
  )
  const forwarded =
    scale === 1 && format === 'jpeg' && bytes.byteLength <= 3_000_000
      ? Buffer.from(bytes)
      : await source
          .resize({
            width: Math.max(1, Math.floor(width * scale)),
            height: Math.max(1, Math.floor(height * scale)),
            fit: 'inside',
            withoutEnlargement: true
          })
          .jpeg({ quality: 82 })
          .toBuffer()
  if (forwarded.byteLength > 3_000_000)
    throw new Error('The full screenshot is too large to send to Claude.')
  return new DesignToolVisual(
    {
      ...brief,
      visual: {
        width,
        height,
        format: visualFormat,
        sha256: visualDigest(bytes)
      }
    },
    [
      {
        type: 'image',
        mimeType: 'image/jpeg',
        data: forwarded.toString('base64')
      }
    ]
  )
}

/** Keep the full draft first, with detail tiles when there are QA repairs. */
export async function designDiagnosticVisual(
  bytes: Uint8Array,
  brief: Record<string, unknown>
) {
  const full = await designVisual(bytes, brief)
  const source = sharp(bytes, { limitInputPixels: 24_000_000 })
  const { width, height } = await source.metadata()
  if (!width || !height || height <= 1000)
    return new DesignToolVisual({ ...full.brief, tiles: 1 }, full.images)
  const count = Math.min(6, Math.ceil(height / 1000))
  const tiles = await Promise.all(
    Array.from({ length: count }, async (_, i): Promise<VisualImage> => {
      const top = Math.floor((height * i) / count)
      const bottom = Math.floor((height * (i + 1)) / count)
      const tile = await source
        .clone()
        .extract({ left: 0, top, width, height: bottom - top })
        .resize({
          width: 375,
          height: 1000,
          fit: 'inside',
          withoutEnlargement: true
        })
        .jpeg({ quality: 72 })
        .toBuffer()
      return {
        type: 'image',
        mimeType: 'image/jpeg',
        data: tile.toString('base64')
      }
    })
  )
  const images = [...full.images, ...tiles]
  return images.reduce((total, img) => total + img.data.length, 0) > 4_000_000
    ? new DesignToolVisual({ ...full.brief, tiles: 1 }, full.images)
    : new DesignToolVisual({ ...full.brief, tiles: tiles.length }, images)
}
