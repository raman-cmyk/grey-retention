import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { KnownImage } from '@/features/brand/profile/known'

/** The member's RLS client signs only this workspace's real uploads. */
export async function readOwnImages(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<KnownImage[]> {
  const result = await db
    .from('assets')
    .select('storage_path,filename')
    .eq('tenant_id', tenantId)
    .eq('synthetic', false)
    .order('created_at', { ascending: false })
    .limit(100)
  if (result.error) throw new Error('Images unavailable')
  const rows = result.data ?? []
  if (!rows.length) return []
  const signed = await db.storage.from('brand-assets').createSignedUrls(
    rows.map((row) => row.storage_path),
    3600
  )
  if (
    signed.error ||
    !signed.data ||
    signed.data.length !== rows.length ||
    signed.data.some((row) => row.error || !row.signedUrl)
  )
    throw new Error('Image previews unavailable')
  return signed.data.map((row, index) => ({
    url: row.signedUrl!,
    alt: rows[index]!.filename
  }))
}
