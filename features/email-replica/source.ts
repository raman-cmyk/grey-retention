import 'server-only'
import { createHash } from 'node:crypto'
import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { AiImage } from '@/lib/providers/contracts'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import {
  downloadGrosFile,
  fileRpc,
  storedFileSchema
} from '@/features/gros/file-store'
import {
  maxSections,
  sectionEmail
} from '@/features/competitors/inbox/sections'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { captureDesign, type CaptureDesign } from './capture'
import type { ReplicaRequest } from './contracts'
import {
  referenceSectionBlueprint,
  type ReferenceSectionBlueprint
} from './section-blueprint'
import type { RenderedLayout } from './rendered-fidelity'

type Db = SupabaseClient<Database>
export class ReplicaSourceError extends Error {}
export type ReplicaSource = {
  html: string | null
  sections: {
    ordinal: number
    html: string
    blueprint?: ReferenceSectionBlueprint
  }[]
  layout?: RenderedLayout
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
      if (!('tagName' in n)) return true
      // Source markup cannot impersonate our later measurement boundaries.
      n.attrs = n.attrs.filter(
        (a) => !['data-gr-section', 'data-replica-section'].includes(a.name)
      )
      if (n.tagName !== 'img') return true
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
  capture: CaptureDesign = captureDesign
): Promise<ReplicaSource> {
  const safe = serialize(visibleReferenceHtml(html))
  if (safe.length > 2_000_000)
    throw new ReplicaSourceError(
      'This reference exceeds the full-design capture limit. Choose another design.'
    )
  const sectioned = sectionEmail(safe)
  // Classification is capped; a replica must not silently omit its source end.
  if (sectioned.sections.length === maxSections) {
    let end = 0
    for (const section of sectioned.sections) {
      const start = safe.indexOf(section.html, end)
      if (start < 0)
        throw new ReplicaSourceError(
          'This reference has too many sections to preserve completely. Choose a shorter design.'
        )
      end = start + section.html.length
    }
    if (sectionEmail(safe.slice(end)).sections.length)
      throw new ReplicaSourceError(
        'This reference has more than 40 sections. Choose a shorter design so no section is omitted.'
      )
  }
  let sections = sectioned.sections.map(({ ordinal, html }) => ({
    ordinal,
    html,
    blueprint: referenceSectionBlueprint(html)
  }))
  if (!sections.length)
    throw new ReplicaSourceError(
      'No readable design was found. Choose another email.'
    )
  // One full-length render preserves typography, spacing, GIF artwork and
  // sliced art regardless of how many individual pictures the email contains.
  let shot
  try {
    shot = await capture(sectioned.markedHtml)
  } catch (error) {
    throw new ReplicaSourceError(
      error instanceof Error
        ? error.message
        : 'The reference could not be captured. Retry the capture.'
    )
  }
  // A new capture must not masquerade as legacy unmeasured saved input.
  if (!shot.sections?.length)
    throw new ReplicaSourceError(
      'The reference has no measurable visible sections. Retry its capture or choose another design.'
    )
  const expected = new Set(sections.map((s) => s.ordinal))
  const measured = new Set(shot.sections.map((s) => s.ordinal))
  const hidden = new Set(shot.hiddenSections ?? [])
  if (
    !Number.isFinite(shot.width) ||
    !Number.isFinite(shot.height) ||
    shot.width <= 0 ||
    shot.height <= 0 ||
    measured.size !== shot.sections.length ||
    shot.sections.some(
      (s) =>
        !expected.has(s.ordinal) ||
        hidden.has(s.ordinal) ||
        ![s.x, s.y, s.width, s.height].every(Number.isFinite) ||
        s.width <= 0 ||
        s.height <= 0
    ) ||
    [...hidden].some((ordinal) => !expected.has(ordinal)) ||
    sections.some((s) => !measured.has(s.ordinal) && !hidden.has(s.ordinal))
  )
    throw new ReplicaSourceError(
      'Some reference sections could not be measured completely. Retry its capture before building this design.'
    )
  const top = new Map(shot.sections.map((s) => [s.ordinal, s.y]))
  // Drop only CSS-hidden alternates proven by the browser; retain ordinals.
  sections = sections
    .filter((s) => !hidden.has(s.ordinal))
    .sort((a, b) => top.get(a.ordinal)! - top.get(b.ordinal)!)
  const images: AiImage[] = [
    {
      mediaType: 'image/jpeg',
      base64: Buffer.from(shot.bytes).toString('base64')
    }
  ]
  const visualMap = [
    `Visual 1: complete reference at ${shot.width}px × ${shot.height}px. Read the entire design from top to bottom.`
  ]
  const digest = createHash('sha256').update(safe)
  for (const image of images) digest.update(image.base64)
  return {
    html: safe,
    sections,
    layout: {
      width: shot.width,
      height: shot.height,
      sections: shot.sections,
      overflow: shot.overflow,
      ...(shot.hiddenSections ? { hiddenSections: shot.hiddenSections } : {})
    },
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
        'This reference is hidden, removed or unavailable to this workspace. Choose another email from Competitors.'
      )
    if (!original.captureId)
      return sourceFromHtml(original.html, {
        subject: original.subject,
        names: original.brand ? [original.brand] : []
      })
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
