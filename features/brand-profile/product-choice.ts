/** What the owner decided about one product on Brand (UI-BRAND-9). */
export const productChoices = ['hide', 'first', 'none'] as const
export type ProductChoice = (typeof productChoices)[number]

/** What the owner reads after his choice is saved. */
export const productChoiceSaved: Record<ProductChoice, string> = {
  hide: 'Hidden. No new email shows it.',
  first: 'Pushed first. New emails lead with it.',
  none: 'Back to normal. Emails pick it by its sales.'
}
