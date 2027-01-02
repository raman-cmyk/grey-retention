import type { RuleOffer } from '@/features/brand-rules/words'
import type { SetupInput } from './setup-contract'
import type { AskAbout, HeardEmail } from './contracts'
import type { StoreCodes } from '@/features/shopify/make-code'
import type { Letter } from '@/features/letter/letter'
import { addDays } from './playbooks'
import { wrotePercent } from '@/features/gros/code-offer'
import { parseCode, parseExpiry } from '@/features/offers/fields'
import type { SequenceAsk } from './sequence-questions'
import { referenceBrief, type SetupProduct } from './setup-defaults'

/**
 * CAMP-NEXT-001: what an idea GROS suggests is about, for its name and its
 * designs. GROS-ASK-004: the owner is never asked for a kind of email. He says
 * what he wants, and GROS works out what that email needs.
 */
export const sendTopics = [
  { id: 'sale', label: 'A sale', products: 'What’s on sale?' },
  { id: 'new', label: 'New product', products: 'What’s new?' },
  { id: 'stock', label: 'Back in stock', products: 'What’s back?' },
  {
    id: 'holiday',
    label: 'Holiday message',
    products: 'Which products should it show?'
  },
  { id: 'other', label: 'Email', products: 'Which products should it show?' }
] as const
export type SendTopic = (typeof sendTopics)[number]['id']

/** One thing GROS still wants to know for this email, in his own words. */
export type OpenAsk = {
  about: AskAbout
  question: string
  /** Quick answers to a `detail` question. He can always type another. */
  options: string[]
  /** He must answer it, whatever GROS plans next: his change, or a lost code. */
  must?: true
}

/** What the card "Make a new code" starts with; empty is for him to fill. */
export type NewCodeStart = { code: string; percent: string; expires: string }

export type SendAnswers = {
  /** Only an idea GROS suggested has one. */
  topic: SendTopic | null
  /** GROS-ASK-004: what GROS still asks for this email, in its order. */
  plan: OpenAsk[]
  /** Every `detail` GROS asked or he skipped: none is asked twice. */
  asked: string[]
  /** Words that emails like this one have in their subject. */
  designWords: string[]
  productIds: string[]
  /** undefined: not answered yet. null: no discount code. */
  offer: string | null | undefined
  /** OFFER-CODES-001: a new code he asked for, as the card starts with it. */
  newCode?: NewCodeStart
  audience: string
  message: string
  /** null: the day he opened the window on. */
  date: string | null
  time: string
  channel: 'email_design' | 'email_text'
  /** CAMP-NEXT-001: an idea GROS suggested brings its own name. */
  title?: string
  /** The group the idea is for, which is not a Klaviyo segment yet. */
  who?: string
  /** Confirmed rules of the actual segment made for this email. */
  audienceRules?: { who: string[]; not: string[] }
  /** GROS-ASK-003: the written text email he is reading. */
  letter?: Letter
  /** The day it is about: Pick a design opens on that day's designs. */
  holiday?: { name: string; date: string }
  /** CAMP-SEQ-CHAT-001: these are answers for a sequence, not for one email. */
  sequence?: SequenceAsk
}
export const noAnswers: SendAnswers = {
  topic: null,
  plan: [],
  asked: [],
  designWords: [],
  productIds: [],
  offer: undefined,
  audience: '',
  message: '',
  date: null,
  time: '10:00',
  channel: 'email_design'
}
/** Long enough for an event: what, where, when and a link. */
export const messageLimit = 600
/** The words of a sequence sit in every one of its messages. */
const sequenceMessageLimit = 280
export const messageRoom = ({ sequence }: Pick<SendAnswers, 'sequence'>) =>
  sequence ? sequenceMessageLimit : messageLimit
/** GROS asks what it needs, never without end. */
const mostDetails = 4

/** He tells GROS what he wants: no idea of GROS, and no sequence. */
const isOwn = ({ topic, sequence }: Pick<SendAnswers, 'topic' | 'sequence'>) =>
  !topic && !sequence

/** A text email, without a design. */
export const asText = (answers: SendAnswers): SendAnswers => ({
  ...answers,
  channel: 'email_text'
})
/** GROS-ASK-005: it is about no product, text or designed: none is asked for. */
export const withoutProducts = (answers: SendAnswers): SendAnswers => ({
  ...answers,
  productIds: [],
  plan: answers.plan.filter(({ about }) => about !== 'products')
})

/**
 * GROS-ASK-004: GROS could not answer, or he does not want to wait. His words
 * are what the email says, and he chooses the rest on the cards.
 */
export const byHand = (answers: SendAnswers, words: string): SendAnswers => ({
  ...answers,
  message: words.trim().slice(0, messageLimit),
  plan: (['products', 'offer', 'audience', 'date'] as const).map(defaultAsk)
})

export const topicOf = (answers: Pick<SendAnswers, 'topic'>) =>
  sendTopics.find(({ id }) => id === answers.topic)

/** The question about the words, and whether GROS can go on without them. */
export function messageQuestion({ topic, offer, sequence }: SendAnswers) {
  if (sequence)
    return sequence.deal && offer === null
      ? { label: 'What is the deal?', required: true }
      : sequence.message
  if (topic === 'sale' && offer === null)
    return { label: 'What is the deal?', required: true }
  if (topic === 'holiday')
    return { label: 'Which holiday, and what should it say?', required: true }
  if (!topic || topic === 'other')
    return { label: 'What should it say?', required: true }
  return { label: 'Anything it must say? (optional)', required: false }
}

/** The cards, in the order of an idea or a sequence. */
export const sendQuestions = [
  'topic',
  'products',
  'offer',
  'message',
  'audience',
  'date'
] as const
/** `detail`: a question only this email needs, answered in his own words. */
export type SendQuestion = (typeof sendQuestions)[number] | 'detail'

const defaultText: Record<AskAbout, string> = {
  products: 'Which products should it show?',
  offer: 'Do you want to give a discount?',
  audience: 'Who gets it?',
  date: 'When should it go out?',
  detail: 'What should I know about it?'
}
function defaultAsk(about: AskAbout): OpenAsk {
  return { about, question: defaultText[about], options: [] }
}
const planned = (answers: SendAnswers, question: SendQuestion) =>
  answers.plan.find(({ about }) => about === question)
/** Asks about this too, when GROS did not plan it. */
const withAsk = (answers: SendAnswers, question: SendQuestion): SendAnswers =>
  !isOwn(answers) ||
  question === 'topic' ||
  question === 'message' ||
  question === 'detail'
    ? answers
    : {
        ...answers,
        plan: planned(answers, question)
          ? answers.plan.map((ask) =>
              ask.about === question ? { ...ask, must: true as const } : ask
            )
          : [...answers.plan, { ...defaultAsk(question), must: true as const }]
      }

/**
 * What this email needs, in order. An idea and a sequence have their own list.
 * For anything else GROS's questions come first, then only what no email can go
 * without: what it says and who gets it.
 */
function needed(answers: SendAnswers): SendQuestion[] {
  if (answers.sequence)
    return sendQuestions.filter((q) => answers.sequence!.questions.includes(q))
  const plan = answers.plan.map(({ about }) => about)
  if (answers.topic)
    return [...plan.filter((about) => about === 'detail'), ...sendQuestions]
  // Not clear yet what he wants: only what GROS asks about that.
  if (!isAnswered('topic', answers)) return [...plan, 'topic']
  const list: SendQuestion[] = [
    ...new Set<SendQuestion>(['topic', ...plan, 'message', 'audience'])
  ]
  // GROS is making that segment: he answers the others meanwhile.
  return answers.who && !answers.audience
    ? [...list.filter((q) => q !== 'audience'), 'audience']
    : list
}

/**
 * The chat, in order: his confirmed answers and what was typed. `heard`: GROS
 * took it from his words, so it is no question he was asked.
 */
export type SendLine =
  | {
      answer: SendQuestion
      heard?: true
      /** The question as GROS asked it. */
      asked?: string
    }
  | {
      from: 'you' | 'gros'
      text: string
      /** A press, not words that could be his email. */
      quick?: true
      /** BRAND-RULES-001: a hard rule GROS offers with these words. */
      rule?: RuleOffer
    }

export function questionText(question: SendQuestion, answers: SendAnswers) {
  const own = isOwn(answers)
    ? (planned(answers, question)?.question ??
      (question === 'topic' || question === 'message'
        ? undefined
        : defaultText[question]))
    : undefined
  if (question === 'audience' && answers.who && !answers.audience)
    return `No segment matches “${answers.who}” yet. Shall I make it?`
  return {
    topic: 'What do you want to send?',
    products:
      own ??
      answers.sequence?.text.products ??
      topicOf(answers)?.products ??
      'Which products?',
    // He asked for a new code: never whether he wants one.
    offer: answers.newCode
      ? 'Is this new code right?'
      : (own ?? answers.sequence?.text.offer ?? 'Which offer?'),
    message: messageQuestion(answers).label,
    audience: own ?? 'Who gets it?',
    date: own ?? answers.sequence?.text.date ?? 'When should it go out?',
    detail: planned(answers, 'detail')?.question ?? defaultText.detail
  }[question]
}

/** SEG-DESCRIBE-002: he named a group himself, so GROS makes its segment. */
export const makingText = (who: string) => `Let me make a segment for “${who}”.`

/** Whether an answer is good enough to go on. */
export function isAnswered(question: SendQuestion, answers: SendAnswers) {
  switch (question) {
    case 'topic':
      return (
        !!answers.topic || !!answers.title?.trim() || !!answers.message.trim()
      )
    case 'products':
      return answers.productIds.length > 0
    case 'offer':
      return answers.offer !== undefined
    case 'message':
      return (
        !messageQuestion(answers).required || answers.message.trim().length > 1
      )
    case 'audience':
      // An idea's group has no segment yet: Check asks who gets it.
      return !!answers.audience || (!!answers.who && !answers.sequence)
    case 'date':
      return !!answers.date && !!answers.time
    // His answer goes to GROS, which then plans again.
    case 'detail':
      return false
  }
}

const inLog = (log: SendLine[], question: SendQuestion) =>
  log.some((line) => 'answer' in line && line.answer === question)

/** The next thing to ask. An answer counts once he confirmed it. */
export function nextQuestion(log: SendLine[], answers: SendAnswers) {
  return needed(answers).find(
    (question) => !isAnswered(question, answers) || !inLog(log, question)
  )
}

/** The chat with every answer in it, for a brief that is already complete. */
export function fullLog(log: SendLine[], answers: SendAnswers): SendLine[] {
  const missing = needed(answers).filter(
    (question) => question !== 'detail' && !inLog(log, question)
  )
  return [
    ...missing.map((answer) => ({
      answer,
      // He said it himself: it was no question.
      ...(answer === 'topic' && isOwn(answers) ? { heard: true as const } : {})
    })),
    ...log
  ]
}

/** The chat without answers this email no longer needs. */
export const neededLog = (log: SendLine[], answers: SendAnswers) =>
  log.filter(
    (line) =>
      !('answer' in line) ||
      (isOwn(answers)
        ? line.answer !== 'products' ||
          answers.productIds.length > 0 ||
          needed(answers).includes('products')
        : needed(answers).includes(line.answer))
  )

/** He answers a `detail` or skips it: it is never asked again. */
export const detailDone = (answers: SendAnswers): SendAnswers => {
  const first = planned(answers, 'detail')
  return first
    ? {
        ...answers,
        plan: answers.plan.filter((ask) => ask !== first),
        asked: [...answers.asked, first.question]
      }
    : answers
}

/** He wants to answer this again. */
export const askAgain = withAsk

/** Asks a question again. */
export const reopened = (log: SendLine[], question: SendQuestion) =>
  log.filter((line) => !('answer' in line && line.answer === question))
export const confirmed = (
  log: SendLine[],
  question: SendQuestion,
  heard = false,
  asked?: string
): SendLine[] => [
  ...reopened(log, question),
  {
    answer: question,
    ...(heard ? { heard: true as const } : {}),
    ...(asked ? { asked } : {})
  }
]

export type SendOptions = {
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number }[]
}
/**
 * OFFER-CODES-001: the new code as the card starts with it. GROS may propose
 * its name; the percent only counts when he wrote it himself. What he does not
 * mention now stays as he said it before.
 */
function newCodeStart(
  heard: NonNullable<HeardEmail['new_code']>,
  before: NewCodeStart | undefined,
  log: SendLine[],
  today: string
): NewCodeStart {
  const { percent, last_day: day } = heard
  const wrote =
    percent !== null &&
    Number.isInteger(percent) &&
    percent >= 1 &&
    percent <= 100 &&
    log.some(
      (line) =>
        'from' in line &&
        line.from === 'you' &&
        wrotePercent(percent, line.text)
    )
  return {
    code: parseCode(heard.code.replace(/\s+/g, '')) ?? before?.code ?? '',
    percent: wrote ? String(percent) : (before?.percent ?? ''),
    expires:
      day && parseExpiry(day) && day >= today ? day : (before?.expires ?? '')
  }
}

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

/** GROS's list, without what it asked before, one card a kind, and never long. */
function openAsks(
  asks: NonNullable<HeardEmail['ask']>,
  asked: string[]
): OpenAsk[] {
  const seen = [...asked]
  let details = mostDetails - asked.length
  return asks.flatMap(({ about, question: words, options }) => {
    const question = words.trim()
    const key = about === 'detail' ? question : about
    if (!question || seen.some((had) => same(had, key))) return []
    if (about === 'detail' && details-- <= 0) return []
    seen.push(key)
    return [{ about, question, options: (options ?? []).slice(0, 4) }]
  })
}

/**
 * What GROS understood from his words. What he said is answered: he is never
 * asked for it again (GROS-ASK-001), and every answer has Change. Only what
 * the store really has is taken over. A question to GROS states nothing, so
 * what it changes is asked again.
 */
export function applyHeard(
  before: SendAnswers,
  log: SendLine[],
  said: HeardEmail,
  options: SendOptions,
  today: string,
  /** False: he asked GROS something. */
  stated: boolean
) {
  // The kind of sequence is picked already, with its own name and questions.
  const heard: HeardEmail = before.sequence
    ? { ...said, title: null, format: null, ask: null, design_words: null }
    : said
  // He wants another email than the one on the cards: nothing of it stays.
  const fresh = !before.sequence && !!heard.new_email
  const answers: SendAnswers = fresh
    ? { ...noAnswers, date: before.date, time: before.time }
    : before
  const patch: Partial<SendAnswers> = {}
  if (heard.title?.trim()) patch.title = heard.title.trim()
  const words = heard.design_words?.map((w) => w.trim()).filter(Boolean)
  if (words?.length) patch.designWords = words
  const productIds = heard.products.flatMap(
    (name) => options.products.find((p) => same(p.title, name))?.id ?? []
  )
  if (productIds.length) patch.productIds = [...new Set(productIds)]
  if (heard.offer) {
    const offer = options.offers.find((o) => same(o.code, heard.offer!))
    if (offer) patch.offer = offer.code
    else if (same(heard.offer, 'none')) patch.offer = null
  }
  // A new code is made on its card, by his press: until then none is chosen.
  const newCode =
    heard.new_code && patch.offer === undefined
      ? newCodeStart(heard.new_code, answers.newCode, log, today)
      : undefined
  if (patch.offer !== undefined) patch.newCode = undefined
  if (newCode) {
    patch.newCode = newCode
    patch.offer = undefined
  }
  if (heard.message?.trim())
    patch.message = heard.message.trim().slice(0, messageRoom(answers))
  const audience = heard.audience
    ? options.audiences.find((a) => same(a.label, heard.audience!))
    : undefined
  if (audience) {
    patch.audience = audience.id
    if (audience.id !== answers.audience) patch.audienceRules = undefined
  } else if (heard.who?.trim()) {
    patch.who = heard.who.trim()
    patch.audience = ''
    patch.audienceRules = undefined
  }
  if (heard.date && heard.date >= today) patch.date = heard.date
  if (heard.time) patch.time = heard.time
  let next = keepIdea(answers, { ...answers, ...patch })
  // GROS decides how it reads best; he can change it on the card.
  if (heard.format === 'design') next.channel = 'email_design'
  if (heard.format === 'text') next = asText(next)
  // GROS's whole list each time. What he answered is never asked again.
  const told: Record<(typeof sendQuestions)[number], boolean> = {
    topic: !!patch.title || !!patch.message,
    products: patch.productIds !== undefined,
    offer: patch.offer !== undefined,
    message: patch.message !== undefined,
    audience: !!patch.audience,
    // A sequence's main day is a fact in its emails: a time alone never sets it.
    date:
      patch.date !== undefined ||
      (patch.time !== undefined && (!answers.sequence || inLog(log, 'date')))
  }
  const changed: SendQuestion[] = [
    ...(fresh || next.title !== answers.title ? (['topic'] as const) : []),
    ...([...next.productIds].sort().join() ===
    [...answers.productIds].sort().join()
      ? []
      : (['products'] as const)),
    ...(next.offer === answers.offer ? [] : (['offer'] as const)),
    ...(next.message === answers.message ? [] : (['message'] as const)),
    ...(next.audience === answers.audience && next.who === answers.who
      ? []
      : (['audience'] as const)),
    ...(next.date === answers.date && next.time === answers.time
      ? []
      : (['date'] as const))
  ]
  let lines = fresh
    ? log.filter((line) => !('answer' in line))
    : changed.reduce(reopened, log)
  // What it is for, he said himself, also inside a question.
  if (told.topic && !answers.sequence) lines = confirmed(lines, 'topic', true)
  // GROS-ASK-006: his first words say what the email is, also when they end in
  // a question ("... 25% off, can you make a code?").
  if (told.message && isOwn(answers) && !isAnswered('topic', answers))
    lines = confirmed(lines, 'message', true)
  if (stated)
    for (const question of sendQuestions)
      if (told[question] && isAnswered(question, next))
        lines = confirmed(lines, question, true)
  if (heard.ask) {
    // What he changed himself and did not confirm yet stays open.
    const kept = answers.plan.filter(
      ({ about, must }) => must && !inLog(lines, about)
    )
    next.plan = [
      ...kept,
      ...openAsks(heard.ask, next.asked).filter(
        ({ about }) => !kept.some((ask) => ask.about === about)
      )
    ]
  }
  // Changed inside a question to GROS: he confirms it on its card.
  for (const question of changed)
    if (!inLog(lines, question) && isAnswered(question, next))
      next = withAsk(next, question)
  if (newCode) {
    lines = reopened(lines, 'offer')
    next = withAsk(next, 'offer')
  }
  const restyled = next.channel !== before.channel
  next = freshLetter(before, next)
  return {
    answers: next,
    log: lines,
    changed,
    /** It is a letter now and was a design, or the other way round. */
    restyled,
    /** What to change in the words of his text email, also when he asks. */
    rewrite:
      (!answers.sequence &&
        next.channel === 'email_text' &&
        heard.rewrite?.trim()) ||
      null
  }
}

/**
 * GROS-ASK-003: a written email is only good for the answers it was written
 * from. Who gets it and when never change its words.
 */
export function freshLetter(before: SendAnswers, after: SendAnswers) {
  if (!after.letter) return after
  const facts = (a: SendAnswers) =>
    JSON.stringify([
      a.topic,
      a.channel,
      a.message,
      a.offer ?? null,
      [...a.productIds].sort()
    ])
  return facts(before) === facts(after)
    ? after
    : { ...after, letter: undefined }
}

const sendMark = 'Send an email chat.'
export const isSendChat = (context: string | undefined) =>
  !!context?.startsWith(sendMark)

/** What GROS knows when he types: the lists on the cards and his answers. */
export function sendContext(
  answers: SendAnswers,
  options: SendOptions & {
    storeCodes?: StoreCodes
    maxDiscountPercent?: number | null
  },
  asking: string
) {
  const names = (list: string[], room: number) => {
    const kept: string[] = []
    for (const name of list) {
      room -= name.length + 3
      if (room < 0) return `${kept.join(' | ')} | (more in the app’s search)`
      kept.push(name)
    }
    return kept.join(' | ') || 'none'
  }
  const chosen = {
    title: answers.title ?? topicOf(answers)?.label ?? null,
    products: options.products
      .filter(({ id }) => answers.productIds.includes(id))
      .map(({ title }) => title),
    offer:
      answers.offer === null
        ? 'none'
        : (answers.offer ?? 'not asked or answered yet'),
    ...(answers.newCode ? { new_code: answers.newCode } : {}),
    message: answers.message || null,
    audience:
      options.audiences.find(({ id }) => id === answers.audience)?.label ??
      null,
    who: answers.who ?? null,
    format: answers.channel === 'email_text' ? 'text' : 'design',
    date: answers.date,
    time: answers.time
  }
  return [
    sendMark,
    `The app is now asking: ${asking}`,
    `On the cards so far: ${JSON.stringify(chosen)}`,
    answers.sequence
      ? `Launch a sequence: ${answers.sequence.name}, ${answers.sequence.count} messages to one audience. date is this day: ${answers.sequence.anchor}. Messages, with their exact titles: ${answers.sequence.messages.map(({ title, channel, out }) => `“${title}” (${channel === 'sms' ? 'SMS' : 'email'}${out ? '' : ', not going out'})`).join(' | ')}.`
      : `Still open in your list: ${JSON.stringify(
          answers.plan.map(({ about, question }) => ({ about, question }))
        )}. Details already asked, never ask them again: ${JSON.stringify(answers.asked)}`,
    `Offers: ${names(
      options.offers.map(({ code, percent }) => `${code} (${percent}% off)`),
      500
    )}. Use the code without the percent.`,
    `New codes: ${
      options.storeCodes === 'make'
        ? 'the app can make a new percent code in his Shopify store, when he presses “Make this code” in the code question'
        : `the app can not make one${
            options.storeCodes === 'connect'
              ? ' until his Shopify store is connected with its own key in Settings, Connections'
              : ''
          }. He makes it in his store himself, then adds it with the button “Add a code” in the code question`
    }. The most he allows: ${options.maxDiscountPercent ? `${options.maxDiscountPercent}% off` : 'no discount'}.`,
    `Audiences: ${names(
      options.audiences.map(({ label }) => label),
      700
    )}`,
    `Products: ${names(
      options.products.map(({ title }) => title),
      1600
    )}`
  ].join('\n')
}

const nothing = /^(no|nope|none|nothing|nothing special|no thanks)[.!]?$/i
const request =
  /\?$|^(change|make|move|switch|set|use|go back|can|could|should|what|which|who|when|how|why)\b/i
const relativeDay =
  /\b(today|tonight|tomorrow|next|(mon|tues|wednes|thurs|fri|satur|sun)day)\b/i
/**
 * Typed under the question about the words: usually the words themselves.
 * Null: he asks GROS something or wants another part changed.
 */
export function typedMessage(
  words: string,
  required: boolean,
  sequence = false
) {
  // Said again days later, "next Friday" is another day: GROS makes it a date.
  if (sequence && relativeDay.test(words)) return null
  if (request.test(words)) return null
  return !required && nothing.test(words) ? '' : words
}

/** The codes that still work when the last message goes out. */
export function offersFor<T extends { expiresAt?: string | null }>(
  offers: T[],
  { date, sequence }: Pick<SendAnswers, 'date' | 'sequence'>
) {
  const last = date && sequence ? addDays(date, sequence.lastDay) : date
  return offers.filter(
    ({ expiresAt }) => !expiresAt || !last || expiresAt.slice(0, 10) >= last
  )
}

/** Drops an answer the store can no longer offer, so it is asked again. */
export function usableAnswers(
  answers: SendAnswers,
  options: {
    products: { id: string }[]
    audiences: { id: string }[]
    offers: { code: string }[]
  }
): SendAnswers {
  const lost =
    !!answers.offer && !options.offers.some((o) => o.code === answers.offer)
  const productIds = answers.productIds.filter((id) =>
    options.products.some((p) => p.id === id)
  )
  // The products he chose are gone: he is asked, it never becomes an email
  // about none by itself.
  const asked =
    answers.productIds.length && !productIds.length
      ? withAsk(answers, 'products')
      : answers
  return {
    ...answers,
    productIds,
    audience: options.audiences.some((a) => a.id === answers.audience)
      ? answers.audience
      : '',
    offer: lost ? undefined : answers.offer,
    // A code that is gone is asked about, never dropped.
    plan: lost ? withAsk(asked, 'offer').plan : asked.plan
  }
}

export function sendTitle(
  topic: SendTopic | null,
  productIds: string[],
  products: { id: string; title: string }[]
) {
  const first = products.find((p) => p.id === productIds[0])?.title
  const name = topicOf({ topic })?.label ?? 'Email'
  return (first ? `${name}: ${first}` : name).slice(0, 120)
}

/** Other products: it is not the idea GROS suggested any more. */
export const keepIdea = (
  before: SendAnswers,
  after: SendAnswers
): SendAnswers =>
  !before.topic ||
  !!after.sequence ||
  (before.topic === after.topic &&
    before.productIds.join() === after.productIds.join())
    ? after
    : {
        ...after,
        // What GROS heard just now belongs to the new email.
        title: after.title === before.title ? undefined : after.title,
        who: after.who === before.who ? undefined : after.who,
        holiday: undefined
      }

/** The confirmed answers, as the Check step starts with them. */
export function sendSeed(
  answers: SendAnswers,
  products: { id: string; title: string }[],
  reference: string | null
): Partial<SetupInput> {
  const topic = topicOf(answers)
  const message = answers.message.trim()
  return {
    mode: 'single',
    title:
      answers.title ?? sendTitle(answers.topic, answers.productIds, products),
    brief: (!topic || topic.id === 'other'
      ? message
      : `${topic.label}.${message ? ` ${message}` : ''}`
    ).slice(0, messageLimit),
    productIds: answers.productIds,
    offerCode: answers.offer ?? null,
    audience: answers.audience,
    ...(answers.date ? { date: answers.date } : {}),
    time: answers.time,
    channel: answers.channel,
    // What he told GROS is what a text email says.
    ...(isOwn(answers) ? { messageOnly: true as const } : {}),
    ...(answers.channel === 'email_text' && answers.letter
      ? { letter: answers.letter }
      : {}),
    reference: answers.channel === 'email_design' ? reference : null
  }
}

/** Back from Check: what he changed there is what the questions now say. */
export function answersFrom(
  answers: SendAnswers,
  input: SetupInput
): SendAnswers {
  const label = topicOf(answers)?.label
  // An emptied brief is empty for him, not GROS's own words.
  const brief = input.brief === referenceBrief ? '' : input.brief
  return keepIdea(answers, {
    ...answers,
    productIds: input.productIds,
    offer: input.offerCode,
    audience: input.audience,
    audienceRules:
      input.audience === answers.audience ? answers.audienceRules : undefined,
    date: input.date,
    time: input.time,
    channel: input.channel === 'email_text' ? 'email_text' : 'email_design',
    letter: input.letter,
    message: (label &&
    answers.topic !== 'other' &&
    brief.startsWith(`${label}.`)
      ? brief.slice(label.length + 1)
      : brief
    )
      .trim()
      .slice(0, messageLimit)
  })
}
