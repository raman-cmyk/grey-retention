import type { EmailType } from '@/features/intelligence/taxonomy'
import type { Playbook } from './playbooks'

/** A library email that may suit a touchpoint of a sequence. */
export type SequenceDesign = {
  id: string
  subject: string
  brand: string
  /** A brand the store follows; otherwise a brand of its niche. */
  followed: boolean
  industry: string | null
  emailType: string | null
  season: string | null
  offerType: string | null
  html: string | null
}
export type SequenceDesignResult = {
  items: SequenceDesign[]
  error: string | null
}

/** Designs shown beside each designed touchpoint. */
export const picksPerTouchpoint = 4

/**
 * How well a library email suits one touchpoint, 0 when it does not.
 * A seasonal sequence (Black Friday, Valentine's Day …) only takes emails
 * of that season. Any other takes emails of its own kinds. The touchpoint's
 * own kind, the store's industry and the sequence's offer rank them.
 */
export function designScore(
  item: SequenceDesign,
  playbook: Playbook,
  type: EmailType,
  industry: string | null
) {
  const seasons: readonly string[] = playbook.match.seasons ?? []
  const types: readonly string[] = playbook.match.types
  const offers: readonly string[] = playbook.match.offers ?? []
  const seasonal = seasons.length > 0
  const inSeason = Boolean(item.season && seasons.includes(item.season))
  if (seasonal && !inSeason) return 0
  const exact = item.emailType === type
  const kind = Boolean(item.emailType && types.includes(item.emailType))
  if (!seasonal && !exact && !kind) return 0
  return (
    (inSeason ? 5 : 0) +
    (exact ? 4 : kind ? 2 : 0) +
    (item.offerType && offers.includes(item.offerType) ? 2 : 0) +
    (industry && item.industry === industry ? 3 : 0) +
    (item.followed ? 1 : 0)
  )
}

/**
 * The best designs for one touchpoint, most suitable first. Designs already
 * shown for an earlier touchpoint go after unused ones, so each email gets
 * its own choices where the library has enough.
 */
export function designPicks(
  items: readonly SequenceDesign[],
  playbook: Playbook,
  type: EmailType,
  industry: string | null,
  used: ReadonlySet<string> = new Set()
) {
  return items
    .map((item, order) => ({
      item,
      order,
      score: designScore(item, playbook, type, industry)
    }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        Number(used.has(a.item.id)) - Number(used.has(b.item.id)) ||
        b.score - a.score ||
        a.order - b.order
    )
    .slice(0, picksPerTouchpoint)
    .map((x) => x.item)
}
