import type { Direction } from './choices'

/** The owner's ten emails (Growth): changing them always keeps ten. Pure. */
export type Mix = Direction['mix']
export type MixKey = keyof Mix

const keys: MixKey[] = ['offer', 'product', 'education', 'story']
const allowed = (mix: Mix, maxOffers: number) => mix.offer <= maxOffers

/**
 * Picks or drops one kind: ten emails shared evenly again. Null when it
 * would leave none, or only offers (which never fill a whole plan).
 */
export function picked(mix: Mix, key: MixKey, maxOffers: number): Mix | null {
  const on = keys.filter((k) => (k === key ? mix[k] === 0 : mix[k] > 0))
  const others = on.filter((k) => k !== 'offer')
  if (!others.length) return null
  const next: Mix = { offer: 0, product: 0, education: 0, story: 0 }
  if (on.includes('offer'))
    next.offer = Math.min(maxOffers, Math.floor(10 / on.length))
  const left = 10 - next.offer
  const extra = left % others.length
  others.forEach((k, i) => {
    next[k] = Math.floor(left / others.length) + (i < extra ? 1 : 0)
  })
  return next
}

/**
 * One email more or less for one kind: more comes from the biggest other,
 * less goes to the smallest. Each picked kind keeps at least one. Null when
 * it cannot move.
 */
export function moved(
  mix: Mix,
  key: MixKey,
  by: 1 | -1,
  maxOffers: number
): Mix | null {
  const others = keys.filter((k) => k !== key && mix[k] > 0)
  const possible =
    by === 1
      ? others.filter((k) => mix[k] > 1).sort((a, b) => mix[b] - mix[a])
      : mix[key] > 1
        ? others
            .filter((k) => k !== 'offer' || mix.offer < maxOffers)
            .sort((a, b) => mix[a] - mix[b])
        : []
  const other = possible[0]
  if (!other) return null
  const next = { ...mix, [key]: mix[key] + by, [other]: mix[other] - by }
  return allowed(next, maxOffers) ? next : null
}
