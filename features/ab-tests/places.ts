import type { Study } from '@/features/autopilot/contracts'
import {
  messagesFrom,
  sequence,
  type Message
} from '@/features/journey/sequence'
import { lasting } from '@/features/journey/words'
import type { DiscountCode } from '@/features/offers/source'
import { offerWords as speaksOfOffer } from '@/features/onboarding/history/facts'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import { codesIn, offerWords, type FlowChangeB } from './change'
import type { AbGoal } from './contract'
import { flowMinDays, flowMinGoals, flowMinPeople } from './fair'
import type { Choice } from './ideas'

/**
 * ABT-002: what the store can test now, and what its own numbers say about
 * each. Pure. Code makes every option and every number; the AI only chooses,
 * explains, and writes another opening. A test that could not end within
 * twelve weeks with the people who pass there is not an option at all.
 */
export const levers = ['offer', 'timing', 'more', 'letter', 'opening'] as const
export type Lever = (typeof levers)[number]
export type Source = 'draft' | 'flow' | 'popup' | 'email'

export type Place = {
  source: Source
  /** The flow's or popup's id; empty for the next campaign. */
  id: string
  name: string
  /** The store's own numbers there, for the owner and the AI. */
  facts: string[]
  /** More about it, for the AI only. */
  detail?: string[]
  /** The words of its first email, for another opening that fits it. */
  words?: string
  /** Made-up numbers of a sample connection. */
  sample?: boolean
}
export type PlaceOption = {
  place: Place
  lever: Lever
  goal: AbGoal
  a: string
  /** Null: the AI writes it. */
  b: string | null
  /** The least time until a fair answer; null: not a matter of weeks. */
  weeks: number | null
  /** The code version B gives: the idea ends when the code does. */
  code?: string
  /** What GROS needs to make it: the draft flow's change, the popup's offer. */
  change?: Extract<FlowChangeB, { kind: 'offer' }>
  offer?: string
}

/** The numbers reach back this far. */
export const factDays = 90
export const maxWeeks = 12

const count = (n: number) => new Intl.NumberFormat('en-US').format(n)
const share = (part: number, all: number) =>
  `${Math.round((part / all) * 1000) / 10}%`
export const cash = (amount: number, currency: string | null) =>
  currency
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        maximumFractionDigits: amount >= 100 ? 0 : 2
      }).format(amount)
    : count(Math.round(amount * 100) / 100)

/** The least weeks for a fair answer there; null: longer than twelve. */
export function weeksFor(people: number, goals: number): number | null {
  if (!people || !goals) return null
  const days = Math.max(
    flowMinDays,
    (factDays * 2 * flowMinPeople) / people,
    (factDays * flowMinGoals) / goals
  )
  const weeks = Math.ceil(days / 7)
  return weeks <= maxWeeks ? weeks : null
}

/** What a reader can see; no styles, tags or Klaviyo code. */
export const readable = (html: string | null) =>
  (html ?? '')
    .replace(/<(style|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[{%][\s\S]*?[%}]\}/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Also what a picture says it shows, and Klaviyo's own coupons. */
const said = (html: string | null) =>
  [
    readable(html),
    ...[...(html ?? '').matchAll(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(
      (m) => m[1] ?? m[2]
    ),
    /coupon_code|\{%\s*coupon/i.test(html ?? '') ? 'coupon' : ''
  ].join(' ')
/** So few words next to pictures that the pictures do the talking. */
const inPictures = (html: string | null) =>
  /<img\b|background-image/i.test(html ?? '') && readable(html).length < 200

/** Words that promise something: only when the email says them too. */
const promise =
  /%|\b(?:off|discounts?|coupon|code|sale|save|deal|gift|guarantee[ds]?|refund)\b|\bfree\b(?:\s+\w+)?/gi
/** What an opening promises that its email does not. */
export function newPromise(opening: string, email: string): boolean {
  const has = ` ${email.toLowerCase().replace(/\s+/g, ' ')} `
  return (opening.toLowerCase().match(promise) ?? []).some((words) => {
    const w = words.replace(/\s+/g, ' ')
    // "Skin-free" or "take it off" in the email is no offer.
    if (w === 'off') return !speaksOfOffer.test(has)
    if (w === '%') return !has.includes('%')
    return w === 'free' || !new RegExp(`(?<![\\w-])${w}\\b`).test(has)
  })
}
/** A reason may speak of a discount test, never of a gift nobody gave. */
export const newGift = (why: string, known: string) =>
  (why.match(/\bfree\s+\w+|\bguarantee[ds]?\b|\brefunds?\b/gi) ?? []).some(
    (w) => !known.toLowerCase().includes(w.toLowerCase())
  )

const waits = [0.5, 1, 2, 4, 8, 12, 24, 48, 72, 120, 168, 336, 504, 720].concat(
  [45, 60, 90, 120, 180].map((d) => d * 24)
)
/** Another first wait that is different enough to matter. */
export function otherWaits(hours: number): number[] {
  if (hours <= 0) return []
  const factor = hours < 48 ? 3 : 1.5
  return [
    waits.findLast((w) => w <= hours / factor),
    waits.find((w) => w >= hours * factor)
  ].filter((w) => w !== undefined)
}
const after = (hours: number) => `after ${lasting(Math.round(hours * 60))}`

export type LiveFlow = {
  id: string
  /** Where on the journey it is; the flow's own name when it has no place. */
  name: string
  flow: Pick<FlowDefinition, 'actions' | 'entry'>
  total: FlowTotal
  messages: ReadonlyMap<string, FlowTotal>
  /** The HTML of the emails that were read, by step id. */
  html: ReadonlyMap<string, string>
  currency: string | null
  sample?: boolean
  /** The day the numbers end, when that is not today. */
  until?: string
}

/** One split on a random part of the people, or a message with versions. A
 * split where everyone goes one way is a test that ended. */
const testedNow = (flow: LiveFlow['flow']) =>
  [...flow.actions.values()].some(
    (a) =>
      (a.kind === 'message' && a.testing) ||
      (a.kind === 'split' &&
        [...(a.rule ?? []), ...a.ways.flatMap((w) => w.rule ?? [])]
          .flat()
          .some(
            (c) =>
              c.type === 'profile-sample' &&
              c.percentage !== 0 &&
              c.percentage !== 100
          ))
  )

const pictures = (html: string) => (html.match(/<img\b/gi) ?? []).length
/** With this many pictures it is a design, not a letter. */
const designFrom = 3

/** The tests one live flow can have, from what it did in 90 days. */
export function flowOptions(
  live: LiveFlow,
  codes: readonly DiscountCode[] | null
): PlaceOption[] {
  const { flow, total, messages, html, currency } = live
  // Two tests in one flow cannot be told apart.
  if (testedNow(flow)) return []
  const steps = sequence(flow, {}).filter((r) => r.kind === 'message')
  // Klaviyo passes over a message that is not live: nobody gets it.
  const rows = steps.filter((r) => r.message.status === 'live')
  const did = (m: Message) =>
    (m.messageId ? messages.get(m.messageId) : undefined) ?? null
  const all = messagesFrom(flow, flow.entry).filter((m) => m.status === 'live')
  const straight =
    rows.length === all.length &&
    [...flow.actions.values()].every((a) => a.kind !== 'split')
  const people = Math.max(0, ...all.map((m) => did(m)?.sent ?? 0))
  if (!people) return []
  const emails = all.filter((m) => m.channel === 'email')
  // On a flow with branches: the email most people get.
  const lead = straight
    ? emails[0]
    : [...emails].sort((a, b) => (did(b)?.sent ?? 0) - (did(a)?.sent ?? 0))[0]
  const leadHtml = lead ? html.get(lead.id) : undefined
  const place: Place = {
    source: 'flow',
    id: live.id,
    name: live.name,
    facts: [
      `${live.until ? `${factDays} days until ${live.until}` : `Last ${factDays} days`}: ${count(people)} people${total.ordered === undefined ? '' : `, ${count(total.ordered)} orders`}, ${cash(total.sales, currency)}`
    ],
    detail: rows.flatMap((r) => {
      const n = did(r.message)
      const words = r.message.subject ?? r.message.body ?? 'no subject'
      return `${r.message.channel === 'text' ? 'Text' : 'Email'}, sent ${r.at}: “${words.slice(0, 120)}”${
        n && n.sent
          ? `. Sent ${count(n.sent)} times, ${share(n.clicked, n.delivered || n.sent)} clicked${n.ordered === undefined ? '' : `, ${count(n.ordered)} ordered`}, ${cash(n.sales, currency)}`
          : ''
      }`
    }),
    ...(leadHtml ? { words: readable(leadHtml).slice(0, 700) } : {}),
    ...(live.sample ? { sample: true } : {})
  }
  const options: PlaceOption[] = []
  const whole = weeksFor(people, total.ordered ?? 0)
  const add = (lever: Lever, a: string, b: string, code?: string) => {
    if (whole !== null)
      options.push({
        place,
        lever,
        goal: 'orders',
        a,
        b,
        weeks: whole,
        ...(code ? { code } : {})
      })
  }

  if (straight && lead) {
    // The offer: only when every word of the flow was read.
    const letters = all.map((m, i) => ({
      position: i + 1,
      subject: m.subject,
      preview: m.preview,
      html: html.get(m.id) ?? null,
      text: m.body
    }))
    const known = all.every((m) => m.channel === 'text' || html.has(m.id))
    if (known && codes) {
      const has = codesIn(letters, codes)
      const now = has.length === 1 ? has[0]! : null
      const talks = letters.some((l) => {
        const words = `${l.subject} ${l.preview} ${l.text} ${said(l.html)}`
        return (
          /%|free shipping/i.test(words) ||
          speaksOfOffer.test(words) ||
          inPictures(l.html)
        )
      })
      if (now) {
        for (const c of codes)
          if (c.percent !== now.percent)
            add('offer', offerWords(now), offerWords(c), c.code)
        add(
          'offer',
          offerWords(now),
          'No discount, one strong reason to buy instead'
        )
      } else if (!talks)
        for (const c of [...codes]
          .sort((x, y) => x.percent - y.percent)
          .slice(0, 2))
          add(
            'offer',
            'The flow as it is now',
            `${offerWords(c)} in the last email`,
            c.code
          )
    }
    const first = all[0]!
    const wait = flow.actions.get(flow.entry ?? '')
    if (
      first === lead &&
      wait?.kind === 'wait' &&
      wait.exact &&
      !wait.backInStock &&
      wait.next === first.id
    )
      for (const hours of otherWaits(wait.hours))
        add(
          'timing',
          `First email ${after(wait.hours)}`,
          `First email ${after(hours)}`
        )
    if (all.length === 1)
      add('more', 'One email', 'The same email, and a second one a day later')
  }
  const led = lead && did(lead)
  if (lead && led && leadHtml) {
    const byOrders = weeksFor(led.sent, led.ordered ?? 0)
    const weeks = byOrders ?? weeksFor(led.sent, led.clicked)
    const goal = byOrders === null ? 'clicks' : 'orders'
    const now = lead.subject ? `Now: “${lead.subject}”` : 'The first lines now'
    if (weeks !== null) {
      if (pictures(leadHtml) >= designFrom)
        options.push({
          place,
          lever: 'letter',
          goal,
          a: 'The designed email',
          b: 'A short plain letter from a person, without pictures',
          weeks
        })
      options.push({ place, lever: 'opening', goal, a: now, b: null, weeks })
    }
  }
  return options
}

export type LivePopup = {
  id: string
  name: string
  views: number
  signups: number
  /** What it gives now, and the others it may give instead. */
  offer: string
  others: { id: string; label: string }[]
}
export function popupOptions(popup: LivePopup): PlaceOption[] {
  // One place for all its options: only one of them can run.
  const place: Place = {
    source: 'popup',
    id: popup.id,
    name: popup.name,
    facts: popup.views
      ? [
          `So far: ${count(popup.views)} visitors, ${count(popup.signups)} signed up (${share(popup.signups, popup.views)})`
        ]
      : ['No visitors counted yet']
  }
  return popup.others.slice(0, 4).map((other) => ({
    place,
    lever: 'offer',
    goal: 'signups',
    a: popup.offer,
    b: other.label,
    weeks: null,
    offer: other.id
  }))
}

/** A campaign to fewer people than this cannot answer anything. */
const minCampaign = 2 * flowMinPeople
/** The next campaign, from what the last ones did. */
export function emailOptions(
  {
    study,
    recipients,
    clicks,
    orders
  }: {
    study: Study
    /** The middle one of the last campaigns. */
    recipients: number
    clicks: number
    orders: number
  },
  codes: readonly DiscountCode[] | null,
  sample = false
): PlaceOption[] {
  if (recipients < minCampaign || clicks < flowMinGoals) return []
  const { offers, currency } = study
  const place: Place = {
    source: 'email',
    id: '',
    name: 'your next campaign',
    facts: [
      `Your campaigns: usually ${count(recipients)} people, ${count(clicks)} clicks, ${count(orders)} orders`,
      ...(offers
        ? [
            `With an offer: ${cash(offers.withOffer, currency)} per person. Without: ${cash(offers.without, currency)}`
          ]
        : [])
    ],
    detail: study.best.map((e) => `One of the best: “${e.subject}”`),
    ...(sample ? { sample: true } : {})
  }
  const goal: AbGoal = orders >= flowMinGoals ? 'orders' : 'clicks'
  const smallest = [...(codes ?? [])].sort((a, b) => a.percent - b.percent)[0]
  return [
    ...(smallest && goal === 'orders'
      ? [
          {
            place,
            lever: 'offer' as const,
            goal,
            a: 'No discount',
            b: offerWords(smallest),
            weeks: null,
            code: smallest.code
          }
        ]
      : []),
    {
      place,
      lever: 'letter',
      goal,
      a: 'A designed email',
      b: 'A short plain letter from a person, without pictures',
      weeks: null
    }
  ]
}

/** A flow GROS built that is not in Klaviyo: GROS makes the test itself. */
export function draftOptions({ flow, offers }: Choice): PlaceOption[] {
  const place: Place = {
    source: 'draft',
    id: flow.id,
    name: flow.name,
    facts: ['Not live yet, so it has no numbers']
  }
  return offers.slice(0, 3).map((change) => ({
    place,
    lever: 'offer',
    goal: 'orders',
    a: offerWords(change.from),
    b: offerWords(change.to),
    weeks: null,
    code: change.to.code,
    change
  }))
}

const split = (b: string) => [
  'Open the flow in Klaviyo and add a Split at its start.',
  'In Path #1, choose Random sample and set it to 50%.',
  `Put the same steps on both paths. On one path, change only this: ${b}.`,
  `Set the messages on both paths to Live. Wait for ${flowMinPeople} people on each path and two full weeks.`
]
/** How the owner sets up a test GROS cannot make itself. */
export function stepsFor(
  source: Source,
  lever: Lever,
  goal: AbGoal,
  b: string
): string[] {
  const change = b.replace(/[.\s]+$/, '')
  const by = goal === 'orders' ? 'Placed order rate' : 'Click rate'
  if (source === 'email')
    return [
      'Open your next campaign in Klaviyo and click Create A/B test.',
      `Choose Test content. In the second version, change only this: ${change}.`,
      `Choose ${by} to pick the winner, and send it to everyone at once.`
    ]
  if (source !== 'flow') return []
  return lever === 'letter' || lever === 'opening'
    ? [
        'Open the flow in Klaviyo, click the email, then Create A/B test.',
        `In the second version, change only this: ${change}.`,
        `Publish the test. Compare the ${goal}, after ${flowMinPeople} people got each version and two full weeks.`
      ]
    : split(change)
}
