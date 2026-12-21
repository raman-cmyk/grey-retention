import 'server-only'
import sharp from 'sharp'
import {
  parseEmailFile,
  readDesignFile
} from '@/features/competitors/email-import/parse'
import { prepareAttachment } from '@/features/gros/files'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import type { AiImage } from '@/lib/providers/contracts'
import { catalogFileKind } from './contracts'
import { FigmaImportError } from './figma'

const renderer = createImageFetcher({
  protocols: ['https:'],
  ports: ['443'],
  allowHost: (host) =>
    /^figma-alpha-api\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host) ||
    host === 's3-alpha-sig.figma.com' ||
    host === 's3-alpha.figma.com',
  types: /^image\/(?:png|jpeg|webp)(?:;|$)/i
})

export async function downloadFigmaExport(url: string) {
  const image = await renderer.fetch(url, {
    maxBytes: 16_000_000,
    timeoutMs: 10_000
  })
  if (!image.ok) throw new FigmaImportError('figma_export_unavailable')
  return image.bytes
}

export class SourceUnreadable extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

export async function visualEvidence(bytes: Uint8Array) {
  try {
    const image = sharp(bytes, {
      limitInputPixels: 40_000_000,
      failOn: 'error'
    })
    if (
      !['png', 'jpeg', 'webp'].includes((await image.metadata()).format ?? '')
    )
      throw new Error('unsupported')
    const preview = await image
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize({
        width: 760,
        height: 9000,
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
    const { height, width } = preview.info
    if (preview.data.length > 4_000_000) throw new Error('oversized')
    // Keep body copy readable on tall essays or full email designs. Cover the
    // complete image in up to six ordered crops rather than shrinking height.
    const count = Math.min(6, Math.max(1, Math.ceil(height / 1200)))
    const visuals: AiImage[] = await Promise.all(
      Array.from({ length: count }, async (_, index) => {
        const top = Math.floor((index * height) / count)
        const bottom = Math.floor(((index + 1) * height) / count)
        const data = await sharp(preview.data)
          .extract({ left: 0, top, width, height: bottom - top })
          .jpeg({ quality: 83 })
          .toBuffer()
        return {
          mediaType: 'image/jpeg' as const,
          base64: data.toString('base64')
        }
      })
    )
    return { preview: preview.data, visuals }
  } catch {
    throw new SourceUnreadable('unreadable_image')
  }
}

export async function uploadEvidence(name: string, bytes: Uint8Array) {
  const kind = catalogFileKind(name)
  if (!kind) throw new SourceUnreadable('unsupported_file')
  if (kind === 'image')
    return { subject: '', text: '', ...(await visualEvidence(bytes)) }
  if (kind === 'pdf') {
    try {
      const pdf = prepareAttachment(name, bytes)
      return {
        subject: '',
        text: '',
        preview: undefined,
        visuals: [
          {
            mediaType: 'application/pdf' as const,
            base64: Buffer.from(bytes).toString('base64'),
            estimatedPages: pdf.pages ?? undefined
          }
        ]
      }
    } catch {
      throw new SourceUnreadable('unreadable_pdf')
    }
  }

  const result = await parseEmailFile(bytes, kind, {
    fileName: name,
    title: ''
  })
  const design = kind !== 'text' ? await readDesignFile(bytes, kind) : null
  if (!result.ok && !design?.ok) throw new SourceUnreadable(result.code)
  const visuals: AiImage[] = []
  let preview: Buffer | undefined
  if (design?.ok) {
    // Include only the artwork embedded in the message. An inbound email
    // can contain tracking pixels and arbitrary remote URLs.
    for (const picture of design.related.slice(0, 3)) {
      try {
        const copy = await visualEvidence(picture.bytes)
        if (copy.preview.length < 3000) continue
        preview ??= copy.preview
        visuals.push(...copy.visuals.slice(0, 2))
      } catch {
        // The rest of the evidence can still be labelled.
      }
    }
  }
  return {
    subject: result.ok ? result.value.subject : '',
    text: result.ok ? result.value.readableText : '',
    preview,
    visuals
  }
}
