import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import { packOf, type Pack } from './packs'

/** FLOW-105: the store's design pack; `failed`: it could not be read. */
export async function chosenPack(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<{ pack: Pack | null; failed: boolean }> {
  const read = await untyped(db)
    .from('journey_settings')
    .select('design_pack')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return read.error
    ? { pack: null, failed: true }
    : { pack: packOf(read.data?.design_pack), failed: false }
}
