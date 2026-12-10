import { z } from 'zod'
import {
  designStyles,
  photoStyles,
  textEmailChoices,
  type DesignPreferences
} from './design'

/**
 * BDI-003: the Design preferences form, checked the way the database
 * checks it (`set_design_preferences`), so a stale or altered form is
 * answered in words before any call.
 */

const designForm = z.object({
  style: z.enum(designStyles),
  photos: z.enum(photoStyles),
  textEmails: z.enum(textEmailChoices),
  // The revision the page showed (0 before the first save).
  revision: z.coerce.number().int().min(0).max(2_000_000_000)
})

export function parseDesignForm(
  form: FormData
): (DesignPreferences & { revision: number }) | { error: string } {
  const r = designForm.safeParse({
    style: form.get('style'),
    photos: form.get('photos'),
    textEmails: form.get('textEmails'),
    revision: form.get('revision')
  })
  return r.success
    ? r.data
    : { error: 'Pick one answer for each question, then save again.' }
}
