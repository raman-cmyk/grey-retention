import 'server-only'
import { createHash } from 'node:crypto'
import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { AiImage } from '@/lib/providers/contracts'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import {
  downloadGrosFile,
  fileRpc,
  storedFileSchema
} from '@/features/gros/file-store'
import { sectionEmail } from '@/features/competitors/inbox/sections'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import {
  imageRefs,
  sniffImage,
  dataUri
} from '@/features/competitors/inbox/images'
import { liveImageFetcher } from '@/features/competitors/inbox/image-fetch'
import type { ReplicaRequest } from './contracts'

type Db = SupabaseClient<Database>
export class ReplicaSourceError extends Error {}
export type ReplicaSource = {
  html: string | null
  sections: { ordinal: number; html: string }[]
  images: AiImage[]
  visualMap: string[]
  names: string[]
  subject: string
  digest: string
}

/** Ignore only positively identified tracking pixels, never unmeasured art. */
export function visibleReferenceHtml(html: string) {
  const doc = parse(originalPreviewHtml(html))
  const walk = (parent: T.ParentNode) => {
    parent.childNodes = parent.childNodes.filter((n) => {
      if (!('tagName' in n) || n.tagName !== 'img') return true
      const dimension = (key: string) => {
        const v = n.attrs.find((a) => a.name === key)?.value
        return v && /^\d+$/.test(v) ? Number(v) : null
      }
      const w = dimension('width'),
        h = dimension('height')
      return !(w !== null && h !== null && w <= 3 && h <= 3)
    })
    for (const n of parent.childNodes) if ('childNodes' in n) walk(n)
  }
  walk(doc)
  return doc
}

export async function sourceFromHtml(
  html: string,
  meta: { names: string[]; subject: string },
  fetcher: ImageFetcher = liveImageFetcher
): Promise<ReplicaSource> {
  // No partial markup: if too large, stop before spending AI on an incomplete design.
  const safe = serialize(visibleReferenceHtml(html))
  if (safe.length > 80000)
    throw new ReplicaSourceError(
      'This reference is too large to inspect completely. Attach a full-length screenshot instead.'
    )
  const sections = sectionEmail(safe).sections.map(({ ordinal, html }) => ({
    ordinal,
    html
  }))
  if (!sections.length)
    throw new ReplicaSourceError(
      'No readable layout was found in this reference. Attach a screenshot instead.'
    )
  // Source web fonts are geometry context, not visual image attachments.
  const refs = imageRefs(safe.replace(/@font-face\s*\{[^}]*\}/gi, ''))
  if (refs.length > 10)
    throw new ReplicaSourceError(
      'This reference has more than ten visual assets. Attach a full-length screenshot so every section can be inspected.'
    )
  const images: AiImage[] = [],
    visualMap: string[] = []
  // Bound total network time as well as bytes; the fetcher pins public DNS and
  // repeats its private-address/port/redirect checks on every hop.
  const results = await Promise.all(
    refs.map(async (ref) => {
      if (ref.source === 'cid')
        throw new ReplicaSourceError(
          'An embedded reference image cannot be read. Attach a screenshot instead.'
        )
      const inline = ref.source === 'inline' ? dataUri(ref.target) : null
      const got = inline
        ? { ok: true as const, bytes: inline }
        : await fetcher.fetch(ref.target, {
            maxBytes: 1_500_000,
            timeoutMs: 8000
          })
      if (!got.ok)
        throw new ReplicaSourceError(
          'A reference image is unavailable. Attach a screenshot to preserve the complete design.'
        )
      const type = sniffImage(got.bytes)
      if (!type || type.ext === 'gif')
        throw new ReplicaSourceError(
          'A reference image cannot be inspected in this format. Attach a screenshot of the email instead.'
        )
      return {
        ref,
        bytes: got.bytes,
        mediaType: type.contentType as AiImage['mediaType']
      }
    })
  )
  if (results.reduce((n, r) => n + r.bytes.length, 0) > 6_000_000)
    throw new ReplicaSourceError(
      'The reference images are too large. Attach a full-length screenshot instead.'
    )
  for (const r of results) {
    images.push({
      mediaType: r.mediaType,
      base64: Buffer.from(r.bytes).toString('base64')
    })
    visualMap.push(
      `Visual ${images.length}: ${r.ref.source === 'inline' ? 'embedded image ' + r.ref.ordinal : r.ref.target}`
    )
  }
  const digest = createHash('sha256').update(safe)
  for (const image of images) digest.update(image.base64)
  return {
    html: safe,
    sections,
    images,
    visualMap,
    ...meta,
    digest: digest.digest('hex')
  }
}

/** The privileged reader repeats authorization on every resumed build. */
export async function readReplicaSource(
  db: Db,
  tenant: string,
  chat: string,
  request: ReplicaRequest
) {
  if (request.source === 'library') {
    const original = await readReferenceOriginal(
      db,
      tenant,
      request.id,
      Date.now()
    )
    if (!original)
      throw new ReplicaSourceError(
        'This reference is hidden, removed or unavailable to this workspace. Choose an email from a brand you follow.'
      )
    const brand = await db
      .from('competitor_captures')
      .select('brand_name,domain')
      .eq('id', original.captureId)
      .maybeSingle()
    if (brand.error)
      throw new ReplicaSourceError('The reference brand could not be read.')
    return sourceFromHtml(original.html, {
      subject: original.subject,
      names: [brand.data?.brand_name, brand.data?.domain].filter(
        (v): v is string => !!v
      )
    })
  }
  const row = await fileRpc(db)('gros_file_for_turn', {
    t: tenant,
    chat,
    file: request.id
  })
  const parsed = storedFileSchema.safeParse(row.data)
  if (row.error || !parsed.success)
    throw new ReplicaSourceError(
      'Choose a reference attached to this conversation.'
    )
  const file = parsed.data
  const data = await downloadGrosFile(db, file)
  if (data.text !== null) {
    if (!/<(?:html|table|body|div)\b/i.test(data.text))
      throw new ReplicaSourceError(
        'Attach an email HTML file or a full-length screenshot as the reference.'
      )
    return sourceFromHtml(data.text, {
      names: [],
      subject: 'Uploaded reference email'
    })
  }
  if (!file.mediaType.startsWith('image/'))
    throw new ReplicaSourceError(
      'Use a PNG, JPEG, WebP screenshot or an HTML file as the reference.'
    )
  return {
    html: null,
    sections: [],
    images: [
      {
        mediaType: file.mediaType as AiImage['mediaType'],
        base64: Buffer.from(data.bytes).toString('base64')
      }
    ],
    visualMap: [
      'Visual 1: full reference screenshot; inspect all visible sections from top to bottom.'
    ],
    names: [],
    subject: 'Uploaded reference email',
    digest: createHash('sha256').update(data.bytes).digest('hex')
  } satisfies ReplicaSource
}
