import 'server-only'
import { createHash } from 'node:crypto'
import { readPdf } from '@/lib/pdf'
import { guidelineLimits, pdfRefusal } from './guidelines'

/**
 * BDI-004: an uploaded guidelines file's bytes, checked before they are
 * stored: a PDF, without a password, of at most 4 MB and 20 pages. Returns
 * its pages and SHA-256 (the same file twice is refused by the database).
 */
export function checkGuidelinePdf(
  bytes: Uint8Array
): { pages: number; sha256: string } | { error: string } {
  if (!bytes.length) return { error: pdfRefusal('empty') }
  if (bytes.length > guidelineLimits.bytes)
    return { error: pdfRefusal('too_big') }
  const pdf = readPdf(bytes)
  if (!pdf.ok) return { error: pdfRefusal(pdf.reason) }
  if (pdf.pages > guidelineLimits.pages)
    return { error: pdfRefusal('too_many_pages', pdf.pages) }
  return {
    pages: pdf.pages,
    sha256: createHash('sha256').update(bytes).digest('hex')
  }
}
