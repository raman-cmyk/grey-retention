import 'server-only'
import sharp from 'sharp'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import type { AiImage } from '@/lib/providers/contracts'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { contrast } from './contrast'
import { maxPictures } from './from-agent'
import { cleanLink, pagePictures } from './from-link'

/**
 * POP-FROM-001: the pictures of a popup the owner likes, from his file or
 * from a link. A link is opened like every other stranger's address: https
 * only, never a private address (checked again on each redirect), no
 * cookies, a size and a time limit. Its page is only read for the pictures
 * it names; none of its code runs. Every picture is decoded and drawn
 * again as a plain JPEG before the AI sees it.
 */

export const sourceLimits = {
  uploadBytes: 4_000_000,
  pictureBytes: 12_000_000,
  pageMs: 8_000,
  pictureMs: 8_000,
  /** The longest side the AI gets. */
  side: 1400
}

/** A decoded, shrunk JPEG for the AI; null when it is not a usable picture. */
export async function readPicture(bytes: Uint8Array): Promise<AiImage | null> {
  if (!sniffImage(bytes)) return null
  try {
    const picture = sharp(bytes, { limitInputPixels: 50_000_000 }).rotate()
    const { width = 0, height = 0 } = await picture.metadata()
    // A logo or a tracking dot is no popup.
    if (width < 200 || height < 150) return null
    const jpeg = await picture
      .resize({
        width: sourceLimits.side,
        height: sourceLimits.side,
        fit: 'inside',
        withoutEnlargement: true
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82 })
      .toBuffer()
    return { mediaType: 'image/jpeg', base64: jpeg.toString('base64') }
  } catch {
    return null
  }
}

const linkFetcher = createImageFetcher({
  ports: ['443'],
  protocols: ['https:'],
  accept: 'text/html,application/xhtml+xml,image/*;q=0.9',
  types:
    /^\s*(text\/html|application\/xhtml\+xml|image\/(png|jpe?g|webp|gif))\b/i
})
const pictureFetcher = createImageFetcher({
  ports: ['443'],
  protocols: ['https:'],
  types: /^\s*image\/(png|jpe?g|webp|gif)\b/i
})

export type LinkPictures =
  | { ok: true; images: AiImage[] }
  | { ok: false; why: 'link' | 'closed' | 'empty' }

/** The picture a link is, or the ones its page shows when it is shared. */
export async function picturesFromLink(
  link: string,
  fetchers: { page: ImageFetcher; picture: ImageFetcher } = {
    page: linkFetcher,
    picture: pictureFetcher
  }
): Promise<LinkPictures> {
  const url = cleanLink(link)
  if (!url) return { ok: false, why: 'link' }
  const got = await fetchers.page.fetch(url, {
    maxBytes: sourceLimits.pictureBytes,
    timeoutMs: sourceLimits.pageMs
  })
  if (!got.ok) return { ok: false, why: 'closed' }
  if (sniffImage(got.bytes)) {
    const image = await readPicture(got.bytes)
    return image ? { ok: true, images: [image] } : { ok: false, why: 'empty' }
  }
  const html = new TextDecoder('utf-8', { fatal: false }).decode(got.bytes)
  const read = await Promise.all(
    pagePictures(html, got.url ?? url)
      .slice(0, maxPictures)
      .map(async (address) => {
        const picture = await fetchers.picture.fetch(address, {
          maxBytes: sourceLimits.pictureBytes,
          timeoutMs: sourceLimits.pictureMs
        })
        return picture.ok ? readPicture(picture.bytes) : null
      })
  )
  const images = read.filter((i): i is AiImage => !!i)
  return images.length ? { ok: true, images } : { ok: false, why: 'empty' }
}

/**
 * Whether the brand's logo can be seen on this background. A dark logo on
 * a dark popup would vanish; the popup then shows the brand's name. A
 * logo that cannot be read counts as visible: it is the brand's own.
 */
export async function logoShows(
  logo: string,
  surface: string,
  fetcher: ImageFetcher = pictureFetcher
): Promise<boolean> {
  const got = await fetcher
    .fetch(logo, { maxBytes: 3_000_000, timeoutMs: 3_000 })
    .catch(() => null)
  if (!got?.ok || !sniffImage(got.bytes)) return true
  try {
    const { data, info } = await sharp(got.bytes, {
      limitInputPixels: 50_000_000
    })
      .resize({ width: 64, height: 64, fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    let seen = 0
    let solid = 0
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 3]! < 128) continue
      solid += 1
      const hex = `#${[0, 1, 2].map((c) => data[i + c]!.toString(16).padStart(2, '0')).join('')}`
      if (contrast(hex, surface) >= 1.8) seen += 1
    }
    return solid === 0 || seen / solid >= 0.4
  } catch {
    return true
  }
}
