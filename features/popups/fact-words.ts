import type { BrandPopup } from './data'
import { areaWords } from './experiment'

/**
 * GROS-SMART-006/007: a popup's facts in the same words for its page, its
 * own chat and Ask GROS.
 */
/** A popup's state in the owner's words: published is never "installed". */
export function stateWords(
  p: Pick<BrandPopup, 'status' | 'revision' | 'publishedRevision' | 'klaviyo'>
) {
  const changed =
    p.publishedRevision != null && p.revision > p.publishedRevision
      ? ' · has unpublished changes'
      : ''
  switch (p.status) {
    case 'draft':
      return 'Draft: not on your website'
    case 'paused':
      if (p.klaviyo.formId && p.klaviyo.state !== 'off')
        return `Waiting: pause has not been confirmed in Klaviyo. ${p.klaviyo.note ?? ''}`.trim()
      return `Off: your website does not show it${changed}`
    case 'archived':
      if (p.klaviyo.formId && p.klaviyo.state !== 'off')
        return `Waiting: archived in GROS; Klaviyo has not confirmed it is off. ${p.klaviyo.note ?? ''}`.trim()
      return 'Archived'
    case 'published':
      // The GROS embed shows it (POP-AUTO-102): no Klaviyo form to wait for.
      return `Live: your store shows it${changed}`
  }
}

/** With fewer visitors one or two sign-ups change the rate too much. */
export const enoughVisitors = 100

/** Never half of an emoji: some AI providers refuse it. */
export const cut = (text: string, max: number) =>
  text.slice(0, max).toWellFormed()

export const percent = (part: number, of: number) =>
  `${Math.round((part / of) * 1000) / 10}%`

export const areaName = (key: string) =>
  areaWords[key as keyof typeof areaWords] ?? 'A change'

/** Visitors and sign-ups; no rate when a count is missing. */
export const signUps = (views: number, submissions: number) => ({
  saw_it: views,
  new_emails: submissions,
  ...(views && submissions <= views
    ? { sign_up_rate: percent(submissions, views) }
    : {}),
  ...(views < enoughVisitors ? { too_few_visitors_to_judge: true } : {})
})
