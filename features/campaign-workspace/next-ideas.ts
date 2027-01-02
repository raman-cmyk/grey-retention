import { addDays } from '@/features/strategy/pulse'
import { sendParts, type SentEmail } from '@/features/onboarding/history/facts'
import { localDateTime } from '@/lib/local-time'
import type { ClosedDays } from '@/features/holidays/closed-days'
import type { KeyDate } from '@/features/holidays/key-dates'
import type { CustomerInsights } from '@/features/audiences/insights'
import type { CampaignCard } from './contracts'
import { anyHolidayTerms, holidayTerms, mentions } from './holiday-match'
import {
  messageLimit,
  noAnswers,
  type SendAnswers,
  type SendTopic
} from './send-brief'
import {
  defaultProducts,
  setupProducts,
  type SetupProduct
} from './setup-defaults'

/**
 * CAMP-NEXT-001: the one-time campaigns worth sending next. Pure rules on
 * the store's own data, no AI. Nothing here is started by one person's
 * timing (a second order due, a late customer, a cart, a welcome): those are
 * flows, and Flows says which of them are missing.
 */
export type NextIdeaKind =
  'date' | 'launch' | 'restock' | 'cross_sell' | 'winner' | 'angle' | 'gap'

export type NextIdea = {
  key: string
  kind: NextIdeaKind
  title: string
  /** Why now, from the store's own data. */
  why: string
  /** YYYY-MM-DD, a free day on the calendar. */
  date: string
  audience: string
  people: number | null
  /** Null: no offer. */
  offer: { code: string; percent: number } | null
  /** Null: too few similar emails to say. */
  money: { words: string; from: string } | null
  /** Describe, already filled in. */
  answers: SendAnswers
  products: SetupProduct[]
}

export type IdeaProduct = SetupProduct & {
  launchedAt?: string | null
  restockedAt?: string | null
}
export type IdeaAngle = {
  id: string
  words: string
  /** The newest email with it, sent or planned; null: none known. */
  usedAt: string | null
}

export type IdeaInput = {
  /** The store's own day. */
  today: string
  timezone: string
  currency: string
  /** The store's usual send time ("10:00"). */
  sendTime: string | null
  /** The most emails in seven days. */
  weekly: number
  sent: SentEmail[]
  /** Every campaign on the calendar, sent or not. */
  cards: Pick<
    CampaignCard,
    | 'title'
    | 'subject'
    | 'date'
    | 'state'
    | 'channel'
    | 'uses'
    | 'setupTitle'
    | 'brief'
    | 'klaviyoStatus'
  >[]
  /** Scheduled in Klaviyo: their day and whether they speak of an offer. */
  scheduled: { date: string; offer: boolean }[]
  dates: KeyDate[]
  /** GROS-SMART-011: days he is closed; no idea is ever on one. */
  closed?: Pick<ClosedDays, 'from' | 'to'>[]
  products: IdeaProduct[]
  /** The next approved angles, in order. */
  angles: IdeaAngle[]
  offers: { code: string; percent: number; expiresAt?: string | null }[]
  /** The engaged segment campaigns go to; null when none was found. */
  engaged: { id: string; label: string; people: number | null } | null
  insights: Pick<CustomerInsights, 'tryIdeas' | 'window'> | null
}

export const maxIdeas = 6
/** An idea sent, or named in an email, this recently is not repeated. */
const repeatDays = 30
const launchDays = 45
const restockDays = 21
/** An old winner may come back after this long. */
const winnerRestDays = 60
const winnerTimes = 1.5
/** This many emails in a row with an offer ask for one without. */
export const offersInRow = 3
const quietDays = 10
/** Similar past emails needed before any money is said. */
const minSimilar = 3
const minRecipients = 100
/** Ideas are for this many days after today. */
export const horizon = 21

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
const dayWords = (date: string) =>
  new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })

const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/['‘’]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()} `
/** A product's own name, without its size or color ("Serum - 30 ml"). */
const shortName = (title: string) =>
  title.split(/\s+[-–|]\s+|\s*\(/)[0]!.trim() || title.trim()
/** Whole words: "Cap" is not in "Capsule". */
export function names(text: string, title: string) {
  const name = plain(shortName(title))
  return name.trim().length >= 3 && plain(text).includes(name)
}
/** A subject without Klaviyo's own tags ("Hi {{ first_name }}"). */
const clean = (text: string | null) =>
  (text ?? '')
    .replace(/\{\{.*?\}\}|\{%.*?%\}/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The one percentage an email names; null for none, or for several. */
const percentIn = (text: string) => {
  const all = new Set(
    [...text.matchAll(/(\d{1,2})\s?%/g)].map((m) => Number(m[1]))
  )
  return all.size === 1 ? [...all][0]! : null
}

/** The best "bought A, then B" the orders show. */
export function crossSellPair(
  insights: Pick<CustomerInsights, 'tryIdeas'> | null
) {
  const idea = insights?.tryIdeas.find((i) => i.key === 'next_product')
  const [, bought, show] =
    idea?.rule.match(/^Ordered (.+), never ordered (.+)$/) ?? []
  return idea && bought && show ? { bought, show, idea } : null
}
export const crossSellTitle = (bought: string, show: string) =>
  `Bought ${shortName(bought)}? Try ${shortName(show)}`.slice(0, 120)
/** Its one campaign was made: these texts name both products together. */
export const crossSellMade = (
  texts: readonly string[],
  pair: { bought: string; show: string }
) =>
  texts.some(
    (text) =>
      plain(text) === plain(crossSellTitle(pair.bought, pair.show)) ||
      (names(text, pair.bought) && names(text, pair.show))
  )

const median = (numbers: number[]) => {
  const sorted = [...numbers].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[half]!
    : (sorted[half - 1]! + sorted[half]!) / 2
}
const cash = (amount: number, currency: string, digits: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(amount)

type Draft = {
  key: string
  kind: NextIdeaKind
  title: string
  why: string
  topic: SendTopic
  message: string
  products: string[]
  /** The idea works better with an offer; it gets one only when it may. */
  offer?: boolean
  /** Its words promise this much off: only with such a code. */
  percent?: number
  /** The days it can go out; the first free one is picked. */
  from?: string
  until?: string
  /** This very day when it is free. */
  on?: string
  holiday?: { name: string; date: string }
  /** A smaller group the idea needs; not a Klaviyo segment yet. */
  who?: { words: string; people: number }
  /** Which past emails are like it. */
  similar: (email: SentEmail, text: string) => boolean
}

export function nextIdeas(input: IdeaInput): NextIdea[] {
  const { today } = input
  const tomorrow = addDays(today, 1)
  const sent = input.sent
    .map((email) => ({
      email,
      date: sendParts(email.sentAt, email.strategy, input.timezone).date,
      text: [email.name, email.subject, email.preview].map(clean).join(' . ')
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const cards = input.cards
    .filter((c) => c.klaviyoStatus !== 'cancelled')
    .map((c) => ({
      ...c,
      text: [c.title, c.subject, c.setupTitle, c.brief]
        .map((t) => clean(t ?? null))
        .join(' . ')
    }))
  /** Sent in the last `days`, or on the calendar from then on. */
  const recent = (days = repeatDays) => {
    const from = addDays(today, -days)
    return [
      ...sent
        .filter((s) => s.date >= from)
        .map((s) => ({ text: s.text, productIds: [] as string[] })),
      ...cards
        .filter((c) => !c.date || c.date >= from)
        .map((c) => ({ text: c.text, productIds: c.uses?.productIds ?? [] }))
    ]
  }
  const shown = (p: IdeaProduct, days = repeatDays) =>
    recent(days).some(
      (r) => r.productIds.includes(p.id) || names(r.text, p.title)
    )
  const said = (terms: string[], days = repeatDays) =>
    recent(days).some((r) => mentions(terms, r.text))

  const products = setupProducts(input.products) as IdeaProduct[]
  const best = defaultProducts(products, '')
  const age = (iso: string | null | undefined) =>
    iso ? daysBetween(iso.slice(0, 10), today) : Infinity

  // The emails in order, newest first, to see offers one after the other.
  const order = [
    ...input.scheduled,
    ...sent.map((s) => ({ date: s.date, offer: s.email.offer }))
  ].sort((a, b) => b.date.localeCompare(a.date))
  const firstPlain = order.findIndex((e) => !e.offer)
  const run = firstPlain < 0 ? order.length : firstPlain
  const tired = run >= offersInRow
  const offerDays = [
    ...order.flatMap((e) => (e.offer ? [e.date] : [])),
    ...cards.flatMap((c) => (c.date && c.uses?.offerCode ? [c.date] : []))
  ]

  const drafts: Draft[] = []

  // Back in stock.
  const back = products
    .filter(
      (p) =>
        p.restockedAt &&
        age(p.restockedAt) <= restockDays &&
        !shown(p, age(p.restockedAt))
    )
    .slice(0, 3)
  if (back[0])
    drafts.push({
      key: `restock:${back[0].id}`,
      kind: 'restock',
      title: `${shortName(back[0].title)} is back`,
      why: `It was sold out and has stock again since ${dayWords(back[0].restockedAt!)}.${back.length > 1 ? ` ${back.length - 1} more came back too.` : ''}`,
      topic: 'stock',
      message: `${shortName(back[0].title)} was sold out and is back in stock.`,
      products: back.map((p) => p.id),
      similar: (_, text) =>
        /\b(back in stock|restock(ed)?|(is|are) back)\b/i.test(text)
    })

  // Dates coming up.
  const dayTerms = new Set<string>()
  for (const d of input.dates) {
    if (d.date < tomorrow || daysBetween(today, d.emailsFrom) > 14) continue
    const terms = holidayTerms(d.name, d.date)
    // Not again when this very date already has its email.
    if (
      !terms.length ||
      said(terms, Math.min(repeatDays, d.leadDays + 7)) ||
      // New Year's Eve and New Year's Day are one email.
      terms.some((term) => dayTerms.has(term))
    )
      continue
    for (const term of terms) dayTerms.add(term)
    const before = sent.find(
      (s) =>
        age(s.date) > 200 &&
        (s.email.revenue ?? 0) > 0 &&
        mentions(terms, s.text)
    )
    const name = d.name.split(',')[0]!.trim()
    drafts.push({
      key: `date:${d.date}:${plain(name).trim().replaceAll(' ', '-')}`,
      kind: 'date',
      title: name,
      why: `${name} is on ${longDay(d.date)} and nothing on your calendar mentions it.${before ? ` Your last email for it, on ${dayWords(before.date)}, made ${cash(before.email.revenue!, input.currency, 0)}.` : ''}`,
      topic: 'holiday',
      message: `${name}, ${dayWords(d.date)}.${d.notes ? ` ${d.notes}` : ''} Say why our products fit this day.`,
      products: best,
      offer: d.kind === 'sale',
      from: d.emailsFrom,
      until: d.date,
      ...(d.kind === 'sale' ? { on: d.date } : {}),
      holiday: { name, date: d.date },
      similar: (_, text) =>
        mentions(anyHolidayTerms, text) || mentions(terms, text)
    })
    if (drafts.filter((x) => x.kind === 'date').length === 2) break
  }

  // New products nobody was told about.
  const fresh = products
    .filter(
      (p) =>
        p.launchedAt &&
        age(p.launchedAt) >= 0 &&
        age(p.launchedAt) <= launchDays &&
        !back.includes(p) &&
        !shown(p, launchDays)
    )
    .sort((a, b) => b.launchedAt!.localeCompare(a.launchedAt!))
    .slice(0, 3)
  if (fresh[0])
    drafts.push({
      key: `launch:${fresh[0].id}`,
      kind: 'launch',
      title: `Meet ${shortName(fresh[0].title)}`,
      why: `It was added to your store on ${dayWords(fresh[0].launchedAt!)}, and no email subject has named it yet.${
        fresh.length > 1
          ? ` The same goes for ${fresh
              .slice(1)
              .map((p) => shortName(p.title))
              .join(' and ')}.`
          : ''
      }`,
      topic: 'new',
      message: `Introduce ${shortName(fresh[0].title)}: what it is and who it is for.`,
      products: fresh.map((p) => p.id),
      similar: (_, text) =>
        /\b(new|introducing|meet|just (dropped|landed)|launch)\b/i.test(text)
    })

  // Too many offers in a row, or nothing planned.
  const upcoming = cards
    .flatMap((c) => (c.date && c.date > today ? [c.date] : []))
    .concat(input.scheduled.flatMap((s) => (s.date > today ? [s.date] : [])))
    .sort()
  const quiet =
    sent.length > 0 &&
    (!upcoming[0] || daysBetween(today, upcoming[0]) > quietDays)
  const selling = best.flatMap(
    (id) => products.find((p) => p.id === id && p.unitsSold90d) ?? []
  )
  const unseen = selling.find((p) => !shown(p))
  const hero = unseen ?? selling[0]
  const noOffer = (email: SentEmail) => !email.offer
  if (tired || (quiet && hero))
    drafts.push({
      key: tired ? 'gap:offers' : 'gap:quiet',
      kind: 'gap',
      title: tired
        ? hero
          ? `The story behind ${shortName(hero.title)}`
          : 'The story behind your brand'
        : `Why people buy ${shortName(hero!.title)}`,
      why: tired
        ? `Your last ${run} emails, sent or scheduled, all speak of an offer. Send one that sells without a discount.`
        : upcoming[0]
          ? `Nothing is on your calendar until ${dayWords(upcoming[0])}. This is one of your best sellers${unseen ? ` and no email named it in the last ${repeatDays} days` : ''}.`
          : `Nothing is on your calendar yet. This is one of your best sellers${unseen ? ` and no email named it in the last ${repeatDays} days` : ''}.`,
      topic: 'other',
      message: tired
        ? `Tell the story behind ${hero ? shortName(hero.title) : 'the brand'}: how it is made and who it is for. No sale and no code.`
        : `Show why people buy ${shortName(hero!.title)}: what it does and who it is for.`,
      products: hero ? [hero.id] : best,
      similar: noOffer
    })

  // One campaign for the people who already bought; a flow comes after it.
  const pair = crossSellPair(input.insights)
  if (
    pair &&
    !crossSellMade(
      [...sent.map((s) => s.text), ...cards.map((c) => c.text)],
      pair
    )
  ) {
    // The very product: "Serum" is not the "Vitamin C Serum".
    const show =
      products.find((p) => plain(p.title) === plain(pair.show)) ??
      products.find(
        (p) => plain(shortName(p.title)) === plain(shortName(pair.show))
      )
    const { window } = input.insights!
    if (show && !shown(show))
      drafts.push({
        key: `cross:${show.id}`,
        kind: 'cross_sell',
        title: crossSellTitle(pair.bought, pair.show),
        why: `When people who started with ${pair.bought} come back, ${pair.show} is what they most often buy next.`,
        topic: 'other',
        message: `For people who bought ${shortName(pair.bought)}: show how ${shortName(pair.show)} goes with it.`,
        products: [show.id],
        who: {
          words: `Bought ${pair.bought}${window.complete ? '' : ` since ${dayWords(window.from)}`}, not ${pair.show}`,
          people: pair.idea.people
        },
        similar: () => false
      })
  }

  // A past winner, again with a new take.
  const measured = sent.filter(
    ({ email }) =>
      !email.collecting &&
      (email.recipients ?? 0) >= minRecipients &&
      email.revenuePerRecipient !== null
  )
  const usual = measured.length
    ? median(measured.map((s) => s.email.revenuePerRecipient!))
    : 0
  const winner =
    measured.length >= 5 && usual > 0
      ? measured
          .filter(
            (s) =>
              age(s.date) >= winnerRestDays &&
              s.email.revenuePerRecipient! >= usual * winnerTimes &&
              clean(s.email.subject).length > 3 &&
              (!s.email.offer || percentIn(s.text) !== null) &&
              // A holiday email belongs to its day.
              !mentions(anyHolidayTerms, s.text) &&
              !recent(winnerRestDays).some((r) =>
                plain(r.text).includes(plain(clean(s.email.subject)).trimEnd())
              )
          )
          .sort(
            (a, b) =>
              b.email.revenuePerRecipient! - a.email.revenuePerRecipient!
          )[0]
      : undefined
  if (winner) {
    const subject = clean(winner.email.subject)
    const its = products.filter((p) => names(winner.text, p.title)).slice(0, 3)
    drafts.push({
      key: `winner:${winner.email.id}`,
      kind: 'winner',
      title: `A new take on “${subject}”`,
      why: `On ${dayWords(winner.date)} it made ${cash(winner.email.revenuePerRecipient!, input.currency, 2)} per person, ${(winner.email.revenuePerRecipient! / usual).toFixed(1)} times your usual ${cash(usual, input.currency, 2)}.`,
      topic: winner.email.offer ? 'sale' : 'other',
      message: `Same idea as our past email “${subject}”, with new words and a new design.`,
      products: its.length ? its.map((p) => p.id) : best,
      offer: winner.email.offer,
      percent: winner.email.offer ? percentIn(winner.text)! : undefined,
      similar: (email) => email.offer === winner.email.offer
    })
  }

  // The next approved angle.
  const angle = input.angles.find((a) => age(a.usedAt) > repeatDays)
  if (angle)
    drafts.push({
      key: `angle:${angle.id}`,
      kind: 'angle',
      title: angle.words,
      why: `You approved this angle, it is next in line, and no email used it in the last ${repeatDays} days.`,
      topic: 'other',
      message: angle.words,
      products: best,
      similar: noOffer
    })

  // Days. The same rules as the check before an email is made: one campaign
  // a day, and never more than the store's own number in seven days.
  const busy = new Set([
    ...cards.flatMap((c) => (c.date ? [c.date] : [])),
    ...input.scheduled.map((s) => s.date),
    ...sent.map((s) => s.date)
  ])
  const taken = new Set<string>()
  const free = (day: string) =>
    !busy.has(day) &&
    !taken.has(day) &&
    !input.closed?.some((c) => c.from <= day && day <= c.to) &&
    Array.from({ length: 7 }, (_, i) => addDays(day, -i)).filter((d) =>
      busy.has(d)
    ).length < input.weekly
  const near = (day: string) =>
    [addDays(day, -1), addDays(day, 1)].some((d) => busy.has(d) || taken.has(d))
  const dayFor = (d: Draft) => {
    if (d.on && free(d.on)) return d.on
    const from = d.from && d.from > tomorrow ? d.from : tomorrow
    const until = d.until ?? addDays(today, horizon)
    const days = Array.from(
      { length: Math.max(0, daysBetween(from, until) + 1) },
      (_, i) => addDays(from, i)
    ).filter(free)
    return days.find((day) => !near(day)) ?? days[0] ?? null
  }

  const ideas: NextIdea[] = []
  for (const d of drafts) {
    if (ideas.length === maxIdeas) break
    const date = dayFor(d)
    if (!date) continue
    // A sale day may always have its offer. Any other idea only when no
    // other offer is within two weeks and they do not follow each other.
    const mayOffer =
      d.offer &&
      (d.kind === 'date' ||
        (!tired &&
          offerDays.every((day) => Math.abs(daysBetween(day, date)) >= 14)))
    const at = `${date} ${input.sendTime ?? '10:00'}`
    const code = mayOffer
      ? input.offers
          .filter(
            (o) =>
              (d.percent === undefined || o.percent === d.percent) &&
              (!o.expiresAt ||
                localDateTime(o.expiresAt, input.timezone)
                  .replace('T', ' ')
                  .slice(0, 16) > at)
          )
          .sort((a, b) => a.percent - b.percent)[0]
      : undefined
    if (d.percent !== undefined && !code) continue
    taken.add(date)
    const offer = code ? { code: code.code, percent: code.percent } : null
    const audience = d.who ? null : input.engaged
    const people = d.who?.people ?? audience?.people ?? null
    const title = d.title.slice(0, 120)
    ideas.push({
      key: d.key,
      kind: d.kind,
      title,
      why: d.why,
      date,
      audience: d.who?.words ?? audience?.label ?? 'Your engaged list',
      people,
      offer,
      // A group that is not a segment yet has people who cannot be mailed.
      money: d.who
        ? null
        : estimate(
            measured.filter(
              (s) => d.similar(s.email, s.text) && s.email.offer === !!offer
            ),
            people,
            input.currency
          ),
      answers: {
        ...noAnswers,
        topic: d.topic,
        productIds: d.products,
        offer: offer?.code ?? null,
        audience: audience?.id ?? '',
        message: d.message.slice(0, messageLimit),
        date,
        time: input.sendTime ?? '10:00',
        channel: 'email_design',
        title,
        ...(d.who ? { who: d.who.words } : {}),
        ...(d.holiday ? { holiday: d.holiday } : {})
      },
      products: input.products
        .filter((p) => d.products.includes(p.id))
        .map(({ id, title }) => ({ id, title }))
    })
  }
  return ideas.sort((a, b) => a.date.localeCompare(b.date))
}

/** What similar emails made for each person, times the people. */
function estimate(
  similar: { email: SentEmail }[],
  people: number | null,
  currency: string
): NextIdea['money'] {
  if (!people || similar.length < minSimilar) return null
  const each = median(similar.map((s) => s.email.revenuePerRecipient!))
  const total = each * people
  if (total < 10) return null
  // Two figures: an estimate is never told to the dollar.
  const size = 10 ** (Math.floor(Math.log10(total)) - 1)
  return {
    words: `About ${cash(Math.round(total / size) * size, currency, 0)}`,
    from: `${similar.length} similar emails made ${cash(each, currency, 2)} per person`
  }
}
