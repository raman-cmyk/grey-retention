import type { SetupInput } from './setup-contract'
import { referenceBrief } from './setup-defaults'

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

export const topicOf = (answers: Pick<SendAnswers, 'topic'>) =>
  sendTopics.find(({ id }) => id === answers.topic)

/** The question about the words, and whether GROS can go on without them. */
export function messageQuestion({ topic, offer }: SendAnswers) {
  if (topic === 'sale' && offer === null)
    return { label: 'What is the deal?', required: true }
  if (topic === 'holiday')
    return { label: 'Which holiday, and what should it say?', required: true }
  if (topic === 'other') return { label: 'What should it say?', required: true }
  return { label: 'Anything it must say? (optional)', required: false }
}

/** What is still unanswered, in the words of the questions. */
export function sendMissing(answers: SendAnswers): string[] {
  if (!answers.topic) return ['what it is for']
  return [
    answers.productIds.length ? '' : 'products',
    answers.offer === undefined ? 'offer' : '',
    messageQuestion(answers).required && answers.message.trim().length < 2
      ? 'message'
      : '',
    answers.audience ? '' : 'who gets it',
    answers.date && answers.time ? '' : 'date'
  ].filter(Boolean)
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
  const first = products.find((p) => p.id === productIds[0])?.title
  const label = topicOf({ topic })?.label ?? 'Email'
  const name = topic === 'other' ? 'Email' : label
  return (first ? `${name}: ${first}` : name).slice(0, 120)
}

/** Another kind of email or other products: it is not the idea any more. */
export const changeAnswers = (
  answers: SendAnswers,
  patch: Partial<SendAnswers>
): SendAnswers => ({
  ...answers,
  ...('topic' in patch || 'productIds' in patch
    ? { title: undefined, who: undefined, holiday: undefined }
    : {}),
  ...patch
})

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
    ).slice(0, 300),
    productIds: answers.productIds,
    offerCode: answers.offer ?? null,
    audience: answers.audience,
    ...(answers.date ? { date: answers.date } : {}),
    time: answers.time,
    channel: answers.channel,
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
  const same = answers.productIds.join() === input.productIds.join()
  return {
    ...(same
      ? answers
      : changeAnswers(answers, { productIds: input.productIds })),
    productIds: input.productIds,
    offer: input.offerCode,
    audience: input.audience,
    date: input.date,
    time: input.time,
    channel: input.channel === 'email_text' ? 'email_text' : 'email_design',
    message: (label &&
    answers.topic !== 'other' &&
    brief.startsWith(`${label}.`)
      ? brief.slice(label.length + 1)
      : brief
    )
      .trim()
      .slice(0, messageLimit)
  }
}
