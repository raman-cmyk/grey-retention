import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { discountCap } from '@/features/offers/cap'
import { SupabaseOfferSource } from '@/features/offers/source'
import type { HistorySnapshot } from '@/features/onboarding/history/facts'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import { storeCodes } from '@/features/shopify/make-code'
import { testCode } from '@/features/shopify/test-code'
import { localDateTime } from '@/lib/local-time'
import type { Database } from '@/lib/supabase/database.types'
import {
  heardOffer,
  judgeOffer,
  monthOfferInstructions,
  monthOfferOutput,
  monthOfferPromptVersion,
  type MonthOffer
} from './month-offer'

type Db = SupabaseClient<Database>

/** A refusal in words the owner can act on. */
export class MonthProblem extends Error {}

/** Reads his words, then tests the offer. Saves nothing. `db`: service. */
export async function readMonthOffer(
  db: Db,
  who: { tenantId: string; timezone: string },
  x: { words: string; from: string; to: string },
  deps: {
    ai?: typeof runAi
    test?: typeof testCode
    canMake?: typeof storeCodes
    now?: () => Date
  } = {}
): Promise<MonthOffer> {
  const managed = await new SupabaseOfferSource(db).managed(who.tenantId)
  if (!managed)
    throw new MonthProblem('Your discount rules could not be read. Try again.')
  const result = await (deps.ai ?? runAi)(
    {
      tenantId: who.tenantId,
      purpose: 'copy',
      callerKey: 'month-offer-reader',
      request: {
        prompt: { key: 'month-offer-reader', version: monthOfferPromptVersion },
        system: monthOfferInstructions,
        user: JSON.stringify({
          offer: x.words,
          today: localDateTime(deps.now?.() ?? new Date(), who.timezone).slice(
            0,
            10
          ),
          planned_days: { from: x.from, to: x.to }
        }),
        maxOutputTokens: 800,
        temperature: 0,
        reasoningEffort: 'none',
        responseKind: 'json',
        schema: monthOfferOutput
      }
    },
    { ledger: new SupabaseBudgetLedger(db), timeoutMs: 20_000 }
  )
  if (!result.ok)
    throw new MonthProblem(
      result.code === 'cap_reached'
        ? 'There are not enough GROS credits for this. Check Credits in Settings.'
        : 'GROS could not read that just now. Try again.'
    )
  if (result.provider === 'fake')
    throw new MonthProblem('GROS’s AI is not connected here.')
  const read = heardOffer(result.content, x.words)
  if ('error' in read) throw new MonthProblem(read.error)
  const { code } = read.heard
  const saved = managed.codes.find(
    (c) => c.code.toUpperCase() === code?.toUpperCase()
  )
  const [store, make] = await Promise.all([
    code
      ? (deps.test ?? testCode)(db, who.tenantId, saved?.code ?? code)
      : ('none' as const),
    (deps.canMake ?? storeCodes)(db, who.tenantId).catch(() => 'off' as const)
  ])
  return judgeOffer(read.heard, store, {
    words: x.words,
    most: discountCap(managed).maxDiscountPercent,
    codes: managed.codes,
    canMake: make === 'make',
    from: x.from,
    to: x.to,
    timezone: who.timezone
  })
}

export type PastWinner = {
  id: string
  date: string
  title: string
  orders: number
  revenue: number | null
  clickRate: number | null
  revenuePerRecipient: number | null
  currency: string | null
}
const recentMs = 90 * 86_400_000
const mostWinners = 4
/** An email few people got can have any click rate. */
const enoughPeople = 100

/**
 * The past emails that sold most, whatever month is on screen: the last 90
 * days first, then the rest of the year Klaviyo was read for. Without any
 * order, the ones most people clicked.
 */
export function pastWinners(
  history: Pick<HistorySnapshot, 'sent' | 'currency' | 'timezone'>,
  now = Date.now(),
  most = mostWinners
): PastWinner[] {
  const seen = new Set<string>()
  const sent = history.sent.filter((e) => {
    const key = e.campaignId ?? e.id
    if (seen.has(key) || Date.parse(e.sentAt) > now) return false
    seen.add(key)
    return true
  })
  const recent = (e: { sentAt: string }) =>
    Number(now - Date.parse(e.sentAt) <= recentMs)
  const sold = sent
    .filter((e) => (e.orders ?? 0) > 0)
    .sort(
      (a, b) =>
        recent(b) - recent(a) ||
        (b.revenue ?? 0) - (a.revenue ?? 0) ||
        (b.orders ?? 0) - (a.orders ?? 0)
    )
  const best = sold.length
    ? sold
    : sent
        .filter(
          (e) => (e.clickRate ?? 0) > 0 && (e.recipients ?? 0) >= enoughPeople
        )
        .sort(
          (a, b) =>
            recent(b) - recent(a) || (b.clickRate ?? 0) - (a.clickRate ?? 0)
        )
  return best.slice(0, most).map((e) => ({
    id: e.id,
    date: localDateTime(
      e.sentAt,
      e.strategy === 'local' ? 'UTC' : history.timezone
    ).slice(0, 10),
    title: e.name ?? e.subject ?? 'Klaviyo campaign',
    orders: e.orders ?? 0,
    revenue: e.revenue,
    clickRate: e.clickRate,
    revenuePerRecipient: e.revenuePerRecipient,
    currency: history.currency
  }))
}

/** `connected` is false when Klaviyo was never read. */
export async function readPastWinners(db: Db, tenantId: string) {
  const stored = await readKlaviyoHistory(db, tenantId)
  return stored?.live
    ? { connected: true, winners: pastWinners(stored.history) }
    : { connected: false, winners: [] }
}
