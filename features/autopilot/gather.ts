import 'server-only'
import { anglesNext } from '@/features/angles/use'
import { campaignCalendar } from '@/features/campaign-workspace/data'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import { horizon, nextIdeas } from '@/features/campaign-workspace/next-ideas'
import { withMoments } from '@/features/campaign-workspace/product-moments'
import {
  defaultAudience,
  setupProducts
} from '@/features/campaign-workspace/setup-defaults'
import { setupOptions } from '@/features/campaign-workspace/setup-prepare'
import { emailAgentsReady } from '@/features/email-build/agents'
import { closedDates, readClosedDays } from '@/features/holidays/closed-days'
import { planningKeyDates } from '@/features/holidays/key-dates'
import { readNeedFacts } from '@/features/needs/read'
import { listCorrections } from '@/features/onboarding/brand-book-corrections'
import { listFindings } from '@/features/onboarding/findings'
import {
  readKlaviyoHistory,
  weeklySendLimit
} from '@/features/onboarding/history/read'
import { sendParts } from '@/features/onboarding/history/facts'
import { industryFrom } from '@/features/onboarding/strategy-data'
import { storeToday } from '@/features/strategy/load'
import { addDays } from '@/features/strategy/pulse'
import {
  itemColumns,
  itemSchema,
  type AutopilotItem,
  type ClaimedRun
} from './contracts'
import {
  canGive,
  hisDays,
  type Drop,
  type HandChange,
  type Look
} from './hands'
import { planDays, type KeptDraft, type PlanInput } from './plan'
import { autopilotTable, type AutopilotDb } from './store'

/** A store that cannot be planned for yet, with what to tell the owner. */
export class NotReady extends Error {}

export async function readItems(
  db: AutopilotDb,
  tenant: string
): Promise<AutopilotItem[]> {
  const { data, error } = await autopilotTable(db, 'autopilot_items')
    .select(itemColumns)
    .eq('tenant_id', tenant)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw new Error('autopilot_items_unreadable')
  return itemSchema.array().parse(data)
}

/** The calendar's cards from this month on, once each. */
export async function upcomingCards(
  db: AutopilotDb,
  who: { tenantId: string; userId: string; timezone: string },
  options: { worker?: boolean } = {}
) {
  const today = storeToday(who.timezone)
  const month = today.slice(0, 7)
  const next = addDays(`${month}-28`, 4).slice(0, 7)
  const { view } = await campaignCalendar(db, who, [month, next], options)
  // An unread calendar could hide a day that is taken.
  if (view.error) throw new Error('calendar_unreadable')
  return { today, view }
}

/** The days that have an email, without drafts nobody will send. */
export const daysTaken = (
  cards: readonly CampaignCard[],
  items: readonly AutopilotItem[]
) => {
  const by = new Map(items.map((i) => [i.card_id, i.answer]))
  return cards.flatMap((c) => {
    const answer = by.get(c.id)
    const goes =
      c.state === 'sent' ||
      c.state === 'scheduled' ||
      answer === 'final' ||
      answer === 'planned' ||
      // Taken out, and Klaviyo did not confirm it: it may still go.
      (answer === 'replaced' && c.state === 'failed' && !!c.klaviyoCampaignId)
    return goes && c.date && c.channel !== 'sms' ? [c.date] : []
  })
}

/** Everything the planner may use, read fresh and as the store has it now. */
export async function gatherPlan(
  db: AutopilotDb,
  run: ClaimedRun,
  items: AutopilotItem[],
  study: PlanInput['study'],
  /** AUTO-RELOOK-001: what the owner did by hand, and what gives way to it. */
  hands: {
    look: Look | null
    changes: readonly HandChange[]
    drops: readonly Drop[]
  } = { look: null, changes: [], drops: [] },
  now = Date.now()
) {
  const dropped = new Set(hands.drops.map((d) => d.item))
  items = items.map((i) =>
    dropped.has(i.id) ? { ...i, answer: 'replaced' as const } : i
  )
  const t = run.tenant_id
  const who = {
    tenantId: t,
    userId: run.actor_id,
    timezone: run.timezone
  }
  const [{ today, view }, options, saved, angles, moments, needs, brand] =
    await Promise.all([
      upcomingCards(db, who, { worker: true }),
      setupOptions(db, t, () => db),
      readKlaviyoHistory(db, t),
      anglesNext(db, t),
      withMoments(db, t, now),
      readNeedFacts(db, t, { service: db, now }),
      db
        .from('brand_profiles')
        .select('positioning')
        .eq('tenant_id', t)
        .maybeSingle()
    ])
  if (!saved?.live)
    throw new NotReady('I am still reading your past campaigns in Klaviyo.')
  // A campaign with a card counts on the day of its card: Klaviyo was read
  // earlier, so it may still hold one that was moved or taken out since.
  const inKlaviyo = new Map(
    view.cards.flatMap((c) =>
      c.klaviyoCampaignId ? [[c.klaviyoCampaignId, c] as const] : []
    )
  )
  const history = {
    ...saved.history,
    scheduled: saved.history.scheduled.filter(
      (e) => !e.campaignId || !inKlaviyo.has(e.campaignId)
    )
  }
  const [closed, dates, findings, corrections] = await Promise.all([
    readClosedDays(db, t, today),
    planningKeyDates(db, {
      tenantId: t,
      timezone: run.timezone,
      from: addDays(today, -15),
      days: 60,
      industry: brand.data?.positioning ?? ''
    }),
    listFindings(db, t, { topic: 'offering' }),
    listCorrections(db, t)
  ])
  const audience = defaultAudience(options.audiences)
  if (!audience)
    throw new NotReady(
      'I found no engaged segment in your Klaviyo. Make one for people who opened or clicked in the last 90 days.'
    )
  if (needs.claude?.state !== 'connected' && !emailAgentsReady())
    throw new NotReady(
      'I cannot make emails yet: connect your Claude, or switch the writer on.'
    )
  const products = moments(options.products)
  if (!products.length)
    throw new NotReady('I found no product in stock to send about.')
  const by = new Map(items.map((i) => [i.card_id, i]))
  const cards = view.cards.filter((c) => !dropped.has(by.get(c.id)?.id ?? ''))
  // Made, and its card is there: the day on the card counts, he may move it.
  const carded = (i: AutopilotItem) => !!i.card_id && byId.has(i.card_id)
  const byId = new Map(view.cards.map((c) => [c.id, c]))
  const taken = [
    ...daysTaken(cards, items),
    ...hisDays(hands.look),
    // Planned, not made yet.
    ...items.flatMap((i) =>
      i.answer === 'planned' && i.state !== 'failed' && i.day && !carded(i)
        ? [i.day]
        : []
    ),
    ...history.sent.map(
      (e) => sendParts(e.sentAt, e.strategy, history.timezone).date
    ),
    ...history.scheduled.map((e) => e.date)
  ].filter((d) => d >= addDays(today, -7))
  const shut = new Set(closedDates(closed, today, addDays(today, 60)))
  // He said no to that day's campaign: nothing takes its place by itself.
  const refused = items.filter((i) => i.answer === 'stopped')
  const stopped = new Set(refused.map((i) => i.day))
  const coming = (dates?.dates ?? []).filter((d) => d.date >= today)
  const from = addDays(today, 2)
  const open = Array.from({ length: planDays }, (_, i) =>
    addDays(from, i)
  ).filter((d) => !shut.has(d) && !stopped.has(d))
  const freeDays = open.filter((d) => !taken.includes(d))
  const live = cards.filter((c) => {
    const answer = by.get(c.id)?.answer
    return (
      c.state === 'sent' ||
      c.state === 'scheduled' ||
      answer === 'final' ||
      answer === 'planned'
    )
  })
  const card = (i: AutopilotItem) => (i.card_id ? byId.get(i.card_id) : null)
  const input: PlanInput = {
    changes: [...hands.changes],
    // Only after a change of his may GROS take its own campaigns back.
    coming: hands.changes.length
      ? (hands.look?.entries ?? []).flatMap((e) => {
          if (!canGive(e, today) || dropped.has(e.own!)) return []
          const plan = items.find((i) => i.id === e.own)?.plan as {
            productIds?: string[]
            why?: string
            keep?: string | null
          } | null
          // One he asked GROS to keep is his too.
          if (plan?.keep) return []
          return [
            {
              id: e.own!,
              title: e.title,
              date: e.day!,
              productIds: plan?.productIds ?? [],
              offer: e.offer,
              why: plan?.why ?? '',
              reusable:
                open.includes(e.day!) &&
                !hands.look!.entries.some(
                  (o) => o !== e && o.claims && o.day === e.day
                )
            }
          ]
        })
      : [],
    today,
    timezone: run.timezone,
    study,
    weekly: weeklySendLimit(history),
    sendTime: history.usualSendTime ?? '10:00',
    freeDays,
    // Two emails on one day are one taken day, but both count in the week.
    taken: [
      ...new Set(taken),
      ...[...new Set(taken)].flatMap((d) =>
        Array.from(
          {
            length: Math.max(
              0,
              history.sent.filter(
                (e) =>
                  sendParts(e.sentAt, e.strategy, history.timezone).date === d
              ).length - 1
            )
          },
          () => d
        )
      )
    ],
    offerDays: [
      ...live.flatMap((c) => (c.uses?.offerCode && c.date ? [c.date] : [])),
      ...items.flatMap((i) =>
        i.answer === 'planned' &&
        i.day &&
        (i.plan as { offer?: string | null } | null)?.offer
          ? [i.day]
          : []
      ),
      ...saved.history.scheduled.flatMap((e) => {
        if (!e.offer) return []
        const card = e.campaignId ? inKlaviyo.get(e.campaignId) : undefined
        if (!card) return [e.date]
        return card.date && live.includes(card) ? [card.date] : []
      }),
      ...history.sent
        .filter((e) => e.offer)
        .map((e) => sendParts(e.sentAt, e.strategy, history.timezone).date)
    ],
    products: setupProducts(products),
    offers: options.offers,
    audiences: options.audiences,
    audience,
    dates: coming.map((d) => ({ name: d.name, date: d.date })),
    pastDates: (dates?.dates ?? [])
      .filter((d) => d.date < today)
      .map((d) => ({ name: d.name, date: d.date })),
    angles: angles.map((a) => ({ words: a.words, usedAt: a.usedAt })),
    recent: [
      ...live.map((c) => ({ title: c.subject ?? c.title, date: c.date })),
      ...items
        .filter((i) => i.answer === 'planned' && i.state !== 'made')
        .map((i) => ({ title: i.title, date: i.day })),
      ...history.sent
        .slice(0, 15)
        .map((e) => ({ title: e.subject ?? '', date: e.sentAt.slice(0, 10) }))
    ],
    keeps: items
      .filter((i) => i.answer === 'keep' && i.state === 'open')
      .map((i): KeptDraft => ({
        id: i.id,
        title: i.title,
        subject: card(i)?.subject ?? null,
        text: card(i)?.text ?? null,
        date: card(i)?.date ?? null,
        productIds: card(i)?.uses?.productIds ?? [],
        wish: i.wish
      })),
    refused: refused.map((i) => ({
      title: i.title,
      date: i.day,
      productIds: (i.plan as { productIds?: string[] } | null)?.productIds ?? []
    })),
    left: items
      .filter((i) => i.answer === 'gros')
      .map((i) => ({ title: i.title, subject: card(i)?.subject ?? null })),
    ideas: nextIdeas({
      today,
      timezone: run.timezone,
      currency: history.currency,
      sendTime: history.usualSendTime,
      weekly: weeklySendLimit(history),
      sent: history.sent,
      cards: live,
      scheduled: history.scheduled,
      dates: coming.filter((d) => d.date <= addDays(today, horizon * 2)),
      closed,
      products,
      angles,
      offers: options.offers,
      engaged: {
        id: audience,
        label: options.audiences.find((a) => a.id === audience)!.label,
        people: null
      },
      insights: null
    }),
    strategies: [],
    designs: needs.claude?.state === 'connected'
  }
  return {
    input,
    industry: industryFrom(findings, { live: true, corrections })
  }
}
