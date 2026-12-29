/** The kinds of flow in the library, in the order of its menu. */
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
export const isTemplateGroup = (value: unknown): value is TemplateGroup =>
  templateGroups.some(([key]) => key === value)
