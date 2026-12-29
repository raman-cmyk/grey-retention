import type { SetupInput } from './setup-contract'
import type { HeardEmail } from './contracts'
import { addDays } from './playbooks'
import type { SequenceAsk } from './sequence-questions'
import { referenceBrief, type SetupProduct } from './setup-defaults'

/**
 * CAMP-SEND-001: what "Send an email" asks before it shows a design. Every
 * choice is the owner's: nothing about the email is picked for him.
 */
export const sendTopics = [
  { id: 'sale', label: 'A sale', products: 'What’s on sale?' },
  { id: 'new', label: 'New product', products: 'What’s new?' },
  { id: 'stock', label: 'Back in stock', products: 'What’s back?' },
  { id: 'gift', label: 'Gift cards', products: 'Which gift card?' },
  {
    id: 'holiday',
    label: 'Holiday message',
    products: 'Which products should it show?'
  },
  {
    // GROS-ASK-001: an apology, a delay, a thank-you: it sells nothing.
    id: 'update',
    label: 'A message to customers',
    products: 'Which products should it show?'
  },
  {
    id: 'other',
    label: 'Something else',
    products: 'Which products should it show?'
  }
] as const
export type SendTopic = (typeof sendTopics)[number]['id']

export type SendAnswers = {
  topic: SendTopic | null
  productIds: string[]
  /** undefined: not answered yet. null: no discount code. */
  offer: string | null | undefined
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
  /** The day it is about: Pick a design opens on that day's designs. */
  holiday?: { name: string; date: string }
  /** CAMP-SEQ-CHAT-001: these are answers for a sequence, not for one email. */
  sequence?: SequenceAsk
}
export const noAnswers: SendAnswers = {
  topic: null,
  productIds: [],
  offer: undefined,
  audience: '',
  message: '',
  date: null,
  time: '10:00',
  channel: 'email_design'
}
export const messageLimit = 280

/** GROS-ASK-001: words for customers that sell nothing: only a letter. */
const onlyWords = (answers: Pick<SendAnswers, 'topic' | 'channel'>) =>
  answers.topic === 'update' && answers.channel === 'email_text'

/** A text email, without a design. His message to customers sells nothing. */
export const asText = (answers: SendAnswers): SendAnswers => ({
  ...answers,
  channel: 'email_text',
  ...(answers.topic === 'update' ? { productIds: [], offer: null } : {})
})

/**
 * A message to customers starts as a letter with no product or code. Its words
 * never move to an email that sells, or the other way round.
 */
export const withTopic = (
  answers: SendAnswers,
  topic: SendTopic
): SendAnswers => {
  if (topic === answers.topic) return answers
  const message =
    answers.topic === 'other' || topic === 'other' ? answers.message : ''
  if (topic === 'update') return asText({ ...answers, topic, message })
  if (answers.topic === 'update')
    return {
      ...answers,
      topic,
      message,
      channel: 'email_design',
      offer: undefined
    }
  return { ...answers, topic }
}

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
  if (topic === 'other' || topic === 'update')
    return { label: 'What should it say?', required: true }
  return { label: 'Anything it must say? (optional)', required: false }
}

/** What GROS asks, in this order, before it shows a design. */
export const sendQuestions = [
  'topic',
  'products',
  'offer',
  'message',
  'audience',
  'date'
] as const
export type SendQuestion = (typeof sendQuestions)[number]

/** Only what this email needs: an apology is never asked for a product. */
const asks = (question: SendQuestion, answers: SendAnswers) =>
  answers.sequence
    ? answers.sequence.questions.includes(question)
    : !(onlyWords(answers) && (question === 'products' || question === 'offer'))

/** The chat, in order: his confirmed answers and what was typed. */
export type SendLine =
  { answer: SendQuestion } | { from: 'you' | 'gros'; text: string }

export function questionText(question: SendQuestion, answers: SendAnswers) {
  return {
    topic: 'What do you want to send?',
    products:
      answers.sequence?.text.products ??
      topicOf(answers)?.products ??
      'Which products?',
    offer: answers.sequence?.text.offer ?? 'Which offer?',
    message: messageQuestion(answers).label,
    audience:
      answers.who && !answers.audience
        ? `No segment matches “${answers.who}” yet. Shall I make it?`
        : 'Who gets it?',
    date: answers.sequence?.text.date ?? 'When should it go out?'
  }[question]
}

/** SEG-DESCRIBE-002: he named a group himself, so GROS makes its segment. */
export const makingText = (who: string) => `Let me make a segment for “${who}”.`

/** Whether an answer is good enough to go on. */
export function isAnswered(question: SendQuestion, answers: SendAnswers) {
  switch (question) {
    case 'topic':
      return !!answers.topic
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
  }
}

/** The next thing to ask. An answer counts once he confirmed it. */
export function nextQuestion(log: SendLine[], answers: SendAnswers) {
  return sendQuestions.find(
    (question) =>
      asks(question, answers) &&
      (!isAnswered(question, answers) ||
        !log.some((line) => 'answer' in line && line.answer === question))
  )
}

/** The chat with every answer in it, for a brief that is already complete. */
export function fullLog(log: SendLine[], answers: SendAnswers): SendLine[] {
  const missing = sendQuestions.filter(
    (question) =>
      asks(question, answers) &&
      !log.some((line) => 'answer' in line && line.answer === question)
  )
  return [...missing.map((answer) => ({ answer })), ...log]
}

/** The chat without answers this email no longer needs. */
export const neededLog = (log: SendLine[], answers: SendAnswers) =>
  log.filter((line) => !('answer' in line) || asks(line.answer, answers))

/** Asks a question again. */
export const reopened = (log: SendLine[], question: SendQuestion) =>
  log.filter((line) => !('answer' in line && line.answer === question))
export const confirmed = (
  log: SendLine[],
  question: SendQuestion
): SendLine[] => [...reopened(log, question), { answer: question }]

export type SendOptions = {
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number }[]
}
const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * What GROS understood from his words. What he said is answered: he is never
 * asked for it again (GROS-ASK-001), and every answer has Change. Only what
 * the store really has is taken over. A question to GROS states nothing, so
 * what it changes is asked again.
 */
export function applyHeard(
  answers: SendAnswers,
  log: SendLine[],
  said: HeardEmail,
  options: SendOptions,
  today: string,
  /** False: he asked GROS something. */
  stated: boolean
) {
  // The kind of sequence is picked already, with its own name.
  const heard = answers.sequence ? { ...said, topic: null, title: null } : said
  const base = heard.topic ? withTopic(answers, heard.topic) : answers
  const patch: Partial<SendAnswers> = {}
  if (heard.topic) patch.topic = heard.topic
  if (heard.title?.trim()) patch.title = heard.title.trim()
  const productIds = heard.products.flatMap(
    (name) => options.products.find((p) => same(p.title, name))?.id ?? []
  )
  if (productIds.length) patch.productIds = [...new Set(productIds)]
  if (heard.offer) {
    const offer = options.offers.find((o) => same(o.code, heard.offer!))
    if (offer) patch.offer = offer.code
    else if (same(heard.offer, 'none')) patch.offer = null
  }
  if (heard.message?.trim()) patch.message = heard.message.trim()
  const audience = heard.audience
    ? options.audiences.find((a) => same(a.label, heard.audience!))
    : undefined
  if (audience) patch.audience = audience.id
  else if (heard.who?.trim()) {
    patch.who = heard.who.trim()
    patch.audience = ''
  }
  if (heard.date && heard.date >= today) patch.date = heard.date
  if (heard.time) patch.time = heard.time
  const next = keepIdea(answers, { ...base, ...patch })
  // A product or code he names for a message needs a design to show it.
  if (onlyWords(next) && (next.productIds.length || next.offer))
    next.channel = 'email_design'
  const changed: SendQuestion[] = [
    ...(next.topic === answers.topic ? [] : (['topic'] as const)),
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
  const told: Record<SendQuestion, boolean> = {
    topic: patch.topic !== undefined,
    products: patch.productIds !== undefined,
    offer: patch.offer !== undefined,
    message: patch.message !== undefined,
    audience: !!patch.audience,
    // A sequence's main day is a fact in its emails: a time alone never sets it.
    date:
      patch.date !== undefined ||
      (patch.time !== undefined && !answers.sequence)
  }
  let lines = changed.reduce(reopened, log)
  // What it is for, he said himself, also inside a question.
  if (changed.includes('topic')) lines = confirmed(lines, 'topic')
  if (stated)
    for (const question of sendQuestions)
      if (told[question] && isAnswered(question, next))
        lines = confirmed(lines, question)
  return { answers: next, log: lines, changed }
}

const sendMark = 'Send an email chat.'
export const isSendChat = (context: string | undefined) =>
  !!context?.startsWith(sendMark)

/** What GROS knows when he types: the lists on the cards and his answers. */
export function sendContext(
  answers: SendAnswers,
  options: SendOptions,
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
    topic: answers.topic,
    products: options.products
      .filter(({ id }) => answers.productIds.includes(id))
      .map(({ title }) => title),
    offer: answers.offer === null ? 'none' : (answers.offer ?? null),
    message: answers.message || null,
    audience:
      options.audiences.find(({ id }) => id === answers.audience)?.label ??
      null,
    who: answers.who ?? null,
    date: answers.date,
    time: answers.time
  }
  return [
    sendMark,
    `The app is now asking: ${asking}`,
    `On the cards so far: ${JSON.stringify(chosen)}`,
    answers.sequence
      ? `Launch a sequence: ${answers.sequence.name}, ${answers.sequence.count} messages to one audience. date is this day: ${answers.sequence.anchor}.`
      : `Topics: ${sendTopics.map(({ id, label }) => `${id} = ${label}`).join(', ')}`,
    `Offers: ${names(
      options.offers.map(({ code, percent }) => `${code} (${percent}% off)`),
      500
    )}. Use the code without the percent.`,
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
  return {
    ...answers,
    productIds: answers.productIds.filter((id) =>
      options.products.some((p) => p.id === id)
    ),
    audience: options.audiences.some((a) => a.id === answers.audience)
      ? answers.audience
      : '',
    offer:
      answers.offer && !options.offers.some((o) => o.code === answers.offer)
        ? undefined
        : answers.offer
  }
}

export function sendTitle(
  topic: SendTopic | null,
  productIds: string[],
  products: { id: string; title: string }[]
) {
  if (topic === 'update' && !productIds.length) return 'Message to customers'
  const first = products.find((p) => p.id === productIds[0])?.title
  const label = topicOf({ topic })?.label ?? 'Email'
  const name = topic === 'other' ? 'Email' : label
  return (first ? `${name}: ${first}` : name).slice(0, 120)
}

/** Another kind of email or other products: it is not the idea any more. */
export const keepIdea = (
  before: SendAnswers,
  after: SendAnswers
): SendAnswers =>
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
  const words = onlyWords(answers)
  return {
    mode: 'single',
    title:
      answers.title ?? sendTitle(answers.topic, answers.productIds, products),
    brief: (!topic || topic.id === 'other' || topic.id === 'update'
      ? message
      : `${topic.label}.${message ? ` ${message}` : ''}`
    ).slice(0, 300),
    productIds: words ? [] : answers.productIds,
    offerCode: words ? null : (answers.offer ?? null),
    audience: answers.audience,
    ...(answers.date ? { date: answers.date } : {}),
    time: answers.time,
    channel: answers.channel,
    ...(answers.topic === 'update' ? { messageOnly: true as const } : {}),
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
    date: input.date,
    time: input.time,
    channel: input.channel === 'email_text' ? 'email_text' : 'email_design',
    message: (label &&
    answers.topic !== 'other' &&
    answers.topic !== 'update' &&
    brief.startsWith(`${label}.`)
      ? brief.slice(label.length + 1)
      : brief
    )
      .trim()
      .slice(0, messageLimit)
  })
}
