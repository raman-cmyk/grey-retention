import type { SlotKey } from './map'
import {
  emailAt,
  messagesOf,
  recipes,
  textPlans,
  type FlowKind
} from './recipes'
import type { Message } from './sequence'

/**
 * FLOW-105: the flows an owner can browse. Each is a recipe GROS can build,
 * and its messages come from that recipe. FLOW-115: some have a second
 * version with texts beside the emails.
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
  kind: FlowKind
  /** The version with texts (FLOW-115). */
  texts: boolean
}

const of = (
  kind: FlowKind,
  texts: boolean,
  name: string,
  group: TemplateGroup
): FlowTemplate => ({
  key: texts ? `${kind}-text` : kind,
  name,
  group,
  slot: recipes[kind].slot,
  messages: messagesOf(kind, texts).map((m) => ({
    channel: m.channel,
    at: emailAt(kind, m.waitHours, m.waitMinutes)
  })),
  kind,
  texts
})
const ready = (kind: FlowKind, name: string, group: TemplateGroup) =>
  of(kind, false, name, group)
const withTexts = (kind: FlowKind, group: TemplateGroup) =>
  of(kind, true, textPlans[kind]!.name, group)

export const templates: FlowTemplate[] = [
  ready('cart', 'Cart, quick reminder', 'cart'),
  ready('checkout', 'Checkout, quick reminder', 'checkout'),
  ready('browse', 'Browse, same product', 'browse'),
  ready('welcome', 'Welcome, brand story', 'welcome'),
  ready('order', 'After order, how to use it', 'order'),
  ready('winback', 'Win back, good to see you', 'winback'),
  ready('lasttry', 'Win back, last try', 'winback'),
  ready('firstproduct', 'Welcome, pick your first product', 'welcome'),
  ready('visit', 'Visit, a good place to start', 'browse'),
  ready('restock', 'Back in stock, it is back', 'browse'),
  ready('shipped', 'On its way, look forward', 'order'),
  ready('delivered', 'Delivered, a good start', 'order'),
  ready('checkin', 'Check in, how do you like it', 'order'),
  ready('second', 'Second order, good to have you back', 'order'),
  ready('best', 'Best customer, a real thank you', 'order'),
  ready('again', 'Next order, what to try next', 'reorder'),
  ready('substart', 'Subscription, welcome', 'subscription'),
  ready('subcheckin', 'Subscription, how is it going', 'subscription'),
  ready('subupcoming', 'Subscription, box ships soon', 'subscription'),
  ready('subskipped', 'Subscription, skipped a box', 'subscription'),
  ready('subfailed', 'Subscription, payment failed', 'subscription'),
  ready('subcancelled', 'Subscription, after they cancel', 'subscription'),
  withTexts('welcome', 'welcome'),
  withTexts('checkout', 'checkout'),
  withTexts('cart', 'cart'),
  withTexts('again', 'reorder'),
  withTexts('substart', 'subscription'),
  withTexts('subfailed', 'subscription'),
  withTexts('winback', 'winback')
]

/** What a place on the journey could send: the version with emails only. */
export const templateFor = (slot: SlotKey) =>
  templates.find((t) => t.slot === slot) ?? null
export const isTemplateGroup = (value: unknown): value is TemplateGroup =>
  templateGroups.some(([key]) => key === value)
