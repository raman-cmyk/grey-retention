import 'server-only'
import { escapeHtml } from '@/features/blocks/render'
import { parseEmailFile, readDesignFile } from '@/features/email-import/parse'
import { imageRefs, sniffImage } from '@/features/inbox/images'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import type { Industry } from '@/features/intelligence/taxonomy'
import type { LibraryItem } from '@/features/library/reference-library/model'
import { emailInShownPack } from '@/features/design-packs/access'
import { readWorkspaceNiche } from '@/features/onboarding/suggested-competitors'
import { catalogBucket, catalogFileKind } from './contracts'
import {
  readCatalogIndustry,
  readCatalogItem,
  type CatalogDb,
  type CatalogRow
} from './data'
import { catalogTitle } from './title'

const previewLifetime = 3600
const htmlLimit = 1_500_000

function uploadKind(row: CatalogRow) {
  return row.kind === 'upload' && typeof row.source_data.name === 'string'
    ? catalogFileKind(row.source_data.name)
    : null
}

function wholeImage(row: CatalogRow) {
  // An HTML/EML classifier preview can be a single attachment.
  return (row.kind === 'figma_frame' || uploadKind(row) === 'image') &&
    row.preview_path === `previews/${row.id}.jpg`
    ? row.preview_path
    : null
}

function htmlUpload(row: CatalogRow) {
  const kind = uploadKind(row)
  return kind === 'html' || kind === 'eml' ? kind : null
}

/**
 * Whether a design can be laid out from this email, and how it is shown:
 * its whole picture (a path in the private bucket) or its own HTML.
 */
export function catalogPicture(
  row: CatalogRow
): { path: string } | 'html' | null {
  const path = wholeImage(row)
  if (path) return { path }
  return htmlUpload(row) && row.labels?.format !== 'plain_text' ? 'html' : null
}

function libraryItem(row: CatalogRow): LibraryItem | null {
  const labels = row.labels
  if (!labels || labels.isCopyBrief) return null
  const design = labels.format !== 'plain_text' || !!wholeImage(row)
  return {
    id: row.id,
    tab: 'competitors',
    source: 'catalog',
    format: design ? 'design' : 'text',
    title: catalogTitle(row),
    domain: null,
    from: labels.brand || 'Email library',
    at: row.created_at,
    preview: null,
    text: labels.summary,
    sample: false,
    emailType: labels.emailType || null,
    catalog: {
      brandKey: labels.brand ? `library:${labels.brand.toLowerCase()}` : null,
      search: [
        labels.industry,
        labels.niche,
        labels.headline,
        ...labels.nicheTags,
        ...labels.keywords
      ].join(' '),
      moment: [labels.season === 'none' ? '' : labels.season, labels.occasion]
        .join(' ')
        .replaceAll('_', ' ')
        .trim(),
      canUseDesign: !!wholeImage(row) || (design && !!htmlUpload(row))
    }
  }
}

export async function readCatalogNiche(db: CatalogDb, industry: Industry) {
  const rows = await readCatalogIndustry(db, industry)
  const byId = new Map(rows.map((row) => [row.id, row]))
  return {
    items: rows.flatMap((row) => libraryItem(row) ?? []),
    async hydrate(items: LibraryItem[]) {
      const paths = items.flatMap((item) => {
        const row = item.source === 'catalog' ? byId.get(item.id) : null
        return (row && wholeImage(row)) || []
      })
      const signed = paths.length
        ? (
            await db.storage
              .from(catalogBucket)
              .createSignedUrls(paths, previewLifetime)
          ).data
        : []
      const urls = new Map(signed?.map((item) => [item.path, item.signedUrl]))
      return Promise.all(
        items.map(async (item) => {
          const row = item.source === 'catalog' ? byId.get(item.id) : null
          if (!row) return item
          const path = wholeImage(row)
          if (path) {
            const url = urls.get(path)
            return url
              ? { ...item, screenshot: { url, width: 760, height: 900 } }
              : item
          }
          try {
            const upload = await parseCatalogUpload(db, row)
            if (upload?.html)
              return {
                ...item,
                original: { html: originalPreviewHtml(upload.html) }
              }
            if (upload?.text) return { ...item, text: upload.text }
          } catch {
            // An unreadable source can still be browsed by its saved profile.
          }
          return item
        })
      )
    }
  }
}

/**
 * FLOW-102: the library designs of these email types that this live
 * workspace may build from, in its own industry only (the same rule as
 * `readCatalogReferenceEntry`).
 */
export async function readCatalogLooks(
  db: CatalogDb,
  tenant: string,
  emailTypes: readonly string[]
) {
  const workspace = await readWorkspaceNiche(db, tenant)
  if (!workspace?.live || workspace.industry === 'other') return []
  const rows = await readCatalogIndustry(db, workspace.industry, emailTypes)
  return rows.flatMap((row) => {
    const labels = row.labels
    if (!labels || labels.isCopyBrief) return []
    return catalogPicture(row)
      ? [
          {
            id: row.id,
            emailType: labels.emailType as string,
            role: labels.sequenceRole as string,
            quality: labels.designQuality
          }
        ]
      : []
  })
}

export async function parseCatalogUpload(db: CatalogDb, row: CatalogRow) {
  const kind = uploadKind(row)
  if (!kind || kind === 'image' || kind === 'pdf' || !row.source_path)
    return null
  const { data, error } = await db.storage
    .from(catalogBucket)
    .download(row.source_path)
  if (error || !data) return null
  const bytes = new Uint8Array(await data.arrayBuffer())
  const design = kind === 'text' ? null : await readDesignFile(bytes, kind)
  if (design?.ok) {
    let html = design.html
    const parts = new Map(
      design.related.map((part) => [part.contentId, part.bytes])
    )
    for (const ref of imageRefs(html)) {
      if (ref.source !== 'cid') continue
      const part = parts.get(ref.target.toLowerCase())
      const type = part && sniffImage(part)
      if (!type || !part || part.length > htmlLimit / 2) continue
      const inline = `data:${type.contentType};base64,${Buffer.from(part).toString('base64')}`
      if (html.length + inline.length <= htmlLimit)
        html = html.replaceAll(ref.ref, inline)
    }
    if (Buffer.byteLength(html) <= htmlLimit)
      return { html, subject: design.title }
  }
  const email = await parseEmailFile(bytes, kind, {
    fileName: row.title,
    title: ''
  })
  return email.ok
    ? { text: email.value.readableText, subject: email.value.subject }
    : null
}

/** Whether a store may use library designs: its brand is set up and real. */
export async function catalogOpen(db: CatalogDb, tenant: string) {
  return !!(await readWorkspaceNiche(db, tenant))?.live
}

/**
 * An authorized live workspace may use an upload of its own current
 * industry, and every email GROS put in a design pack for all stores
 * (PACK-001).
 */
export async function readCatalogReferenceEntry(
  db: CatalogDb,
  tenant: string,
  id: string
) {
  const row = await readCatalogItem(db, id)
  if (
    !row ||
    row.deleted_at ||
    !row.labels ||
    row.labels.isCopyBrief ||
    (row.kind !== 'upload' && row.kind !== 'figma_frame')
  )
    return null
  const labels = row.labels
  const workspace = await readWorkspaceNiche(db, tenant)
  if (!workspace?.live) return null
  if (workspace.industry !== 'other' && labels.industry === workspace.industry)
    return row
  return (await emailInShownPack(db, row.id)) ? row : null
}

export async function readCatalogReference(
  db: CatalogDb,
  tenant: string,
  id: string
) {
  const row = await readCatalogReferenceEntry(db, tenant, id)
  if (!row?.labels) return null
  const labels = row.labels
  const path = wholeImage(row)
  let html: string
  let subject = catalogTitle(row)
  if (path) {
    const signed = await db.storage
      .from(catalogBucket)
      .createSignedUrl(path, previewLifetime)
    if (!signed.data?.signedUrl) return null
    html = `<main style="max-width:750px;margin:0 auto"><img alt="${escapeHtml(subject)}" src="${escapeHtml(signed.data.signedUrl)}" style="display:block;width:100%;height:auto"></main>`
  } else {
    if (!htmlUpload(row) || labels.format === 'plain_text') return null
    const upload = await parseCatalogUpload(db, row)
    if (!upload?.html) return null
    html = upload.html
    subject = upload.subject || subject
  }
  return {
    id,
    subject,
    preview: labels.offer || null,
    angle: labels.angle,
    emailType: labels.emailType,
    offerType: labels.offerType,
    html,
    hasOriginal: true,
    captureId: null,
    brand: labels.brand || null,
    receivedAt: row.created_at,
    catalogImagePath: path,
    catalogLeadArtwork:
      labels.heroType !== 'none' && labels.heroType !== 'text_only'
  }
}
