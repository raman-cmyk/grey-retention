'use server'

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { emailSender } from '@/lib/providers/email'
import { createClient } from '@/lib/supabase/server'
import { grosEmails, withSampleWords } from './samples'
import { emailOrigin } from './send'

/** Sends one email, with its made-up words, to the admin who asks. */
export async function sendTestEmail(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  await requireRequestContext('admin')
  const key = z.string().safeParse(form.get('email'))
  const email = grosEmails.find((e) => e.key === key.data)
  const db = process.env.AUTH_MODE === 'demo' ? null : await createClient()
  const to = db ? (await db.auth.getUser()).data.user?.email : null
  if (!email || !to) return { error: 'Reload the page and try again.' }
  const sender = emailSender()
  const app = emailOrigin()
  if (!sender || !app)
    return { error: 'Email sending is not set up yet. Nothing was sent.' }
  const sent = await sender.send({
    to,
    ...withSampleWords(email.build(app), app),
    idempotencyKey: `test-${randomUUID()}`
  })
  return sent
    ? { message: `Sent to ${to}.` }
    : { error: 'The email did not go out. Try again in a minute.' }
}
