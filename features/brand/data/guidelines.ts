/**
 * BDI-004 (brand data intake, part 4a): the brand guidelines file. The
 * owner uploads the PDF his designer made (logo rules, colors, fonts,
 * voice) on the Brand page; it is kept private (`brand-guidelines` bucket)
 * and listed (`brand_guideline_files`, written only through
 * `add_guideline_file` and `remove_guideline_file`). Reading it into the
 * Brand book is the next part (BDI-004b), so the checklist says "not read
 * yet" until then.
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

/** The Brand guidelines card's data, newest first. */
export type GuidelinesView = { files: GuidelineFile[] }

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
