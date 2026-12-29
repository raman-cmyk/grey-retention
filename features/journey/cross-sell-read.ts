import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AudiencesView } from '@/features/audiences/read-model'
import {
  crossSellMade,
  crossSellPair
} from '@/features/campaign-workspace/next-ideas'
import { setupTable } from '@/features/campaign-workspace/setup-store'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import type { Database } from '@/lib/supabase/database.types'
import type { CrossSell } from './missing'

/** The best pair, once its one campaign was made or sent; else null. */
export async function madeCrossSell(
  db: SupabaseClient<Database>,
  tenantId: string,
  audiences: AudiencesView
): Promise<CrossSell | null> {
  if (
    audiences.state !== 'ready' ||
    audiences.sample ||
    'empty' in audiences.insights
  )
    return null
  const pair = crossSellPair(audiences.insights)
  if (!pair) return null
  const [saved, setups] = await Promise.all([
    readKlaviyoHistory(db, tenantId),
    setupTable(db)
      .select('input')
      .eq('tenant_id', tenantId)
      .eq('state', 'submitted')
      .order('updated_at', { ascending: false })
      .limit(100)
  ])
  if (setups.error) throw setups.error
  const { sent = [], scheduled = [] } = saved?.live ? saved.history : {}
  const texts = [
    ...setups.data.map((s) => (s.input as { title?: string }).title ?? ''),
    ...sent.map(
      (e) => `${e.name ?? ''} . ${e.subject ?? ''} . ${e.preview ?? ''}`
    ),
    ...scheduled.map((e) => `${e.name ?? ''} . ${e.subject ?? ''}`)
  ]
  return crossSellMade(texts, pair)
    ? { bought: pair.bought, show: pair.show }
    : null
}
