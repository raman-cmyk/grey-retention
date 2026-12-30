import 'server-only'
import sharp from 'sharp'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import type { AiImage } from '@/lib/providers/contracts'

const tile = 300
const gap = 10
const columns = 4
export const picturesPerSheet = 12

const fetcher = createImageFetcher({
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443'],
  types: /^(?:image\/(?:png|jpeg|webp|gif)|application\/octet-stream)(?:;|$)/i
})

export type LoadedPicture = { data: Buffer; width: number; height: number }

/** A picture made small enough to look at; null when it cannot be read. */
export async function loadPicture(url: string): Promise<LoadedPicture | null> {
  try {
    const got = await fetcher.fetch(url, {
      maxBytes: 12_000_000,
      timeoutMs: 8000
    })
    if (!got.ok) return null
    const { data, info } = await sharp(got.bytes, {
      limitInputPixels: 60_000_000
    })
      .autoOrient()
      .resize({ width: 800, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
    return { data, width: info.width, height: info.height }
  } catch {
    return null
  }
}

/** Digits as blocks: the server has no fonts to write a number with. */
const digits = [
  '111101101101111',
  '010110010010111',
  '111001111100111',
  '111001111001111',
  '101101111001001',
  '111100111001111',
  '111100111101111',
  '111001001001001',
  '111101111101111',
  '111101111001111'
]
function badge(number: number) {
  const unit = 8
  const text = String(number)
  const width = (text.length * 4 + 1) * unit
  const blocks = [...text].flatMap((digit, at) =>
    [...digits[Number(digit)]!].flatMap((on, i) =>
      on === '1'
        ? [
            `<rect x="${(1 + at * 4 + (i % 3)) * unit}" y="${(1 + Math.floor(i / 3)) * unit}" width="${unit}" height="${unit}" fill="#fff"/>`
          ]
        : []
    )
  )
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${7 * unit}"><rect width="100%" height="100%" fill="#000"/>${blocks.join('')}</svg>`
  )
}

const asImage = (data: Buffer): AiImage => ({
  mediaType: 'image/jpeg',
  base64: data.toString('base64')
})

/** One sheet of up to twelve whole pictures, each with its number. */
export async function pictureSheet(
  pictures: readonly { number: number; picture: LoadedPicture }[]
): Promise<AiImage> {
  const shown = pictures.slice(0, picturesPerSheet)
  const layers = await Promise.all(
    shown.map(async ({ number, picture }, i) => {
      const left = gap + (i % columns) * (tile + gap)
      const top = gap + Math.floor(i / columns) * (tile + gap)
      return [
        {
          input: await sharp(picture.data)
            .resize({
              width: tile,
              height: tile,
              fit: 'contain',
              background: '#dddddd'
            })
            .toBuffer(),
          left,
          top
        },
        { input: badge(number), left, top }
      ]
    })
  )
  const rows = Math.ceil(shown.length / columns)
  const across = Math.min(shown.length, columns)
  return asImage(
    await sharp({
      create: {
        width: gap + across * (tile + gap),
        height: gap + rows * (tile + gap),
        channels: 3,
        background: '#ffffff'
      }
    })
      .composite(layers.flat())
      .jpeg({ quality: 82 })
      .toBuffer()
  )
}

/** A whole email in one picture is too tall for a sheet: up to three parts. */
export const isTall = (picture: LoadedPicture) =>
  picture.height > picture.width * 2.5
export async function tallParts(picture: LoadedPicture): Promise<AiImage[]> {
  const count = Math.min(3, Math.ceil(picture.height / (picture.width * 2)))
  const height = Math.ceil(picture.height / count)
  return Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const top = i * height
      return asImage(
        await sharp(picture.data)
          .extract({
            left: 0,
            top,
            width: picture.width,
            height: Math.min(height, picture.height - top)
          })
          .jpeg({ quality: 80 })
          .toBuffer()
      )
    })
  )
}
