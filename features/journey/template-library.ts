import { z } from 'zod'
import type { SlotKey } from './map'
import {
  emailAt,
  flowKinds,
  longestWait,
  messagesOf,
  mostMessages,
  recipes,
  textPlans,
  type FlowKind,
  type FlowPlan
} from './recipes'
import { templateGroups, type TemplateGroup } from './template-groups'
import {
  sampleEmails,
  sampleGrounds,
  sampleShapes,
  sampleTexts
} from './template-samples'
import { minutesOf, timesProblem } from './times'
import { maxTextWords } from './words'

/**
 * FLOW-TEMPLATES-001 (owner request, 30 Dec 2026): what one flow template
 * says. GROS's own come from the recipes and the examples in the app; a
 * super admin changes them, or makes new ones, on Admin, Flow templates, and
 * the database holds only those. What starts and stops a flow, and what is
 * never true for its reader, always stays with its recipe. Pure.
 */
export const templatePictureBucket = 'flow-template-pictures'
export const templatePicture = (id: string) =>
  `/api/flow-templates/picture/${id}`
/** The most all new pictures of one save may weigh together. */
export const maxTemplatePictures = 4_000_000

export const cardLimits = {
  name: 48,
  title: 60,
  goal: 200,
  angle: 700,
  headline: 60,
  body: 160,
  button: 28,
  line: 48,
  quote: 120
} as const

const line = (max: number, thing: string) =>
  z.string().trim().max(max, `Keep the ${thing} to ${max} characters.`)
const list = (thing: string) =>
  z
    .array(line(cardLimits.line, `lines of the ${thing}`).min(1))
    .min(1, `Write the ${thing}, one on each line.`)

const exampleEmailSchema = z
  .object({
    ground: z.enum(sampleGrounds, 'Choose a color.'),
    title: line(cardLimits.headline, 'headline'),
    body: line(cardLimits.body, 'text of the example'),
    button: line(cardLimits.button, 'button words')
      .nullable()
      .transform((words) => words || null),
    picture: z
      .object({
        shape: z.enum(sampleShapes),
        first: z.literal(true).optional()
      })
      .optional(),
    products: list('products')
      .max(3, 'Name three products at most.')
      .optional(),
    questions: list('questions')
      .max(4, 'Write four questions at most.')
      .optional(),
    tips: list('tips').max(4, 'Write four tips at most.').optional(),
    quote: line(cardLimits.quote, 'customer’s words')
      .min(1, 'Write the customer’s words.')
      .optional(),
    /** An uploaded design, shown in place of the drawn example. */
    design: z.uuid().optional()
  })
  .refine((e) => e.design || e.title, 'Write a headline, or upload a design.')

const said = {
  waitHours: z.int().min(0).max(longestWait, 'Wait 210 days at most.'),
  waitMinutes: z.int().min(0).max(59),
  title: line(cardLimits.title, 'name of the message').min(
    1,
    'Say what it is about.'
  ),
  goal: line(cardLimits.goal, 'goal').min(1, 'Write its goal.'),
  angle: line(cardLimits.angle, 'instructions').min(
    1,
    'Write how Claude writes it.'
  )
}
const messageSchema = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('email'),
    ...said,
    products: z.int().min(1).max(3).optional(),
    offer: z
      .object({
        pick: z.enum(['lowest', 'highest']),
        angle: line(cardLimits.angle, 'instructions with a discount').min(
          1,
          'Write how Claude writes it with a discount.'
        )
      })
      .optional(),
    example: exampleEmailSchema
  }),
  z.object({
    channel: z.literal('text'),
    ...said,
    reader: z.object({ did: z.string(), say: z.array(z.string()) }).optional(),
    example: line(maxTextWords, 'example text').min(1, 'Write an example text.')
  })
])
export type CardMessage = z.infer<typeof messageSchema>
export type CardEmail = Extract<CardMessage, { channel: 'email' }>

const groupKeys = templateGroups.map(([key]) => key) as [
  TemplateGroup,
  ...TemplateGroup[]
]
export const templateCardSchema = z.object({
  name: line(cardLimits.name, 'name').min(1, 'Write a name.'),
  group: z.enum(groupKeys, 'Choose a menu.'),
  /** What starts the flow: one of the recipes. */
  kind: z.enum(flowKinds),
  hidden: z.boolean(),
  messages: z
    .array(messageSchema)
    .min(1, 'A flow has at least one email.')
    .max(mostMessages, `A flow has ${mostMessages} messages at most.`)
})
export type TemplateCard = z.infer<typeof templateCardSchema>

/** The kinds of flow whose emails may carry the store's discount code. */
export const mayOffer = (kind: FlowKind) => !!recipes[kind].reader.withOffer
/** About the brand, so an email can show a few of the store's products. */
export const mayShowProducts = (kind: FlowKind) =>
  recipes[kind].reader.product === null

/**
 * A card as an admin sent it, ready to save, or why it is not. Its messages
 * are put in the order they are sent, and every rule Klaviyo and the phone
 * companies have for this flow holds.
 */
export function checkCard(
  raw: unknown
): { card: TemplateCard } | { error: string } {
  const read = templateCardSchema.safeParse(raw)
  if (!read.success) {
    const [issue] = read.error.issues
    const at = issue?.path[0] === 'messages' ? issue.path[1] : undefined
    return {
      error: `${typeof at === 'number' ? `Message ${at + 1}: ` : ''}${issue?.message ?? 'Check the template.'}`
    }
  }
  const card = read.data
  const messages = card.messages
    .toSorted((a, b) => minutesOf(a) - minutesOf(b))
    .map((m) => {
      if (m.channel === 'text') return m
      const { products, offer, ...rest } = m
      return {
        ...rest,
        ...(products && mayShowProducts(card.kind) ? { products } : {}),
        ...(offer && mayOffer(card.kind) ? { offer } : {})
      }
    })
  const problem = timesProblem(
    card.kind,
    messages.map((m, i) => ({
      position: i + 1,
      ...(m.channel === 'text' ? { channel: 'text' as const } : {}),
      waitHours: m.waitHours,
      waitMinutes: m.waitMinutes
    }))
  )
  return problem ? { error: problem } : { card: { ...card, messages } }
}

/** GROS's own card of a kind, from its recipe and its examples. */
function originalCard(
  kind: FlowKind,
  texts: boolean,
  name: string,
  group: TemplateGroup
): TemplateCard {
  let text = 0
  return {
    name,
    group,
    kind,
    hidden: false,
    messages: messagesOf(kind, texts).map((m): CardMessage => {
      const { title, goal, angle, products, offer, reader } = m.step
      const both = {
        waitHours: m.waitHours,
        waitMinutes: m.waitMinutes,
        title,
        goal,
        angle
      }
      return m.email === null
        ? {
            channel: 'text',
            ...both,
            ...(reader ? { reader } : {}),
            example: sampleTexts[kind]![text++]!
          }
        : {
            channel: 'email',
            ...both,
            ...(products ? { products } : {}),
            ...(offer ? { offer } : {}),
            example: sampleEmails[kind][m.email]!
          }
    })
  }
}

const originals: [FlowKind, string, TemplateGroup][] = [
  ['cart', 'Cart, quick reminder', 'cart'],
  ['checkout', 'Checkout, quick reminder', 'checkout'],
  ['browse', 'Browse, same product', 'browse'],
  ['welcome', 'Welcome, brand story', 'welcome'],
  ['order', 'After order, how to use it', 'order'],
  ['winback', 'Win back, good to see you', 'winback'],
  ['lasttry', 'Win back, last try', 'winback'],
  ['firstproduct', 'Welcome, pick your first product', 'welcome'],
  ['visit', 'Visit, a good place to start', 'browse'],
  ['restock', 'Back in stock, it is back', 'browse'],
  ['shipped', 'On its way, look forward', 'order'],
  ['delivered', 'Delivered, a good start', 'order'],
  ['checkin', 'Check in, how do you like it', 'order'],
  ['second', 'Second order, good to have you back', 'order'],
  ['best', 'Best customer, a real thank you', 'order'],
  ['again', 'Next order, what to try next', 'reorder'],
  ['substart', 'Subscription, welcome', 'subscription'],
  ['subcheckin', 'Subscription, how is it going', 'subscription'],
  ['subupcoming', 'Subscription, box ships soon', 'subscription'],
  ['subskipped', 'Subscription, skipped a box', 'subscription'],
  ['subfailed', 'Subscription, payment failed', 'subscription'],
  ['subcancelled', 'Subscription, after they cancel', 'subscription']
]
/** FLOW-115: these have a second version with texts beside the emails. */
const withTexts: FlowKind[] = [
  'welcome',
  'checkout',
  'cart',
  'again',
  'substart',
  'subfailed',
  'winback'
]
/** The key of GROS's own template of a kind. */
export const originalKey = (kind: FlowKind, texts = false) =>
  texts ? `${kind}-text` : kind
export const originalCards = new Map<string, TemplateCard>([
  ...originals.map(
    ([kind, name, group]) =>
      [originalKey(kind), originalCard(kind, false, name, group)] as const
  ),
  ...withTexts.map(
    (kind) =>
      [
        originalKey(kind, true),
        originalCard(
          kind,
          true,
          textPlans[kind]!.name,
          originals.find(([k]) => k === kind)![2]
        )
      ] as const
  )
])

/** One an admin made; its key is a random one. */
export const ownKey = (id: string) => `own-${id}`
export const isOwnKey = (key: string) => key.startsWith('own-')
export const templateKeySchema = z
  .string()
  .refine(
    (key) =>
      originalCards.has(key) ||
      (isOwnKey(key) && z.uuid().safeParse(key.slice(4)).success)
  )

/** One template of the library, as the admin manages it. */
export type LibraryTemplate = {
  key: string
  card: TemplateCard
  /** The saved version; 0 when it was never changed. */
  revision: number
  /** An admin's own words are shown, not GROS's original. */
  changed: boolean
  /** An admin made it, so it can be deleted. */
  own: boolean
}
export type SavedTemplate = { key: string; card: unknown; revision: number }

/** Every template in its order, with what admins saved. */
export function templateLibrary(
  saved: SavedTemplate[] = [],
  order: string[] = []
): LibraryTemplate[] {
  const rows = new Map(saved.map((row) => [row.key, row]))
  const cardOf = (key: string) => {
    const read = templateCardSchema.safeParse(rows.get(key)?.card)
    return read.success ? read.data : null
  }
  const all = [
    ...[...originalCards].map(([key, original]): LibraryTemplate => {
      const card = cardOf(key)
      // An original keeps what starts it, whatever is saved.
      const mine = card?.kind === original.kind ? card : null
      return {
        key,
        card: mine ?? original,
        revision: rows.get(key)?.revision ?? 0,
        changed: !!mine,
        own: false
      }
    }),
    ...saved.flatMap(({ key, revision }): LibraryTemplate[] => {
      const card = isOwnKey(key) ? cardOf(key) : null
      return card ? [{ key, card, revision, changed: true, own: true }] : []
    })
  ]
  const place = (key: string) => {
    const at = order.indexOf(key)
    return at < 0 ? order.length : at
  }
  return all.toSorted((a, b) => place(a.key) - place(b.key))
}

/** The order after one template moves past its neighbour in the same menu. */
export function movedOrder(
  library: LibraryTemplate[],
  key: string,
  way: 'earlier' | 'later'
): string[] | null {
  const keys = library.map((t) => t.key)
  const group = library.find((t) => t.key === key)?.card.group
  const beside = library.filter((t) => t.card.group === group)
  const other =
    beside[
      beside.findIndex((t) => t.key === key) + (way === 'earlier' ? -1 : 1)
    ]?.key
  return other
    ? keys.map((k) => (k === key ? other : k === other ? key : k))
    : null
}

/** What a flow built from this template keeps: its messages, no examples. */
export const planFor = (card: TemplateCard): FlowPlan =>
  card.messages.map((m) => {
    const message: Partial<CardMessage> = { ...m }
    delete message.example
    return message as FlowPlan[number]
  })

/** What one message says in the example: an email, or a text's words. */
export type TemplateMessage = {
  at: string
  title: string
  goal: string
} & (
  | { channel: 'email'; email: CardEmail['example'] }
  | { channel: 'text'; words: string }
)
/** A template as a store sees it. */
export type FlowTemplate = {
  key: string
  name: string
  group: TemplateGroup
  slot: SlotKey
  messages: TemplateMessage[]
  kind: FlowKind
  /** It has texts beside its emails (FLOW-115). */
  texts: boolean
  /** Set when an admin changed or made it: the version the page shows. */
  revision?: number
}

export const shownMessage = (
  kind: FlowKind,
  m: CardMessage
): TemplateMessage => {
  const both = {
    at: emailAt(kind, m.waitHours, m.waitMinutes),
    title: m.title,
    goal: m.goal
  }
  return m.channel === 'text'
    ? { ...both, channel: 'text', words: m.example }
    : { ...both, channel: 'email', email: m.example }
}

/** The templates stores see. */
export const storeTemplates = (library: LibraryTemplate[]): FlowTemplate[] =>
  library
    .filter((t) => !t.card.hidden)
    .map(({ key, card, revision, changed }) => ({
      key,
      name: card.name,
      group: card.group,
      slot: recipes[card.kind].slot,
      messages: card.messages.map((m) => shownMessage(card.kind, m)),
      kind: card.kind,
      texts: card.messages.some((m) => m.channel === 'text'),
      ...(changed ? { revision } : {})
    }))
