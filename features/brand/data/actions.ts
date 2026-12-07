'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { FormResult } from '@/components/ui/action-form'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { parseDesignForm } from './design-fields'
import { parseExampleForm, parseExampleId } from './example-fields'
import { checkGuidelinePdf } from './guideline-check'
import { parseGuidelineId, parseGuidelineUpload } from './guideline-fields'
import {
  guidelineLimits,
  guidelinePath,
  guidelinesBucket,
  pdfRefusal
} from './guidelines'

/**
 * BDI-002: "Save example" and "Remove" on the Brand page's Example emails
 * card. The commands check the owner or admin again and lock the
 * workspace (`mark_email_example`, `remove_email_example`); the subject
 * comes from the stored history, never from this form.
 */

const editorsOnly = 'Only the owner or an admin can change example emails.'

type Rpc = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): PromiseLike<{
    data: unknown
    error: { code?: string; message?: string; hint?: string } | null
  }>
}

async function editorSession(denied = editorsOnly) {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: denied } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db: db as unknown as Rpc } as const
}

const refusals: Record<string, string> = {
  reason_needed: 'Say in a few words why you never want an email like it.',
  reason_too_long: 'Keep the reason under 500 characters.',
  unknown_email:
    'That email is no longer in your Klaviyo history. Reload the page and pick another.',
  too_many_examples: 'You have 60 examples, the most we keep. Remove one first.'
}

export async function markEmailExample(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const parsed = parseExampleForm(form)
  if ('error' in parsed) return { error: parsed.error }
  const { error } = await session.db.rpc('mark_email_example', {
    t: session.context.tenantId,
    message_id: parsed.messageId,
    verdict: parsed.verdict,
    reason: parsed.reason
  })
  if (error) {
    if (error.code === '42501') return { error: editorsOnly }
    const known = error.hint ? refusals[error.hint] : undefined
    return {
      error: known ?? 'We could not save the example. Nothing was changed.'
    }
  }
  revalidatePath('/brand')
  return {
    message:
      parsed.verdict === 'like'
        ? 'Saved. New emails will follow what you like about it.'
        : 'Saved. New emails will not do what you said no to.'
  }
}

export async function removeEmailExample(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const id = parseExampleId(form)
  if (!id) return { error: 'Reload the page and try again.' }
  const { error } = await session.db.rpc('remove_email_example', {
    example_id: id
  })
  if (error)
    return {
      error:
        error.code === '42501'
          ? 'That example is already gone, or only the owner or an admin can remove it. Reload the page.'
          : 'We could not remove the example. Nothing was changed.'
    }
  revalidatePath('/brand')
  return { message: 'Removed. New emails will no longer use it.' }
}

const designEditorsOnly =
  'Only the owner or an admin can change design preferences.'

/**
 * BDI-003: "Save" on the Brand page's Design preferences card. The command
 * checks the owner or admin again, locks the workspace and refuses a save
 * from an older page (`set_design_preferences`, PT409); new plans and
 * emails follow the choices. Text emails already planned keep their format.
 */
export async function saveDesignPreferences(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession(designEditorsOnly)
  if ('error' in session) return { error: session.error }
  const parsed = parseDesignForm(form)
  if ('error' in parsed) return { error: parsed.error }
  const { error } = await session.db.rpc('set_design_preferences', {
    t: session.context.tenantId,
    expected_revision: parsed.revision,
    style: parsed.style,
    photos: parsed.photos,
    text_emails: parsed.textEmails
  })
  if (error)
    return {
      error:
        error.code === '42501'
          ? designEditorsOnly
          : error.code === 'PT409'
            ? 'Someone changed these since you opened the page. Reload the page to see their choices, then save again.'
            : 'We could not save your design preferences. Nothing was changed.'
    }
  revalidatePath('/brand')
  return { message: 'Saved. New plans and emails will follow these choices.' }
}

const guidelineEditorsOnly =
  'Only the owner or an admin can change brand guidelines.'

const guidelineRefusals: Record<string, string> = {
  same_file: 'You already uploaded this file.',
  too_many_files: `You have ${guidelineLimits.files} files, the most we keep. Remove one first.`,
  invalid_file: pdfRefusal('no_page_count'),
  file_missing: 'We could not upload the file. Try again.'
}

/**
 * BDI-004: "Upload" on the Brand page's Brand guidelines card. The bytes
 * are checked (a PDF without a password, 4 MB and 20 pages at most), put
 * in the private bucket with the server's key, then registered by
 * `add_guideline_file`, which checks the owner or admin again, locks the
 * workspace and refuses the same file twice or a fourth file. When the
 * register fails the bytes are removed again.
 */
export async function uploadGuidelineFile(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession(guidelineEditorsOnly)
  if ('error' in session) return { error: session.error }
  const picked = parseGuidelineUpload(form)
  if ('error' in picked) return { error: picked.error }
  const bytes = new Uint8Array(await picked.file.arrayBuffer())
  const checked = checkGuidelinePdf(bytes)
  if ('error' in checked) return { error: checked.error }
  const storage = createServiceClient()?.storage.from(guidelinesBucket)
  if (!storage)
    return { error: 'Uploads are not available just now. Try again later.' }
  const id = randomUUID()
  const path = guidelinePath(session.context.tenantId, id)
  const uploaded = await storage.upload(path, bytes, {
    contentType: 'application/pdf',
    upsert: false
  })
  if (uploaded.error)
    return { error: 'We could not upload the file. Try again.' }
  const { error } = await session.db.rpc('add_guideline_file', {
    t: session.context.tenantId,
    file: id,
    name: picked.name,
    sha256: checked.sha256,
    bytes: bytes.length,
    pages: checked.pages
  })
  if (error) {
    const removed = await storage.remove([path]).catch((e: unknown) => ({
      error: e
    }))
    if (removed.error)
      logger.warn('Guidelines upload left a stored file', { file: id })
    if (error.code === '42501') return { error: guidelineEditorsOnly }
    const known = error.hint ? guidelineRefusals[error.hint] : undefined
    return {
      error: known ?? 'We could not save the file. Nothing was changed.'
    }
  }
  revalidatePath('/brand')
  return {
    message: 'Uploaded. It is kept private to your workspace.'
  }
}

/**
 * BDI-004: "Remove" on a guidelines file. `remove_guideline_file` checks
 * the owner or admin again and returns the path; the bytes go after.
 */
export async function removeGuidelineFile(
  _state: FormResult,
  form: FormData
): Promise<FormResult> {
  const session = await editorSession(guidelineEditorsOnly)
  if ('error' in session) return { error: session.error }
  const id = parseGuidelineId(form)
  if (!id) return { error: 'Reload the page and try again.' }
  const { data, error } = await session.db.rpc('remove_guideline_file', {
    file: id
  })
  if (error)
    return {
      error:
        error.code === '42501'
          ? 'That file is already gone, or only the owner or an admin can remove it. Reload the page.'
          : 'We could not remove the file. Nothing was changed.'
    }
  // Only ever a path under this workspace is removed with the server's key.
  const path =
    typeof data === 'string' && data.startsWith(`${session.context.tenantId}/`)
      ? data
      : null
  const storage = createServiceClient()?.storage.from(guidelinesBucket)
  const removed =
    path && storage
      ? await storage.remove([path]).catch((e: unknown) => ({ error: e }))
      : { error: 'unavailable' }
  if (removed.error)
    logger.warn('Removed guidelines file left its bytes', { file: id })
  revalidatePath('/brand')
  return { message: 'Removed.' }
}
