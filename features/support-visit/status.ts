import 'server-only'
import { z } from 'zod'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'

export const supportStatusSchema = z.object({
  mine: z.object({ endsAt: z.string(), reason: z.string() }).nullable(),
  open: z.array(
    z.object({
      name: z.string().nullable(),
      reason: z.string(),
      endsAt: z.string()
    })
  )
})
export type SupportStatus = z.infer<typeof supportStatusSchema>

/**
 * ADM-SUPPORT: the visit state for this store's bar. It never throws: any
 * failure (no database, demo mode, a refused or odd answer) is null, and
 * the bar then shows nothing, so the app always opens.
 */
export async function readSupportStatus(
  store: string
): Promise<SupportStatus | null> {
  try {
    if (getServerEnvironment().AUTH_MODE === 'demo') return null
    const db = await createClient()
    if (!db) return null
    const { data, error } = await db.rpc('support_status', { store })
    if (error) return null
    const parsed = supportStatusSchema.safeParse(data)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
