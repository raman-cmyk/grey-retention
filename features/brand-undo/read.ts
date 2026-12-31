import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import type { Undoable } from './undoable'

/**
 * What the owner can undo right now (his own changes of the last 30 days).
 * Empty when it cannot be read: the page never fails for an Undo button.
 */
export async function readUndoable(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Undoable[]> {
  const { data, error } = await untyped(db).rpc('undoable_brand_changes', {
    t: tenantId
  })
  if (error) {
    logger.warn('Brand changes unreadable', { code: error.code })
    return []
  }
  return ((data ?? []) as Undoable[]).map((c) => ({ ...c, id: String(c.id) }))
}
