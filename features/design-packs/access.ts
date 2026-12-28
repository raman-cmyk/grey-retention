import 'server-only'
import { untyped } from '@/features/popups/data'

/**
 * PACK-001: whether owners were ever shown this email in a design pack.
 * Still yes after it is taken out or the pack is hidden, because flows
 * already built from it keep reading it. A failed read is a no.
 */
export async function emailInShownPack(service: unknown, email: string) {
  const found = await untyped(service)
    .from('design_pack_emails')
    .select('design_packs!inner(published_at)')
    .eq('email_id', email)
  if (found.error) return false
  return (found.data ?? []).some(
    (row) =>
      !!(row.design_packs as { published_at?: string | null } | null)
        ?.published_at
  )
}
