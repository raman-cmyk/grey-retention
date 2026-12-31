'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'

const choice = z.object({
  scale: z.enum(['formality', 'energy', 'warmth']),
  value: z.number().int().min(1).max(5).nullable()
})

/** One slider, or `null` to take it back. The database checks the owner again. */
export async function saveTone(
  scale: string,
  value: number | null
): Promise<ActionResult> {
  const picked = choice.safeParse({ scale, value })
  if (!picked.success) return { error: 'Reload the page and try again.' }
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can change the tone.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Please sign in again. Nothing was changed.' }
  const { error } = await untyped(db).rpc('set_brand_tone', {
    t: context.tenantId,
    ...picked.data
  })
  if (error) {
    logger.warn('Tone not saved', { code: error.code })
    return { error: 'The tone was not saved. Try again.' }
  }
  revalidatePath('/brand/voice')
  return {}
}
