import {
  addDays,
  leadDays,
  type DatedTouchpoint,
  type Playbook,
  type Touchpoint
} from './playbooks'
import { localDateTime } from '@/lib/local-time'
import type { SendQuestion } from './send-brief'

/**
 * CAMP-SEQ-CHAT-001: what GROS asks before it sets up a sequence. The kind of
 * sequence is already chosen, so only what that one needs is asked, in words
 * that fit it. Adding a sequence to the library works without an entry here.
 */
export type SequenceAsk = {
  name: string
  /** How many messages go out. */
  count: number
  /** Days from the main day to the last message: a code must live that long. */
  lastDay: number
  /** What the date is: "Restock day". */
  anchor: string
  questions: SendQuestion[]
  text: { products: string; offer: string; date: string }
  /** Asked when `offer` is null too: the deal itself, without a code. */
  message: { label: string; required: boolean }
  /** A discount sequence without a code: he says what the deal is. */
  deal: boolean
  /** What a required answer is about, so the writer never sees it alone. */
  brief?: string
}

const products: Record<string, string> = {
  'product-drop': 'What’s launching?',
  'collection-launch': 'Which products are in the collection?',
  preorder: 'What can they pre-order?',
  'limited-edition': 'What’s the limited edition?',
  'collab-launch': 'What did you make together?',
  'new-variant': 'Which product is new?',
  'bundle-launch': 'Which bundle is it?',
  restock: 'What’s back?',
  'low-stock': 'What’s almost sold out?',
  'price-drop': 'What got cheaper?',
  discontinued: 'What’s leaving for good?',
  'gift-with-purchase': 'Which products come with the gift?',
  'how-to-series': 'Which product should it teach?'
}
/** What only he can know, so GROS never has to guess it. */
const mustSay: Record<string, { asks: string; brief: string }> = {
  preorder: {
    asks: 'When will the pre-orders ship?',
    brief: 'Pre-orders ship'
  },
  'collab-launch': { asks: 'Who did you make it with?', brief: 'Made with' },
  'price-drop': {
    asks: 'What was the price, and what is it now?',
    brief: 'The price'
  },
  'buy-more-save-more': {
    asks: 'What do they save when they buy more?',
    brief: 'What they save'
  },
  'free-shipping': {
    asks: 'Which orders ship free, and until when?',
    brief: 'Free shipping'
  },
  'gift-with-purchase': {
    asks: 'What is the gift, and how do they get it?',
    brief: 'The gift'
  },
  'founder-story': {
    asks: 'What’s your story, in two or three sentences?',
    brief: 'The story'
  },
  giveaway: {
    asks: 'What can they win, and how do they enter?',
    brief: 'The prize and how to enter'
  },
  'give-back': {
    asks: 'Who do you give to, and how much?',
    brief: 'Who we give to'
  },
  referral: {
    asks: 'What do they get when a friend buys?',
    brief: 'What they get when a friend buys'
  }
}
/** Sequences outside "Sales and offers" where a code can be part of it. */
const mayHaveCode = new Set(['win-back', 'vip-thanks', 'bundle-launch'])
/** These run without a discount: that is their point. */
const noCode = new Set(['free-shipping', 'gift-with-purchase'])

const small = (words: string) =>
  /^[A-Z]{2}/.test(words) ? words : words[0]!.toLowerCase() + words.slice(1)

const isHoliday = (anchor: string) =>
  /^(Black Friday|Valentine’s Day|Mother’s Day|Father’s Day|New Year’s Day)$/.test(
    anchor
  )
function dateText(anchor: string) {
  if (anchor === 'First email') return 'When should the first email go out?'
  if (anchor === 'Send day') return 'When should it go out?'
  if (anchor === 'Birthday') return 'When is your brand’s birthday?'
  if (isHoliday(anchor))
    return `Is this the right day for ${anchor}, and what time should emails go out?`
  const event = /^(.+) (start|open)s$/.exec(anchor)
  return event
    ? `When does the ${small(event[1]!)} ${event[2]}?`
    : `When is ${small(anchor)}?`
}

export function sequenceAsk(
  playbook: Playbook,
  live: { day: number; channel: string }[]
): SequenceAsk {
  const { id, category, anchor } = playbook
  const code =
    mayHaveCode.has(id) ||
    ((category === 'offer' || category === 'moment') && !noCode.has(id))
  const deal = category === 'offer' && code && !mustSay[id]
  return {
    name: playbook.name,
    count: live.length,
    lastDay: Math.max(0, ...live.map(({ day }) => day)),
    anchor,
    questions: [
      // A plan of texts only shows no product.
      ...(live.some(({ channel }) => channel !== 'sms')
        ? (['products'] as const)
        : []),
      ...(code ? (['offer'] as const) : []),
      'message',
      'audience',
      'date'
    ],
    text: {
      products:
        products[id] ??
        (category === 'offer'
          ? 'What’s on sale?'
          : 'Which products should it show?'),
      offer: 'Is there a code?',
      date: dateText(anchor)
    },
    message: mustSay[id]
      ? { label: mustSay[id].asks, required: true }
      : { label: 'Anything customers must know? (optional)', required: false },
    deal,
    ...(mustSay[id] ? { brief: mustSay[id].brief } : {})
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** The nth weekday (0 is Sunday) of a month, as a date. */
function nth(year: number, month: number, weekday: number, n: number) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  return `${year}-${pad(month)}-${pad(1 + ((weekday - first + 7) % 7) + (n - 1) * 7)}`
}
/** A holiday brings its own day (US dates); he can still change it. */
export function holidayDay(playbook: Playbook, today: string) {
  const on = (year: number) =>
    ({
      'Black Friday': nth(year, 11, 4, 4).replace(/\d\d$/, (day) =>
        pad(Number(day) + 1)
      ),
      'Valentine’s Day': `${year}-02-14`,
      'Mother’s Day': nth(year, 5, 0, 2),
      'Father’s Day': nth(year, 6, 0, 3),
      'New Year’s Day': `${year}-01-01`
    })[playbook.anchor]
  const year = Number(today.slice(0, 4))
  const day = on(year)
  return day && day < today ? on(year + 1) : day
}
/**
 * The day the card starts on: the holiday, or as soon as every message fits,
 * none of them on a day he is closed.
 */
export function firstDay(
  playbook: Playbook,
  opened: string,
  today: string,
  closed?: readonly { from: string; to: string }[] | null
) {
  const holiday = holidayDay(playbook, today)
  if (holiday) return holiday
  const ready = addDays(today, leadDays(playbook))
  return openDay(opened > ready ? opened : ready, playbook.touchpoints, closed)
}
/** The first day from here on with no message on a day he is closed. */
function openDay(
  first: string,
  touchpoints: Touchpoint[],
  closed?: readonly { from: string; to: string }[] | null
) {
  const shut = (anchor: string) =>
    touchpoints.some((tp) => {
      const date = addDays(anchor, tp.day)
      return closed?.some((c) => c.from <= date && date <= c.to)
    })
  for (let i = 0; i < 200; i++)
    if (!shut(addDays(first, i))) return addDays(first, i)
  return first
}
/**
 * The first day a message can still go out: tomorrow once the send time has
 * passed today. A draft needs 15 minutes, as in the setup.
 */
export function sendableFrom(
  today: string,
  time: string,
  timezone: string | undefined,
  now = Date.now()
) {
  if (!timezone) return today
  const at = (ms: number) => localDateTime(new Date(ms).toISOString(), timezone)
  return at(now).slice(0, 10) === today &&
    at(now + 15 * 60_000) >= `${today}T${time}`
    ? addDays(today, 1)
    : today
}

const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })
/** These days are what they are: GROS never suggests another one. */
const fixedDay = new Set(['Birthday', 'Last shipping day', 'Event starts'])
/** The first day that fits every message, or the holiday if he missed it. */
function laterDay(
  playbook: Playbook,
  all: DatedTouchpoint[],
  anchor: string,
  from: string,
  closed?: readonly { from: string; to: string }[] | null
) {
  if (fixedDay.has(playbook.anchor)) return null
  const first = addDays(from, leadDays({ touchpoints: all }))
  const holiday = holidayDay(playbook, from)
  if (!holiday) return openDay(first, all, closed)
  return holiday !== anchor && holiday >= first ? holiday : null
}
/** Said in plain words, "remove them" needs no AI. */
export const saysRemove = (words: string) =>
  /^((yes|ok|okay|please|just)[,\s]+)*(remove|skip|delete)(\s+(it|them|these|those|this|the|all|late|too|that|are|\d+|one|ones|messages?|emails?|please))*[.!\s]*$/i.test(
    words.trim()
  )

/**
 * CAMP-SEQ-CHAT-002: his day comes too soon for some messages. GROS says so in
 * the chat, names them, and asks: change the date, or remove them.
 */
export function tooSoon(
  playbook: Playbook,
  plan: DatedTouchpoint[],
  anchor: string,
  from: string,
  closed?: readonly { from: string; to: string }[] | null
) {
  // A resend to non-openers is made in Klaviyo later: never skipped here.
  const all = plan.filter((tp) => !tp.needsNonOpeners)
  const late = all.filter((tp) => tp.past)
  if (!late.length) return null
  const names = late.map((tp) => `“${tp.title}”`)
  const listed =
    names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : names[0]!
  const left = all.length - late.length
  const later = laterDay(playbook, all, anchor, from, closed)
  const main = small(playbook.anchor)
  return {
    key: [playbook.id, anchor, ...late.map((tp) => plan.indexOf(tp))].join(':'),
    text: [
      `${longDay(anchor)} is too soon for ${
        left ? `${late.length} of the ${all.length} messages` : 'every message'
      }. The time to send ${listed} has already passed.`,
      // He decides: another day, or without them (owner, 30 December 2026).
      later && left
        ? `Do you want to change the date, or remove ${late.length === 1 ? 'it' : 'them'}? With ${main} on ${longDay(later)}, ${all.length === 1 ? 'it' : 'all of them'} can go out.`
        : later
          ? `Do you want to change the date to ${longDay(later)}?`
          : left
            ? `Shall I remove ${late.length === 1 ? 'it' : 'them'}?`
            : 'Press Change to choose another day.'
    ].join(' '),
    later: later
      ? {
          date: later,
          label: `Change to ${longDay(later)}`,
          done: `Done, ${main} is now ${longDay(later)}. Every message can go out.`
        }
      : null,
    keep: left
      ? {
          label: `Remove ${late.length === 1 ? 'this message' : `these ${late.length} messages`}`,
          done: `Done, I removed ${late.length === 1 ? 'it' : 'them'}. The rest goes out, with ${main} on ${longDay(anchor)}.`
        }
      : null
  }
}

/** What the writer reads: his words, with what they answer. */
export function setupBrief(
  ask: SequenceAsk,
  message: string,
  offer: string | null | undefined,
  products: string
) {
  const words = message.trim()
  const about = ask.brief ?? (ask.deal && !offer ? 'The deal' : '')
  return (
    words
      ? `${about ? `${about}: ` : ''}${words}`
      : [ask.name, products].filter(Boolean).join(': ')
  ).slice(0, 300)
}
