'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { refusal } from '@/features/admin-console/words'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { maxSkillZip, skillZipProblem } from './skill-zip'
import { storeSkill } from './store'

const page = '/admin/new-clients'

async function adminDb() {
  await requireRequestContext('admin')
  return process.env.AUTH_MODE === 'demo' ? null : createClient()
}

/** Marks a website message answered, or opens it again. */
export async function answerWebsiteMessage(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const message = z.uuid().safeParse(form.get('message'))
  const db = await adminDb()
  if (!message.success || !db)
    return { error: 'Reload the page and try again.' }
  const { error } = await untyped(db).rpc('admin_answer_website_message', {
    message: message.data,
    answered: form.get('answered') === '1'
  })
  if (error) return { error: refusal(error) }
  revalidatePath(page)
  revalidatePath('/admin/dashboard')
  return {}
}

/**
 * A super admin uploads the design skill every new client downloads. The
 * database checks the super admin and logs it before the file is stored.
 */
export async function uploadSkill(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const file = form.get('skill')
  if (!(file instanceof File) || !file.size)
    return { error: 'Choose the zip of the skill first.' }
  if (file.size > maxSkillZip) return { error: 'This file is over 4 MB.' }
  const zip = Buffer.from(await file.arrayBuffer())
  const problem = skillZipProblem(zip)
  if (problem) return { error: problem }
  const { error } = await untyped(db).rpc('admin_note_claude_skill', {
    file_bytes: zip.length
  })
  if (error) return { error: refusal(error) }
  if (!(await storeSkill(zip)))
    return { error: 'The skill could not be saved. Try again.' }
  revalidatePath(page)
  return { message: 'Saved. New clients can download it now.' }
}
