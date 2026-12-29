'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { hiddenKey } from '@/features/onboarding/site/hidden-photos'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'

const input = z.object({
  url: z.string().url().startsWith('https://').max(2000),
  hide: z.enum(['yes', 'no'])
})

/**
 * The owner hides one photo GROS found from every email and popup, or
 * shows it again (UI-BRAND-11). The database checks the owner again and
 * keeps the choice through every later read of the website.
 */
export async function setPhotoHidden(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can change this.' }
  const parsed = input.safeParse({
    url: form.get('url'),
    hide: form.get('hide')
  })
  const key = parsed.success ? hiddenKey(parsed.data.url) : null
  if (!parsed.success || !key)
    return { error: 'Reload the page and try again.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' }
  const hide = parsed.data.hide === 'yes'
  const { error } = await untyped(db).rpc('set_photo_hidden', {
    t: context.tenantId,
    key,
    photo_url: parsed.data.url,
    hide
  })
  if (error) {
    if (error.code === '42501')
      return { error: 'Only the workspace owner can change this.' }
    if (error.message?.startsWith('Too many hidden photos'))
      return {
        error: 'You have hidden 500 photos. Show one again, then try again.'
      }
    return { error: 'That could not be saved. Try again.' }
  }
  for (const path of ['/brand', '/brand/photos', '/popups'])
    revalidatePath(path)
  return {
    message: hide
      ? 'Hidden. No new email or popup uses it.'
      : 'Shown again. GROS can use it.'
  }
}
