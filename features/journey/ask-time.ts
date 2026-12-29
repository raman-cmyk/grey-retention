import type { SignalKey } from './map'
import { recipes, type FlowKind } from './recipes'
import { goesOut, messageName, minutesOf, type Timed } from './times'

/**
 * FLOW-117: what the owner asks for in the chat of a message. A time, or a
 * message to take out, GROS does at once; everything else is for their own
 * Claude. Only a sentence GROS understands from its first word to its last
 * is a request about time: "say that delivery takes 2 days" never is.
 */
export type Asked =
  /** About the words or the look: for the owner's Claude. */
  | { do: 'claude' }
  /** Not clear enough to do: what to say instead. */
  | { do: 'say'; words: string }
  | { do: 'time'; position: number; minutes: number }
  | { do: 'remove'; position: number }

const claude: Asked = { do: 'claude' }
const say = (words: string): Asked => ({ do: 'say', words })

const ordinals = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']
const numbers: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fourteen: 14,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  sixty: 60,
  ninety: 90
}
const units: [RegExp, number][] = [
  [/^min/, 1],
  [/^h/, 60],
  [/^d/, 24 * 60],
  [/^w/, 7 * 24 * 60],
  [/^mo/, 30 * 24 * 60]
]
const amount = `(?:\\d{1,4}(?:\\.\\d{1,2})?|${Object.keys(numbers).join('|')})`
const unit = '(?:minutes?|mins?|hours?|hrs?|h|days?|weeks?|months?)'
const lengthOf = `${amount}[ -]?${unit}(?:(?: and)? ${amount} ${unit})?`

const noun = '(?:email|text|message)'
const target = [
  `(?:this|that) ${noun}`,
  `(?:the )?(?:${ordinals.join('|')}|[1-6](?:st|nd|rd|th)|last|final) ${noun}`,
  `(?:the )?${noun} (?:number |no |#)?(?:[1-6]|one|two|three|four|five|six)(?![ -]?${unit}\\b)`,
  `the ${noun}`,
  'it',
  'this'
].join('|')
const itStarts =
  /^(?:the |this )?(?:(?:flow(?:'s)? )?(?:start|beginning|trigger)|(?:it|flow|they) (?:starts?|begins?|enters?|started|entered)(?: (?:it|the flow|this flow))?)$/
/** What starts a flow, as an owner says it; the first that fits is meant. */
const events: [SignalKey | 'list', RegExp][] = [
  ['subFailed', /fail/],
  ['subCancelled', /cancel/],
  ['subSkipped', /\b(?:skip|pause)/],
  // Before the box and the order: "they receive their order" is no order.
  ['delivered', /deliver|arriv|receiv|\b(?:gets?|got)\b/],
  ['subUpcoming', /\bbox\b|upcoming/],
  ['shipped', /\bship/],
  ['backInStock', /stock|sold.out/],
  ['cart', /\bcart\b/],
  ['checkout', /check ?out/],
  ['viewed', /\b(?:view|look|brows)/],
  ['active', /\bvisit/],
  ['subStarted', /subscription/],
  ['order', /\b(?:order|purchase|buy|bought)/],
  ['list', /\b(?:join|sign|subscribe|list\b)/]
]
/** Whether these words mean the start of this very flow. */
function isStart(words: string, kind: FlowKind) {
  if (itStarts.test(words)) return true
  // "The order email" is a message, or nothing GROS knows.
  if (new RegExp(noun).test(words)) return false
  // The end of something never starts a flow.
  if (/\b(?:end|finish|complet|expir|renew)/.test(words)) return false
  const { starts, startWords } = recipes[kind]
  const event = events.find(([, said]) => said.test(words))?.[0]
  const which = ordinals.find((o) => words.includes(o))
  return event === (starts ?? 'list') && (!which || startWords.includes(which))
}

const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`)
const timeOf = new RegExp(
  `^(?:only |to |at |in |for |back |another |go out |be sent |out )*(?:after |by )?(${lengthOf})(?: (later|earlier|sooner|after|before)(?: (.+))?)?$`
)
const dayOf = /^(?:to |on |at |out on |go out on )?day (\d{1,3})$/
const atOnce =
  /^(?:to |go out |be sent |out )*(?:right away|immediately|straight away|at once|instantly)$/
const soonWords =
  /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mornings?|afternoons?|evenings?|nights?|noon|midnight|weekends?|\d{1,2}(?::\d\d)? ?(?:am|pm)|o'clock|today|tonight|tomorrow|now|later|earlier|sooner|(?:next|a|the) (?:day|week|month|hour))\b/

const howToSay = (example: string) =>
  `GROS sets how long after the start a message goes out, not a weekday or an hour of the day. Say it like this: “${example}”.`
const unsure = (example: string) =>
  `To change when a message goes out, say how long after the start of the flow. For example: “${example}”.`
/** Surely about when something is sent, also when GROS cannot follow it. */
const aboutTime = new RegExp(
  `^(?:(?:wait|hold|delay|postpone)\\b.*\\b${lengthOf}\\b|(?:send|schedule|reschedule|move|don't send|do not send)\\b.* (?:after|in|within|for|by|another|every|forward|ahead|up) ${lengthOf}$|(?:send|schedule|reschedule|move)\\b.*\\b${lengthOf} (?:later|earlier|sooner|after|before)\\b|${lengthOf}(?: (?:later|earlier|sooner|(?:after|before) .+))?$)`
)
const aboutWords = /\b(?:say|says|saying|mention|tell|write|words?|read)\b/
const halves = new RegExp(
  `\\b(${amount}) (?:(${unit}) and a half|and a half (${unit}))\\b`,
  'g'
)

function tidy(words: string) {
  let text = words
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    // The example copied with its quotes; other quotes are words to keep.
    .replace(/^\s*"([^"]*)"\s*$/, '$1')
    .replace(/\be-?mails?\b/g, (m) => (m.endsWith('s') ? 'emails' : 'email'))
    .replace(/\b(?:text message|sms(?: message)?)\b/g, 'text')
    .replace(/\bmsg\b/g, 'message')
    .replace(/\b(?:half an|a half|half) hour\b/g, '30 minutes')
    .replace(/\bhalf a day\b/g, '12 hours')
    .replace(/\ba couple of\b/g, '2')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[ \t]+/g, ' ')
    .replace(
      halves,
      (_, n: string, u?: string, v?: string) =>
        `${(numbers[n] ?? Number(n)) + 0.5} ${u ?? v}`
    )
    .trim()
  for (let was = ''; was !== text;) {
    was = text
    text = text
      .replace(
        /^(?:please|can you|could you|can we|can i|i want to|i want you to|i would like to|i'd like to|let's|gros|hi|hey|ok|okay|just)[ ,]+/,
        ''
      )
      .replace(/(?:[ ,]+(?:please|thanks|thank you|instead))$/, '')
      .replace(/[\s.!?]+$/, '')
  }
  return text
}

function minutesIn(length: string) {
  let total = 0
  for (const [, n, u] of length.matchAll(
    new RegExp(`(${amount})[ -]?(${unit})`, 'g')
  )) {
    const each = units.find(([p]) => p.test(u!))
    total += (numbers[n!] ?? Number(n)) * (each?.[1] ?? 0)
  }
  return Math.round(total)
}

type Message = Timed
/** The message these words mean. Null: they can be about its words. */
function meant(
  words: string,
  messages: Message[],
  open: Message
): Message | string | null {
  const textThere = messages.some((m) => m.channel === 'text')
  const kind = words.match(/email|text|message/)?.[0]
  const pool = messages.filter(
    (m) => !kind || kind === 'message' || (m.channel ?? 'email') === kind
  )
  if (/^(?:it|this)$/.test(words)) return open
  if (/^(?:this|that) /.test(words)) return pool.includes(open) ? open : null
  const named =
    words.match(
      /(?:number |no |#| )([1-6]|one|two|three|four|five|six)$/
    )?.[1] ?? words.match(/\b([1-6])(?:st|nd|rd|th)\b/)?.[1]
  const place =
    ordinals.findIndex((o) => words.includes(o)) + 1 ||
    (named ? (numbers[named] ?? Number(named)) : 0)
  if (place || /\b(?:last|final)\b/.test(words)) {
    // Without texts in the flow, "the last text" is a part of the email.
    if (!pool.length) return null
    const found = place ? pool[place - 1] : pool.at(-1)
    return (
      found ??
      `This flow has ${pool.length} ${kind}${pool.length === 1 ? '' : 's'}, so there is no ${kind} ${place}.`
    )
  }
  // "The email", "the text".
  if (pool.includes(open)) return open
  if (kind === 'text' && textThere)
    return `This flow also has a text message. To mean that one, say “${messageName(pool[0]!, messages).toLowerCase()}”. To change words in this email, say which words.`
  return pool.length === 1 && kind === 'email' ? pool[0]! : null
}

/** One whole sentence as a request about time, or null when it is not one. */
function understood(
  text: string,
  kind: FlowKind,
  messages: Message[],
  open: Message,
  question: boolean
): Asked | null {
  const example = `send ${messageName(open, messages).toLowerCase()} after 2 days`
  const ofFlow = '(?: (?:from|out of|of) (?:this|the|my|our) flow)?'
  const out =
    text.match(
      new RegExp(
        `^(?:remove|delete|drop|skip|take out|get rid of|leave out|stop sending|don't send|do not send) (${target})${ofFlow}$`
      )
    ) ?? text.match(new RegExp(`^(?:take|leave) (${target}) out${ofFlow}$`))
  if (out) {
    const open_ = messageName(open, messages).toLowerCase()
    if (/^(?:it|this)$/.test(out[1]!))
      return say(
        `To take this message out of the flow, say “remove ${open_}”. To change something in it, say what to remove.`
      )
    const found = meant(out[1]!, messages, open)
    if (found === null) return null
    return typeof found === 'string'
      ? say(found)
      : { do: 'remove', position: found.position }
  }

  const strong = '(?:send|schedule|reschedule|delay|postpone)'
  const made =
    text.match(
      new RegExp(
        `^(${strong}|move|push|set|change|make|put) (?:back )?(${target})(?: (.+))?$`
      )
    ) ??
    text.match(
      new RegExp(
        `^()(?:(?:i want|i need|i would like|i'd like|have|let) )?(${target}) (?:(?:should|must|has to|needs to|can|to) )?(?:go|goes|be sent|is sent)(?: out)? (.+)$`
      )
    )
  const alone = text.match(/^(?:send )?(after .+)$/)
  if (!made && !alone) return null
  const verb = made ? made[1]! : 'send'
  const it = made ? made[2]! : 'it'
  const when = (made ? made[3] : alone![1]) ?? ''
  const clear = new RegExp(`^${strong}$`).test(verb) && !!made

  const length = when.match(timeOf)
  const onDay = when.match(dayOf)
  const now = atOnce.test(when)
  if (!length && !onDay && !now)
    return (clear && (soonWords.test(when) || (!when && verb !== 'send'))) ||
      (new RegExp(noun).test(it) &&
        /^(?:go out )?(?:later|earlier|sooner)$/.test(when))
      ? say(howToSay(example))
      : null
  const [, , way, than] = length ?? []
  // "Change it to 2 days" can be about the words of the email.
  if (
    /^(?:set|change|make|put)$/.test(verb) &&
    /^(?:it|this|(?:this|that|the) (?:text|message))$/.test(it) &&
    length &&
    !way &&
    !/^(?:only )?(?:after|back|by|go out|be sent) /.test(when)
  )
    return null
  const found = meant(it, messages, open)
  if (found === null) return null
  if (typeof found === 'string') return say(found)
  const at = (minutes: number): Asked =>
    minutes < 0
      ? say(
          `${messageName(found, messages)} goes out ${goesOut(minutesOf(found))} now, so it cannot go out that much earlier.`
        )
      : { do: 'time', position: found.position, minutes }
  // "It goes out after 2 days?" asks, and does not ask for a change.
  if (made && !verb && question) return say(unsure(example))
  if (now) return at(0)
  if (onDay) return at(Number(onDay[1]) * 24 * 60)
  const minutes = minutesIn(length![1]!)
  if (way === 'later' || way === 'earlier' || way === 'sooner')
    return than
      ? null
      : at(minutesOf(found) + (way === 'later' ? minutes : -minutes))
  if (way) {
    if (!than) return way === 'after' ? at(minutes) : null
    if (way === 'after' && isStart(than, kind)) return at(minutes)
    const before = messages[messages.indexOf(found) - 1]
    // "The first" of a flow of emails is an email.
    const one = messages.some((m) => m.channel)
      ? than
      : than.replace(/^(the [a-z0-9]+)(?: one)?$/, '$1 email')
    const other = /^the (?:previous|one before|message before)/.test(than)
      ? (before ?? null)
      : whole(target).test(one) && !/^(?:it|this)/.test(one)
        ? meant(one, messages, open)
        : null
    if (typeof other === 'string') return say(other)
    if (!other || other === found)
      return say(
        `${unsure(example)} This flow starts when ${recipes[kind].startWords}.`
      )
    return at(minutesOf(other) + (way === 'after' ? minutes : -minutes))
  }
  // "Delay it by 2 days", "move it back 2 days": later than now. "Delay it
  // to 2 days", "move it back to 2 days" are not.
  const more = /\banother /.test(when)
  const back = /^(?:move|push|set|put) back /.test(text) || /^back /.test(when)
  if (!more && /^(?:back |go out |out )*(?:to|after|at|in|only) /.test(when))
    return at(minutes)
  if (
    more ||
    back ||
    /\bby /.test(when) ||
    /^(?:delay|postpone|push)$/.test(verb)
  )
    return verb === 'send' || !verb
      ? say(unsure(example))
      : at(minutesOf(found) + minutes)
  // "Move it 2 days": to day 2, or 2 days later?
  return verb === 'move' ? say(unsure(example)) : at(minutes)
}

/** `open` is the place of the message the owner looks at. */
export function askedFor(
  words: string,
  kind: FlowKind,
  messages: Message[],
  open: number
): Asked {
  const here = messages.find((m) => m.position === open)
  if (!here) return claude
  const text = tidy(words)
  const question = /\?\s*$/.test(words)
  const read = (part: string) =>
    understood(part, kind, messages, here, question)
  const one = /\n/.test(text) ? null : read(text)
  if (one) return one
  // A time hidden in a longer request would be lost: Claude cannot set it.
  const parts = text
    .split(/\s*(?:[;\n]|[.,](?!\d)|\b(?:and|then|but|also)\b)\s*/)
    .filter(Boolean)
  const timed =
    parts.length > 1 &&
    parts.some((part) => {
      if (/^after /.test(part)) return false
      const asked = read(tidy(part))
      return asked?.do === 'time' || asked?.do === 'remove'
    })
  if (timed)
    return say(
      'GROS changes when a message goes out, and your Claude changes what it says. Ask for them one at a time.'
    )
  return aboutTime.test(text) && !aboutWords.test(text)
    ? say(
        unsure(`send ${messageName(here, messages).toLowerCase()} after 2 days`)
      )
    : claude
}
