/**
 * CAMP-MONTH-001: what kinds of emails a month has, as the owner sets it:
 * whole percents that add up to 100. The number of emails of each kind is
 * always counted from these, so it still adds up when he sends more or less.
 */
export const mixKinds = ['sales', 'education', 'story'] as const
export type MixKind = (typeof mixKinds)[number]
export type Mix = Record<MixKind, number>

export const mixKindLabel: Record<MixKind, string> = {
  sales: 'Sales',
  education: 'Education',
  story: 'Brand story'
}
export const mixKindDetail: Record<MixKind, string> = {
  sales: 'Products and offers',
  education: 'Tips and how to use it',
  story: 'You, your team, customers'
}
export const mixPresets: { id: string; label: string; mix: Mix }[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    mix: { sales: 50, education: 30, story: 20 }
  },
  {
    id: 'sales',
    label: 'More sales',
    mix: { sales: 75, education: 15, story: 10 }
  },
  {
    id: 'education',
    label: 'More education',
    mix: { sales: 30, education: 55, story: 15 }
  }
]

/** How many emails of each kind; they always add up to `total`. */
export function mixCounts(mix: Mix, total: number): Mix {
  const exact = mixKinds.map((kind) => (mix[kind] * total) / 100)
  const counts = exact.map(Math.floor)
  const left = total - counts.reduce((sum, n) => sum + n, 0)
  exact
    .map((n, i) => ({ i, rest: n - Math.floor(n) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => counts[i]!++)
  return Object.fromEntries(
    mixKinds.map((kind, i) => [kind, counts[i]!])
  ) as Mix
}

/**
 * One email more or less of a kind. The largest other kind gives it, or
 * gets it, so the number of emails stays the same. Null: there is none to
 * give.
 */
export function mixStep(
  mix: Mix,
  total: number,
  kind: MixKind,
  by: 1 | -1
): Mix | null {
  const counts = mixCounts(mix, total)
  const other = mixKinds
    .filter((k) => k !== kind)
    .sort((a, b) => counts[b] - counts[a])[0]!
  if (!total || counts[kind] + by < 0 || counts[other] - by < 0) return null
  counts[kind] += by
  counts[other] -= by
  // Not rounded: these exact shares give these exact counts again.
  return Object.fromEntries(
    mixKinds.map((k) => [k, (counts[k] * 100) / total])
  ) as Mix
}

const words: Record<MixKind, [one: string, more: string]> = {
  sales: ['sales', 'sales'],
  education: ['education', 'education'],
  story: ['brand story', 'brand stories']
}
/** "7 sales · 4 education · 2 brand stories", without the kinds at zero. */
export const mixWords = (counts: Mix, between = ' · ') =>
  mixKinds
    .filter((kind) => counts[kind])
    .map((kind) => `${counts[kind]} ${words[kind][counts[kind] === 1 ? 0 : 1]}`)
    .join(between)
