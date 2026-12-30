import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import type { Database } from '@/lib/supabase/database.types'
import { noTone, toneScales, type Tone } from './tone'

/** The brand's sliders; none set before he touched one. Throws when unreadable. */
export async function readBrandTone(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<Tone> {
  const { data, error } = await untyped(db)
    .from('brand_tone')
    .select('formality,energy,warmth')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  // The app can be live a moment before its migration: nothing set yet.
  if (error?.code === '42P01' || error?.code === 'PGRST205') return noTone
  if (error) throw error
  const row = data as Record<string, unknown> | null
  return Object.fromEntries(
    toneScales.map(({ key }) => {
      const n = Number(row?.[key])
      return [key, Number.isInteger(n) && n >= 1 && n <= 5 ? n : null]
    })
  ) as Tone
}
