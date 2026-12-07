/**
 * BDI-004 (brand data intake, part 4a): the brand guidelines file. The
 * owner uploads the PDF his designer made (logo rules, colors, fonts,
 * voice) on the Brand page; it is kept private (`brand-guidelines` bucket)
 * and listed (`brand_guideline_files`, written only through
 * `add_guideline_file` and `remove_guideline_file`). BDI-004b: the AI
 * reads the files after each upload or removal (`brand.read_guidelines`),
 * and the card and the checklist say where that read stands.
 *
 * Pure: the read is in `./guidelines-store`, the PDF check in `@/lib/pdf`.
 */

/** Kept in step with the bucket and the table's checks. */
export const guidelineLimits = {
  /** 4 MiB keeps the upload under the hosting platform's 4.5 MB request cap. */
  bytes: 4 * 1024 * 1024,
  /** What the AI reads of one PDF in one go. */
  pages: 20,
  /** Files kept per workspace. */
  files: 3
} as const

export const guidelinesBucket = 'brand-guidelines'

export type GuidelineFile = {
  id: string
  name: string
  pages: number
  bytes: number
  addedAt: string
}

/**
 * BDI-004b: where the newest read of the files stands. `waiting`: queued
 * or running; `read`: done, with how many things were learned; `not_read`:
 * it ended without reading (why, as the worker's reason code).
 */
export type GuidelinesReading =
  | { state: 'waiting' }
  | { state: 'read'; at: string; findings: number; files: number }
  | { state: 'not_read'; reason: string }

/** The newest read's job row, as much as the card needs. */
export type GuidelinesReadRow = {
  status: string
  updated_at: string
  checkpoint: unknown
}

export function guidelinesReading(
  row: GuidelinesReadRow | null
): GuidelinesReading | null {
  if (!row) return null
  if (['queued', 'retry_wait', 'leased', 'running'].includes(row.status))
    return { state: 'waiting' }
  if (row.status !== 'succeeded') return { state: 'not_read', reason: 'failed' }
  const c = (row.checkpoint ?? {}) as {
    state?: unknown
    reason?: unknown
    findings?: unknown
    files?: unknown
  }
  if (c.state === 'ready')
    return {
      state: 'read',
      at: row.updated_at,
      findings: typeof c.findings === 'number' ? c.findings : 0,
      files: typeof c.files === 'number' ? c.files : 0
    }
  if (c.state === 'skipped')
    return {
      state: 'not_read',
      reason: typeof c.reason === 'string' ? c.reason : 'unknown'
    }
  return null
}

/** Where the read stands, in the owner's words. */
export function readingWords(
  reading: GuidelinesReading,
  assistant: string,
  when: string | null,
  /** Files uploaded now: fewer read than this is said. */
  uploaded = 0
) {
  if (reading.state === 'waiting')
    return `${assistant} is reading your guidelines. This takes up to 15 minutes.`
  if (reading.state === 'read' && reading.files < uploaded)
    return `${assistant} read ${reading.files} of your ${uploaded} files${when ? ` on ${when}` : ''} and learned ${reading.findings} ${reading.findings === 1 ? 'thing' : 'things'}. It could not read the rest: remove ${uploaded - reading.files === 1 ? 'that file' : 'those files'} and upload ${uploaded - reading.files === 1 ? 'it' : 'them'} again to try once more.`
  if (reading.state === 'read')
    return reading.findings
      ? `${assistant} read your guidelines${when ? ` on ${when}` : ''} and learned ${reading.findings} ${reading.findings === 1 ? 'thing' : 'things'} about your voice, customers and products. They go into your Brand book.`
      : `${assistant} read your guidelines${when ? ` on ${when}` : ''} but found nothing about your voice, customers or products in them.`
  if (reading.reason === 'no_model')
    return `Not read yet: ${assistant}'s AI reader is not turned on for this workspace.`
  if (reading.reason === 'budget_spent')
    return `Not read yet: this month's AI budget is used up. Next month, remove the file and upload it again.`
  return `${assistant} could not read your guidelines. Remove the file and upload it again to try once more.`
}

/**
 * The Brand guidelines card's data, files newest first. `reading` is null
 * when there is nothing to say (no read yet, or no files).
 */
export type GuidelinesView = {
  files: GuidelineFile[]
  reading?: GuidelinesReading | null
}

/** Where a file's bytes are kept; the add command decides the same path. */
export const guidelinePath = (tenantId: string, fileId: string) =>
  `${tenantId}/${fileId}.pdf`

/**
 * The file's name as the list shows it: no control characters or slashes,
 * at most 200 characters, keeping its `.pdf`.
 */
export function guidelineName(raw: string) {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const name = cleaned || 'Brand guidelines.pdf'
  if (name.length <= 200) return name
  const pdf = /\.pdf$/i.test(name) ? name.slice(-4) : ''
  return `${name.slice(0, 200 - pdf.length).trimEnd()}${pdf}`
}

export type PdfRefusal =
  | 'empty'
  | 'too_big'
  | 'not_pdf'
  | 'encrypted'
  | 'no_page_count'
  | 'too_many_pages'

/** Why a file was refused, in the owner's words. */
export function pdfRefusal(reason: PdfRefusal, pages = 0) {
  switch (reason) {
    case 'empty':
      return 'Choose your brand guidelines PDF first.'
    case 'too_big':
      return 'Use a PDF up to 4 MB. Export it again with smaller images.'
    case 'not_pdf':
      return 'This is not a PDF. Save your guidelines as a PDF and try again.'
    case 'encrypted':
      return 'This PDF has a password. Save a copy without a password and try again.'
    case 'no_page_count':
      return 'We could not count the pages of this PDF. Export it again as a PDF and try again.'
    case 'too_many_pages':
      return `This PDF has ${pages} pages. Use up to ${guidelineLimits.pages}: save the pages about your logo, colors, fonts and voice as a new PDF.`
  }
}
