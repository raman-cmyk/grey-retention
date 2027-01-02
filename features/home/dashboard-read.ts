import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { campaignCalendar } from '@/features/campaign-workspace/data'
import { storeToday } from '@/features/strategy/load'
import { addDays } from '@/features/strategy/pulse'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { campaignPerformance, type HomeDashboardView } from './dashboard-model'

/** Saved reads only: nothing is asked from Klaviyo while Home opens. */
export async function homeDashboardRead(
  context: ClientRequestContext,
  today = storeToday(context.timezone)
): Promise<HomeDashboardView> {
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { performance: null }
  const from = addDays(today, -30)
  try {
    const { view } = await campaignCalendar(db, context, [
      // Every month in between: 30 days back from March 1 can skip February.
      ...new Set([0, 10, 20, 30].map((n) => addDays(from, n).slice(0, 7)))
    ])
    return {
      performance: view.error
        ? null
        : campaignPerformance(view.cards, from, today)
    }
  } catch {
    return { performance: null }
  }
}
