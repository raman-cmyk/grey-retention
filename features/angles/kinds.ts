/** What an angle rests on: it says which design suits it. */
export const angleKinds = [
  'ingredients',
  'replaces',
  'reviews',
  'founder',
  'other'
] as const
export type AngleKind = (typeof angleKinds)[number]

/** The same as sections of the reference library, for the 15-day plan. */
export const angleSections: Record<AngleKind, readonly string[]> = {
  ingredients: ['image_text', 'product_feature', 'steps'],
  replaces: ['before_after', 'image_text'],
  reviews: ['review_strip', 'ugc_grid'],
  founder: ['founder_note'],
  other: []
}
