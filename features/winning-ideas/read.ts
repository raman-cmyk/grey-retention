import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { pastWinners } from '@/features/campaign-workspace/month-service'
import { names } from '@/features/campaign-workspace/next-ideas'
import { planningKeyDates, type KeyDate } from '@/features/holidays/key-dates'
import { listCatalog } from '@/features/onboarding/catalog/read'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { localDateTime } from '@/lib/local-time'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import {
  mostWinners,
  type WinnerFrom,
  type WinningIdea,
  type WinningIdeas
} from './contract'
import { ideasRow, winnerRows, type IdeasRow, type WinnerRow } from './store'

type Db = SupabaseClient<Database>

export type IdeaFacts = {
  timezone: string
  days: { from: string; to: string }
  winners: (WinnerFrom & { id: string })[]
  country: string | null
  dates: KeyDate[]
  /** Products that can be sold, best sellers first. */
  products: { title: string; rank: number | null; isNew: boolean }[]
  /** Sold out, or no longer in the store. */
  gone: string[]
  audiences: Map<string, string>
  /** What Klaviyo says about each winner, by message id. */
  lines: Map<
    string,
    {
      campaignId: string | null
      subject: string | null
      preview: string | null
    }
  >
  /** What the ideas rest on; another one means they are made again. */
  madeFrom: string
}

const lastDay = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10)

/** Everything the ideas of a month rest on; null: Klaviyo was never read. */
export async function ideaFacts(
  db: Db,
  tenantId: string,
  month: string,
  now = Date.now()
): Promise<IdeaFacts | null> {
  const stored = await readKlaviyoHistory(db, tenantId)
  if (!stored?.live) return null
  const { history } = stored
  const { timezone } = history
  const today = localDateTime(new Date(now), timezone).slice(0, 10)
  const from = month + '-01' < today ? today : month + '-01'
  const to = lastDay(month)
  const days = Math.max(
    1,
    Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  )
  const [key, catalog, retired] = await Promise.all([
    planningKeyDates(db, { tenantId, timezone, from, days }),
    listCatalog(db, tenantId, { synthetic: false }),
    db
      .from('products')
      .select('title')
      .eq('tenant_id', tenantId)
      .eq('source', 'klaviyo')
      .not('retired_at', 'is', null)
      .limit(500)
  ])
  if (retired.error) throw retired.error
  const products = catalog.filter((p) => p.featurable && p.stock !== 0)
  const winners = pastWinners(history, now, mostWinners)
  const dates = key?.dates ?? []
  return {
    timezone,
    days: { from, to },
    winners,
    country: key?.country ?? null,
    dates,
    products: products.map((p) => ({
      title: p.title,
      rank: p.bestsellerRank,
      isNew: p.newArrival
    })),
    // "Balm" is not gone while "Honey Balm" is for sale.
    gone: [
      ...catalog.filter((p) => p.stock === 0).map((p) => p.title),
      ...(retired.data ?? []).map((p) => p.title)
    ].filter((title) => !products.some((p) => names(p.title, title))),
    audiences: new Map(history.audiences.map((a) => [a.id, a.name])),
    lines: new Map(
      history.sent
        .filter((e) => winners.some((w) => w.id === e.id))
        .map(({ id, campaignId, subject, preview }) => [
          id,
          { campaignId, subject, preview }
        ])
    ),
    madeFrom: createHash('sha256')
      .update(
        JSON.stringify([
          winners.map((w) => w.id),
          dates.map((d) => [d.date, d.name])
        ])
      )
      .digest('hex')
      .slice(0, 32)
  }
}

/** The stored parts and ideas beside what each email did. Pure. */
export function joinIdeas(
  facts: Pick<IdeaFacts, 'winners' | 'gone'>,
  rows: ReadonlyMap<string, WinnerRow>,
  stored: Pick<IdeasRow, 'ideas'>
): WinningIdea[] {
  const made = new Map(stored.ideas.map((i) => [i.id, i.idea]))
  return facts.winners.flatMap(({ id, ...from }) => {
    const row = rows.get(id)
    if (!row?.parts) return []
    const idea = made.get(id) ?? null
    // Sold out since the idea was made.
    const sold =
      idea &&
      facts.gone.some((title) =>
        names([idea.title, idea.how, idea.product ?? ''].join(' . '), title)
      )
    return [
      {
        id,
        from,
        ...row.parts,
        audience: row.audience,
        idea: sold ? null : idea
      }
    ]
  })
}

/**
 * The winning ideas of a month as they are stored: no AI, no Klaviyo, and
 * never a throw. `waiting`: `makeWinningIdeas` has to make them first.
 */
export async function readWinningIdeas(
  db: Db,
  tenantId: string,
  month: string
): Promise<WinningIdeas> {
  try {
    const facts = await ideaFacts(db, tenantId, month)
    if (!facts) return { state: 'unavailable', why: 'not_connected', ideas: [] }
    if (!facts.winners.length) return { state: 'ready', ideas: [] }
    const stored = await ideasRow(db, tenantId, month)
    if (stored?.made_from !== facts.madeFrom)
      return { state: 'waiting', ideas: [] }
    const rows = await winnerRows(
      db,
      tenantId,
      facts.winners.map((w) => w.id)
    )
    return { state: 'ready', ideas: joinIdeas(facts, rows, stored) }
  } catch (error) {
    logger.warn('Winning ideas not read', {
      code: String((error as { code?: unknown })?.code ?? 'read_error').slice(
        0,
        40
      )
    })
    return { state: 'unavailable', why: 'failed', ideas: [] }
  }
}
