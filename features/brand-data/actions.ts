'use server'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { FormResult } from '@/components/ui/action-form'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { parseExampleForm, parseExampleId } from './example-fields'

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

async function editorSession() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: editorsOnly } as const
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
