import { z } from 'zod'
import type { ExampleVerdict } from './examples'

/**
 * BDI-002: the Example emails form, checked the way the database checks
 * it (`mark_email_example`), so a plain mistake is answered in words
 * before any call.
 */

export type ExampleForm = {
  messageId: string
  verdict: ExampleVerdict
  reason: string
}

const text = (value: FormDataEntryValue | null) =>
  typeof value === 'string' ? value : undefined

const exampleForm = z
  .object({
    messageId: z
      .string({ error: 'Pick an email your store sent.' })
      .regex(/^[A-Za-z0-9]{1,64}$/, 'Pick an email your store sent.'),
    verdict: z.enum(['like', 'never'], {
      error: 'Say whether you like it or never want it again.'
    }),
    reason: z
      .string()
      .default('')
      .transform((r) => r.replace(/\s+/g, ' ').trim())
      .pipe(z.string().max(500, 'Keep the reason under 500 characters.'))
  })
  .refine((f) => f.verdict === 'like' || f.reason.length >= 3, {
    message: 'Say in a few words why you never want an email like it.'
  })

export function parseExampleForm(
  form: FormData
): ExampleForm | { error: string } {
  const r = exampleForm.safeParse({
    messageId: text(form.get('message')),
    verdict: text(form.get('verdict')),
    reason: text(form.get('reason'))
  })
  return r.success ? r.data : { error: r.error.issues[0]!.message }
}

const exampleId = z.uuid()

export function parseExampleId(form: FormData): string | null {
  const r = exampleId.safeParse(form.get('id'))
  return r.success ? r.data : null
}
