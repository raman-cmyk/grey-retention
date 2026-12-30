'use server'

import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  checkCard,
  industriesOf,
  isOwnKey,
  promptKeySchema
} from '@/features/autopilot-prompts/library'
import { readPromptLibrary } from '@/features/autopilot-prompts/read'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { refusal } from './words'

/**
 * AUTO-PROMPT-001: super admins write what Autopilot is told. The database
 * checks the super admin again and logs each change.
 */
const adminHref = '/admin/autopilot'
const reload = { error: 'Reload the page and try again.' }
const notSuper = {
  error: 'Only a signed-in super admin can change the Autopilot prompts.'
}

async function superDb() {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin' || process.env.AUTH_MODE === 'demo')
    return null
  return createClient()
}

const opened = (form: FormData) =>
  z
    .object({
      key: promptKeySchema,
      expected: z.coerce.number().int().min(0)
    })
    .safeParse({
      key: form.get('key'),
      expected: form.get('expected') ?? undefined
    })

function readCard(form: FormData): unknown {
  try {
    return JSON.parse(String(form.get('card')))
  } catch {
    return null
  }
}

function done() {
  revalidatePath(adminHref, 'layout')
  revalidatePath('/admin/log')
}

/** Saves one prompt: GROS's own, one of the admin's, or a new one. */
export async function saveAutopilotPrompt(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  const raw = readCard(form)
  if (!target.success || !raw) return reload
  const { key, expected } = target.data
  const checked = checkCard(key, raw)
  if ('error' in checked) return checked
  const { card } = checked
  const db = await superDb()
  if (!db) return notSuper
  if (card.kind === 'strategy' && card.industries) {
    // Written for an industry that is gone, it would reach no store.
    const library = await readPromptLibrary(db).catch(() => null)
    if (!library) return { error: 'The prompts could not be read. Try again.' }
    const known = new Set(industriesOf(library).map((p) => p.key))
    if (!card.industries.every((k) => known.has(k)))
      return {
        error:
          'One of the industries was deleted. Reload the page and choose again.'
      }
  }
  const { error } = await untyped(db).rpc('admin_save_autopilot_prompt', {
    prompt: key,
    card,
    expected
  })
  if (error) return { error: refusal(error) }
  done()
  if (expected === 0 && isOwnKey(key)) redirect(`${adminHref}/${key}` as Route)
  return {
    message: card.off
      ? `Saved. Autopilot does not use ${card.name}.`
      : 'Saved. Autopilot follows it from its next plan.'
  }
}

/** Puts one of GROS's own back to its original, or deletes an admin's own. */
export async function resetAutopilotPrompt(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const target = opened(form)
  if (!target.success) return reload
  const db = await superDb()
  if (!db) return notSuper
  const { key, expected } = target.data
  const { error } = await untyped(db).rpc('admin_reset_autopilot_prompt', {
    prompt: key,
    expected
  })
  if (error) return { error: refusal(error) }
  done()
  if (isOwnKey(key)) redirect(adminHref as Route)
  return { message: 'The prompt is back to its original.' }
}
