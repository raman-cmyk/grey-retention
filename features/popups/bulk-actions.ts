'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import type { ActionAnswer } from './actions'
import {
  bulkLimits,
  compilePopupEntries,
  unpackPopupZip,
  type BulkFailure,
  type RefusedPopup
} from './bulk'
import { COMPILER_VERSION } from './compile'
import { untyped } from './data'

/**
 * POP-001 "Add many at once": one zip, many draft templates. Requires a
 * platform admin (the database checks again inside `save_popup_template`).
 * Every popup that compiles without errors becomes its own template with
 * one draft version; nothing is published here. The report names what was
 * saved, what was refused and why, and which files could not be read.
 */

export type ImportReport = {
  saved: { title: string; id: string; version: number; warnings: string[] }[]
  refused: RefusedPopup[]
  failures: BulkFailure[]
}

const zipFile = z
  .custom<Blob>((v) => v instanceof Blob, 'Choose a .zip file first.')
  .refine((f) => f.size > 0, 'The chosen file is empty.')
  .refine(
    (f) => f.size <= bulkLimits.compressed,
    'The zip is larger than 10 MB.'
  )

const isReport = (a: ImportReport | ActionAnswer): a is ImportReport =>
  'saved' in a

/** Reads the `zip` field, compiles every popup and saves the good ones as drafts. */
export async function importPopupZip(
  formData: FormData
): Promise<ImportReport | ActionAnswer> {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const file = zipFile.safeParse(formData.get('zip'))
  if (!file.success)
    return { error: file.error.issues[0]?.message ?? 'Choose a .zip file.' }

  let unpacked: ReturnType<typeof unpackPopupZip>
  try {
    unpacked = unpackPopupZip(new Uint8Array(await file.data.arrayBuffer()))
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'The zip cannot be read.'
    }
  }
  const { ready, refused } = compilePopupEntries(unpacked.popups)
  const report: ImportReport = {
    saved: [],
    refused,
    failures: unpacked.failures
  }
  for (const popup of ready) {
    const { data, error } = await untyped(db).rpc('save_popup_template', {
      template: null,
      meta: popup.meta,
      source_html: popup.html,
      source_css: popup.css,
      schema: popup.schema,
      compiled: popup.compiled,
      compiler_version: COMPILER_VERSION,
      issues: popup.issues,
      note: 'Imported from zip'
    })
    if (error) {
      logger.warn('popups.import_refused', { code: error.code })
      report.refused.push({
        name: popup.name,
        errors: [
          error.code === 'PT409' || error.code === '23514'
            ? (error.message ?? 'It could not be saved.')
            : 'It could not be saved. Nothing was changed for this popup.'
        ]
      })
      continue
    }
    const saved = data as { id: string; version: number }
    report.saved.push({
      title: popup.meta.title,
      id: saved.id,
      version: saved.version,
      warnings: popup.issues
        .filter((i) => i.severity !== 'error')
        .map((i) => i.message)
    })
  }
  if (report.saved.length) revalidatePath('/admin/popups')
  if (!isReport(report)) return { error: 'Nothing was imported.' }
  return report
}
