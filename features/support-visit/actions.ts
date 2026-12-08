'use server'

import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'

/**
 * ADM-SUPPORT: the store's owner or a manager ends every open GROS
 * support visit to their store (the one in the session, never one from
 * the form). The database checks the role again. The bar stays until
 * the next page, so the answer is read where the button was.
 */
export async function endStoreSupport(): Promise<ActionResult> {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole === 'staff')
    return { error: 'Only the owner or a manager can end this.' }
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  const { error } = await db.rpc('end_store_support', { store: ctx.tenantId })
  if (error) return { error: 'This could not be ended. Reload and try again.' }
  return {
    message: 'Support visit ended. GROS support can no longer open your store.'
  }
}
