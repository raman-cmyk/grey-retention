import { z } from 'zod'
import { guidelineLimits, guidelineName, pdfRefusal } from './guidelines'

/**
 * BDI-004: the Brand guidelines form. The file is checked for size here,
 * before its bytes are read; its contents are checked on the server
 * (`./guideline-check`) and the database checks every value again.
 */

export function parseGuidelineUpload(
  form: FormData
): { file: File; name: string } | { error: string } {
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0)
    return { error: pdfRefusal('empty') }
  if (file.size > guidelineLimits.bytes) return { error: pdfRefusal('too_big') }
  return { file, name: guidelineName(file.name) }
}

const fileId = z.uuid()

/** The file a Remove names, or null. */
export function parseGuidelineId(form: FormData) {
  const r = fileId.safeParse(form.get('id'))
  return r.success ? r.data : null
}
