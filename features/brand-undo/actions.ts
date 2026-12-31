'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { rewriteBrandBookSoon } from '@/features/onboarding/brand-book-writes'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'

function refused(error: {
  code?: string
  details?: string
  message?: string
}): string {
  const words = error.message ?? ''
  if (error.code === '42501') return 'Only the workspace owner can undo this.'
  if (error.details === 'angle_limit')
    return 'You already approved 6 angles. Press Not us on one first.'
  if (error.code === 'PT409')
    return 'This was changed again. Reload the page to see it.'
  if (/^Cancel or reconcile/.test(words))
    return 'An email is on its way to Klaviyo right now. Try again once it is there.'
  if (words.startsWith('Choose a font'))
    return 'The fonts from before are not on your website any more.'
  return 'This was not undone. Try again.'
}

/** Puts one part of Brand back to what it said before his latest change. */
export async function undoBrandChange(
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const change = z
    .string()
    .regex(/^\d{1,18}$/)
    .safeParse(form.get('change'))
  if (!change.success) return { error: 'Reload the page and try again.' }
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can undo this.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' }
  const { data, error } = await untyped(db).rpc('undo_brand_change', {
    t: context.tenantId,
    change: change.data
  })
  if (error) {
    logger.warn('Brand change not undone', { code: error.code })
    if (error.code === 'PT409') revalidatePath('/brand', 'layout')
    return { error: refused(error) }
  }
  // The brand's own facts changed: the Brand book is written again.
  if (data === true) rewriteBrandBookSoon(context.tenantId)
  revalidatePath('/brand', 'layout')
  for (const path of ['/home', '/settings', '/setup', '/plan', '/popups'])
    revalidatePath(path)
  return { message: 'Undone.' }
}
