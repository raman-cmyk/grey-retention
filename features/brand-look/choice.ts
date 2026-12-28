import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'

/** What the owner picked himself; null where he left it to his website. */
export type OwnerLook = { mainColor: string | null; font: string | null }

/**
 * His main color and his font for text (UI-BRAND-6). They come before the
 * roles GROS works out from an unordered list. Throws when unreadable.
 */
export async function readOwnerLook(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<OwnerLook> {
  const one = async (table: string, column: string) => {
    const { data, error } = await untyped(db)
      .from(table)
      .select(column)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) throw error
    const value = (data as Record<string, unknown> | null)?.[column]
    return typeof value === 'string' ? value : null
  }
  const [mainColor, font] = await Promise.all([
    one('brand_kits', 'main_color'),
    one('brand_fonts', 'own_body')
  ])
  return { mainColor, font }
}
