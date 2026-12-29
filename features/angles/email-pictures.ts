import 'server-only'
import sharp from 'sharp'
import { imageRefs, sniffImage } from '@/features/inbox/images'
import type { Ask } from '@/features/intelligence/passes'
import type { AiImage } from '@/lib/providers/contracts'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { emailPictureReader, pictureWordsOutput } from './email-picture-reader'
import { clean } from './email-words'
import { cut } from './words'

/** The most characters kept of one email's pictures. */
export const maxPictureWords = 4_000

const limits = {
  /** The first pictures of an email that are opened, half at a time. */
  pictures: 18,
  atOnce: 9,
  bytes: 5_000_000,
  pixels: 40_000_000,
  /** One picture; two rounds of them at most. */
  fetchMs: 3_000,
  /** Icons, lines and open pixels hold no words. */
  minWidth: 200,
  minHeight: 30
}

/** The email's pictures under each other, cut in sheets one call can read. */
const sheet = {
  width: 640,
  height: 1_200,
  /** A line of text on a cut stands whole on one of the two sheets. */
  overlap: 80,
  most: 8
}
const longest = sheet.most * (sheet.height - sheet.overlap) + sheet.overlap

/** The host asks to come back, or has trouble of its own. */
const later = (status: number) =>
  status >= 500 || status === 408 || status === 425 || status === 429

/**
 * The pictures that opened, in the order of the email. `late`: one did not
 * open that may open later. One that is refused, gone, too big or no picture
 * never will, so nothing waits for it: stores keep a dead icon in every
 * email. A host that is not there counts only when nothing opened at all.
 */
async function open(urls: readonly string[], fetcher: ImageFetcher) {
  const found: Uint8Array[] = []
  let late = false
  let lost = false
  for (let i = 0; i < urls.length; i += limits.atOnce) {
    const read = await Promise.all(
      urls.slice(i, i + limits.atOnce).map((url) =>
        fetcher.fetch(url, {
          maxBytes: limits.bytes,
          timeoutMs: limits.fetchMs
        })
      )
    )
    for (const picture of read)
      if (picture.ok) found.push(picture.bytes)
      else if (picture.failure === 'timeout') late = true
      else if (picture.failure === 'broken')
        if (picture.status === undefined) lost = true
        else if (later(picture.status)) late = true
  }
  return { found, late: late || (lost && !found.length) }
}

/** The pictures under each other as sheets; none when none is big enough. */
export async function pictureSheets(
  pictures: readonly Uint8Array[]
): Promise<AiImage[]> {
  const placed: { input: Buffer; left: number; top: number }[] = []
  let height = 0
  for (const bytes of pictures) {
    if (height >= longest) break
    if (!sniffImage(bytes)) continue
    try {
      const picture = sharp(bytes, { limitInputPixels: limits.pixels })
      const size = await picture.metadata()
      if (size.width < limits.minWidth || size.height < limits.minHeight)
        continue
      const made = await picture
        .autoOrient()
        .resize({ width: sheet.width, withoutEnlargement: true })
        // Grey shows both white and black words on a see-through picture.
        .flatten({ background: '#808080' })
        .png({ compressionLevel: 1 })
        .toBuffer({ resolveWithObject: true })
      const kept = Math.min(made.info.height, longest - height)
      placed.push({
        input:
          kept === made.info.height
            ? made.data
            : await sharp(made.data)
                .extract({
                  left: 0,
                  top: 0,
                  width: made.info.width,
                  height: kept
                })
                .png({ compressionLevel: 1 })
                .toBuffer(),
        left: 0,
        top: height
      })
      height += kept
    } catch {
      // Not a picture we can open: the others still count.
    }
  }
  if (!placed.length) return []
  const all = await sharp({
    create: {
      width: sheet.width,
      height,
      channels: 3,
      background: '#ffffff'
    }
  })
    .composite(placed)
    .png({ compressionLevel: 1 })
    .toBuffer()
  const sheets: AiImage[] = []
  for (let top = 0; ; top += sheet.height - sheet.overlap) {
    const cut = await sharp(all)
      .extract({
        left: 0,
        top,
        width: sheet.width,
        height: Math.min(sheet.height, height - top)
      })
      .jpeg({ quality: 84 })
      .toBuffer()
    sheets.push({ mediaType: 'image/jpeg', base64: cut.toString('base64') })
    if (top + sheet.height >= height) return sheets
  }
}

export type PictureRead =
  /** Null: the email has no pictures with words. */
  { words: string | null } | { failed: string }

/**
 * The words on the pictures of one email. Opens the pictures as anyone who
 * got the email does (GET only) and asks the AI once; an email without
 * pictures costs nothing. The fake AI reads nothing. A picture that may open
 * later fails the email before the AI is paid, but on the `last` try the
 * others are read without it.
 */
export async function readPictureWords(
  html: string,
  fetcher: ImageFetcher,
  ask: Ask,
  callerKey: string,
  last = false
): Promise<PictureRead> {
  const urls = imageRefs(html.slice(0, 200_000))
    .map((ref) => ref.target)
    .filter((url) => /^https:/i.test(url))
    .slice(0, limits.pictures)
  if (!urls.length) return { words: null }
  const { found, late } = await open(urls, fetcher)
  if (late && (!last || !found.length)) return { failed: 'pictures_not_opened' }
  const sheets = await pictureSheets(found)
  if (!sheets.length) return { words: null }
  let answer
  try {
    answer = await ask(
      emailPictureReader,
      { sheets },
      { callerKey, tier: 'label', industry: null }
    )
  } catch {
    return { failed: 'model_failed' }
  }
  if (!answer.ok) return { failed: answer.code.slice(0, 60) }
  if (answer.provider === 'fake') return { failed: 'fake_ai' }
  const read = pictureWordsOutput.safeParse(answer.content)
  if (!read.success) return { failed: 'model_unusable' }
  return {
    words:
      cut(clean(read.data.lines).toWellFormed(), maxPictureWords).trim() || null
  }
}
