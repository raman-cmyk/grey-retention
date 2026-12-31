import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import { hexColor } from './colors'

/**
 * UI-BRAND-12: the colors the Site reader found and the website they are
 * from; null before a read found any. Only shown to the owner, never used
 * by an email. Throws when unreadable.
 */
export async function readSiteColors(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<{ domain: string; colors: string[] } | null> {
  const { data, error } = await untyped(db)
    .from('brand_site_colors')
    .select('domain,colors')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  // The app can be live a moment before its migration: none found yet.
  if (error?.code === '42P01' || error?.code === 'PGRST205') return null
  if (error) throw error
  const row = data as { domain?: unknown; colors?: unknown } | null
  if (!row || typeof row.domain !== 'string' || !Array.isArray(row.colors))
    return null
  return {
    domain: row.domain,
    colors: row.colors.flatMap((c) => hexColor(String(c)) ?? [])
  }
}
