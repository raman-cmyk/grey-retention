import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { readPages } from '@/lib/db/read-pages'
import { storedBreakdown } from '@/features/competitors/inspiration/breakdown'
import type { BrandBreakdownRow } from './inspiration-result'

export async function conversationReferenceChoices(
  db: SupabaseClient<Database>,
  tenantId: string
) {
  const subscriptions = await readPages((from, to) =>
    db
      .from('competitor_subscriptions')
      .select('capture_id')
      .eq('tenant_id', tenantId)
      .eq('active', true)
      .order('id')
      .range(from, to)
  )
  if (subscriptions.error) return { data: null, error: subscriptions.error }
  const captureIds = (subscriptions.data ?? []).map((s) => s.capture_id)
  if (!captureIds.length) return { data: [], error: null }
  return db
    .from('competitor_emails')
    .select('id,subject')
    .in('capture_id', captureIds)
    .is('removed_at', null)
    .order('received_at', { ascending: false })
    .order('id')
    .limit(20)
}

/**
 * Each followed brand's stored breakdown (INS-BRK-001), for the Ask GROS
 * button on Inspiration: the brand's name and website, how many emails it
 * was read from, and its headline and six points. A brand without a
 * breakdown yet is listed with `breakdown: null`.
 */
export async function followedBrandBreakdowns(
  db: SupabaseClient<Database>,
  tenantId: string
): Promise<
  { data: BrandBreakdownRow[]; error: null } | { data: null; error: unknown }
> {
  const followed = await db
    .from('competitor_subscriptions')
    .select('capture_id,label,competitor_captures!inner(domain)')
    .eq('tenant_id', tenantId)
    .eq('active', true)
    .order('id')
    .limit(20)
  if (followed.error) return { data: null, error: followed.error }
  const ids = (followed.data ?? []).map((f) => f.capture_id)
  if (!ids.length) return { data: [], error: null }
  const stored = await db
    .from('competitor_breakdowns')
    .select('capture_id,breakdown,source,emails_read,window_days,written_at')
    .in('capture_id', ids)
  if (stored.error) return { data: null, error: stored.error }
  const byCapture = new Map((stored.data ?? []).map((b) => [b.capture_id, b]))
  return {
    data: (followed.data ?? []).map((f) => {
      const row = byCapture.get(f.capture_id)
      const breakdown = row ? storedBreakdown(row.breakdown) : null
      return {
        brand: f.label || f.competitor_captures.domain,
        website: f.competitor_captures.domain,
        breakdown:
          row && breakdown
            ? {
                writtenBy:
                  row.source === 'ai' ? ('ai' as const) : ('facts' as const),
                emailsRead: row.emails_read,
                lastDays: row.window_days,
                writtenAt: row.written_at,
                headline: breakdown.headline,
                points: breakdown.points
              }
            : null
      }
    }),
    error: null
  }
}
