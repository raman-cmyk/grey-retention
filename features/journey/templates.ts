import type { SlotKey } from './map'
import { recipes, type FlowKind } from './recipes'
import type { Message } from './sequence'
import { atWords } from './words'

/**
 * FLOW-105: the flows an owner can browse. One with a `kind` is a recipe
 * GROS can build today, and its messages come from that recipe; the others
 * show what is planned and cannot be started yet.
 */
export const templateGroups = [
  ['welcome', 'Welcome'],
  ['browse', 'Browse'],
  ['cart', 'Cart'],
  ['checkout', 'Checkout'],
  ['order', 'After order'],
  ['reorder', 'Reorder'],
  ['subscription', 'Subscription'],
  ['winback', 'Win back']
] as const
export type TemplateGroup = (typeof templateGroups)[number][0]

export type FlowTemplate = {
  key: string
  name: string
  group: TemplateGroup
  slot: SlotKey
  messages: { channel: Message['channel']; at: string }[]
  kind: FlowKind | null
}

const email = (at: string) => ({ channel: 'email' as const, at })
const text = (at: string) => ({ channel: 'text' as const, at })
const planned = (
  key: string,
  name: string,
  group: TemplateGroup,
  slot: SlotKey,
  messages: FlowTemplate['messages']
): FlowTemplate => ({ key, name, group, slot, messages, kind: null })
const ready = (
  kind: FlowKind,
  name: string,
  group: TemplateGroup
): FlowTemplate => ({
  key: kind,
  name,
  group,
  slot: recipes[kind].slot,
  messages: recipes[kind].steps.map((s) => email(atWords(s.waitHours))),
  kind
})

export const templates: FlowTemplate[] = [
  ready('cart', 'Cart, quick reminder', 'cart'),
  ready('checkout', 'Checkout, quick reminder', 'checkout'),
  ready('browse', 'Browse, same product', 'browse'),
  planned('welcome-story', 'Welcome, brand story', 'welcome', 'welcome', [
    email('Now'),
    email('Day 2'),
    email('Day 4')
  ]),
  planned('welcome-text', 'Welcome, emails and texts', 'welcome', 'welcome', [
    email('Now'),
    text('10 min'),
    email('Day 2'),
    text('Day 5')
  ]),
  planned('checkout-text', 'Checkout, text first', 'checkout', 'checkout', [
    text('30 min'),
    email('3 hours'),
    email('Day 1'),
    text('Day 2')
  ]),
  planned('cart-questions', 'Cart, answer questions', 'cart', 'cart', [
    email('1 hour'),
    text('4 hours'),
    email('Day 1')
  ]),
  planned('order-use', 'After order, how to use it', 'order', 'order', [
    email('Now'),
    email('Day 4'),
    email('Day 14')
  ]),
  planned('reorder', 'Reorder reminder', 'reorder', 'again', [
    email('Day 24'),
    text('Day 27'),
    email('Day 34')
  ]),
  planned(
    'subscription-start',
    'Subscription start',
    'subscription',
    'subStarted',
    [email('Now'), email('Day 20'), text('Day 27')]
  ),
  planned('card-failed', 'Card failed', 'subscription', 'subFailed', [
    email('Now'),
    text('Day 1'),
    email('Day 3'),
    text('Day 5')
  ]),
  planned('win-back-new', 'Win back, what is new', 'winback', 'winBack', [
    email('Day 90'),
    email('Day 97'),
    text('Day 104')
  ]),
  planned('win-back-last', 'Win back, last try', 'winback', 'lost', [
    email('Day 180'),
    email('Day 194')
  ])
]

/** What a place on the journey could send: the one GROS can build first. */
export const templateFor = (slot: SlotKey) => {
  const mine = templates.filter((t) => t.slot === slot)
  return mine.find((t) => t.kind) ?? mine[0] ?? null
}
export const isTemplateGroup = (value: unknown): value is TemplateGroup =>
  templateGroups.some(([key]) => key === value)
