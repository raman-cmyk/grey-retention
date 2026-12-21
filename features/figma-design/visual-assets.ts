import 'server-only'
import sharp from 'sharp'
import { sniffImage } from '@/features/competitors/inbox/images'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import type { AiImage } from '@/lib/providers/contracts'
import type { BrandArchive } from './archive'
export type BrandVisual = {
  image: AiImage
  assets: {
    url: string
    label: string
    column: number
    row: number
    available?: boolean
    metadata?: Record<string, unknown>
  }[]
}
/** Inspection sheets show every archived image to the planner, without changing source assets. */
export async function brandVisualAssets(
  archive: BrandArchive,
  hosts: string[],
  fetcher?: ImageFetcher,
  inspect?: (bytes: Buffer) => Promise<Record<string, unknown>>
): Promise<BrandVisual[]> {
  const assets = [...new Map(archive.assets.map((a) => [a.url, a])).values()]
  if (assets.length > 112)
    throw Error('Brand visual archive needs a chunked planning pass')
  if (!assets.length) return []
  const reader =
    fetcher ??
    createImageFetcher({
      protocols: ['https:'],
      ports: ['443'],
      allowHost: (h) => hosts.includes(h),
      types: /^image\/(png|jpeg|webp|gif)\b/i,
      userAgent: 'node',
      accept: '*/*'
    })
  const sheets: BrandVisual[] = []
  let used = 0,
    readable = 0
  const deadline = Date.now() + 45000
  for (let at = 0; at < assets.length; at += 16) {
    const batch = assets.slice(at, at + 16),
      tiles = [],
      available: boolean[] = [],
      metadata: (Record<string, unknown> | undefined)[] = []
    if (Date.now() > deadline) throw Error('Brand visual inspection timed out')
    const fetched = await Promise.allSettled(
      batch.map((asset) =>
        reader.fetch(asset.url, {
          maxBytes: 8000000,
          timeoutMs:
            asset.kind === 'logo' || asset.kind === 'product' ? 8000 : 3000
        })
      )
    )
    for (let i = 0; i < batch.length; i++) {
      const candidate = fetched[i]
      if (
        candidate.status !== 'fulfilled' ||
        !candidate.value.ok ||
        !sniffImage(candidate.value.bytes)
      ) {
        available.push(false)
        metadata.push(undefined)
        tiles.push({
          input: Buffer.from(
            '<svg width="256" height="256"><rect width="256" height="256" fill="#dddddd"/><text x="35" y="130" font-size="24">Unavailable</text></svg>'
          ),
          left: (i % 4) * 256,
          top: Math.floor(i / 4) * 256
        })
        continue
      }
      readable++
      available.push(true)
      const result = candidate.value
      metadata.push(
        inspect ? await inspect(Buffer.from(result.bytes)) : undefined
      )
      used += result.bytes.length
      if (used > 128000000)
        throw Error('Brand visual archive exceeds inspection allowance')
      const thumbnail = await sharp(result.bytes, {
        limitInputPixels: 40000000
      })
        .resize(256, 256, { fit: 'contain', background: '#f2f2f2' })
        .png()
        .toBuffer()
      tiles.push({
        input: thumbnail,
        left: (i % 4) * 256,
        top: Math.floor(i / 4) * 256
      })
    }
    const bytes = await sharp({
      create: {
        width: 1024,
        height: Math.ceil(batch.length / 4) * 256,
        channels: 3,
        background: '#f2f2f2'
      }
    })
      .composite(tiles)
      .jpeg({ quality: 85 })
      .toBuffer()
    sheets.push({
      image: { mediaType: 'image/jpeg', base64: bytes.toString('base64') },
      assets: batch.map((a, i) => ({
        url: a.url,
        label: a.label,
        column: i % 4,
        row: Math.floor(i / 4),
        available: available[i],
        ...(metadata[i] ? { metadata: metadata[i] } : {})
      }))
    })
  }
  if (!readable)
    throw Error('Brand visual unavailable: no readable brand images')
  return sheets
}
