import 'server-only'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { anglesNext } from '@/features/angles/use'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import {
  readKlaviyoHistory,
  weeklySendLimit
} from '@/features/onboarding/history/read'
import { closedDates } from '@/features/holidays/closed-days'
import { klaviyoOnlyCards } from '@/features/klaviyo-mirror/cards'
import { readMirrorCampaigns } from '@/features/klaviyo-mirror/read'
import { addDays } from '@/features/strategy/pulse'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { campaignPageData } from './data'
import { horizon, nextIdeas, type NextIdea } from './next-ideas'
import { setupNeedOf } from './setup-contract'
import { defaultAudience } from './setup-defaults'
import { setupOptions } from './setup-prepare'

export type NextIdeas = {
  /** `connect`: no live store. `reading`: its past emails are not read yet. */
  state: 'ready' | 'reading' | 'connect' | 'unavailable'
  ideas: NextIdea[]
  problem: string | null
  /** The customer numbers are over a day old, or were never read. */
  stale: boolean
  /** A newer read of the customers is under way. */
  refreshing: boolean
  /** GROS-SMART-011: he is closed on some of the days ideas are for. */
  closed?: boolean
}
const none: NextIdeas = {
  state: 'unavailable',
  ideas: [],
  problem: null,
  stale: false,
  refreshing: false
}
const dayMs = 86_400_000

/** Everything the ideas need, read as the member looking. Writes nothing. */
export async function readNextIdeas(
  context: ClientRequestContext,
  now = Date.now()
): Promise<NextIdeas> {
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { ...none, state: 'connect' }
  const t = context.tenantId
  const since = new Date(now - 60 * dayMs).toISOString()
  try {
    const [page, options, saved, customers, angles, dated, empty, drafts] =
      await Promise.all([
        campaignPageData(context, undefined),
        // A store still being read has no products yet: that is not a failure.
        setupOptions(db, t).catch((error: unknown) => ({ error })),
        readKlaviyoHistory(db, t),
        // Sizes and pairs only: without them the ideas say no number.
        audiencesReadModel(context).catch(() => null),
        anglesNext(db, t),
        db
          .from('products')
          // The generated types do not know the newest column yet.
          .select('id,launched_at,restocked_at' as 'id,launched_at')
          .eq('tenant_id', t)
          .eq('source', 'klaviyo')
          .is('retired_at', null)
          .or(`launched_at.gte.${since},restocked_at.gte.${since}`)
          .order('launched_at', { ascending: false, nullsFirst: false })
          .limit(1000),
        db
          .from('products')
          .select('id')
          .eq('tenant_id', t)
          .eq('source', 'klaviyo')
          .is('retired_at', null)
          .eq('featurable', true)
          .eq('stock_known', true)
          .lte('stock', 0)
          .order('bestseller_rank', { ascending: true, nullsFirst: false })
          .limit(1000),
        readMirrorCampaigns(db, t, ['draft', 'sending'])
      ])
    if ('error' in options && setupNeedOf(options.error)) throw options.error
    if (!saved?.live) return { ...none, state: 'reading' }
    if ('error' in options) throw options.error
    // An email that could not be read could be the idea sent yesterday.
    if (page.error) throw new Error(page.error)
    // Unread, an idea could land on a day he is closed.
    const { closed } = page
    if (!closed) throw new Error('closed_days_unreadable')
    // Unknown stock could be none: nothing is suggested on a guess.
    if (empty.error) throw empty.error
    const soldOut = new Set(empty.data.map((p) => p.id))
    // The page only has this month's Klaviyo drafts.
    const nextMonth = addDays(`${page.today.slice(0, 7)}-28`, 4).slice(0, 7)
    const later = klaviyoOnlyCards(drafts, {
      month: nextMonth,
      timezone: context.timezone,
      today: page.today,
      known: new Set(page.cards.flatMap((c) => c.klaviyoCampaignId ?? []))
    })
    const { history } = saved
    const real =
      customers?.state === 'ready' && !customers.sample ? customers : null
    const insights = real && !('empty' in real.insights) ? real.insights : null
    const engagedId = defaultAudience(options.audiences)
    const engaged = options.audiences.find((a) => a.id === engagedId)
    const dates = new Map(
      (
        (dated.data ?? []) as unknown as {
          id: string
          launched_at: string | null
          restocked_at: string | null
        }[]
      ).map((p) => [p.id, p])
    )
    return {
      ...none,
      state: 'ready',
      stale: !(now - Date.parse(real?.insights.readAt ?? '') <= dayMs),
      refreshing: customers?.state === 'reading' || real?.refreshing === true,
      closed:
        closedDates(
          closed,
          addDays(page.today, 1),
          addDays(page.today, horizon)
        ).length > 0,
      ideas: nextIdeas({
        today: page.today,
        timezone: context.timezone,
        currency: history.currency,
        sendTime: history.usualSendTime,
        weekly: weeklySendLimit(history),
        sent: history.sent,
        cards: [...page.cards, ...later],
        scheduled: history.scheduled,
        dates: page.holidays?.dates ?? [],
        closed,
        products: options.products
          .filter((p) => !soldOut.has(p.id))
          .map((p) => ({
            ...p,
            launchedAt: dates.get(p.id)?.launched_at,
            restockedAt: dates.get(p.id)?.restocked_at
          })),
        angles,
        offers: options.offers,
        engaged: engaged
          ? {
              ...engaged,
              people:
                real?.insights.segments?.find((s) => s.id === engaged.id)
                  ?.people ?? null
            }
          : null,
        insights
      })
    }
  } catch (error) {
    if (setupNeedOf(error) === 'klaviyo') return { ...none, state: 'connect' }
    logger.warn('campaigns.next_ideas_failed', {
      name: error instanceof Error ? error.name : 'unknown'
    })
    return {
      ...none,
      problem: 'Your next ideas could not be worked out just now.'
    }
  }
}
