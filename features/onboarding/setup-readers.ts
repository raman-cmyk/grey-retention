import type { ProgressStep } from '@/components/gros/progress'
import type { SetupView } from './flow'
import type { StepKey, StepState } from './progress'

/** The readers' rows in plain words: running, then done. */
const readerWords: Partial<Record<StepKey, [string, string]>> = {
  site: ['Reading your website', 'Read your website'],
  ads: ['Reading your ads', 'Read your ads'],
  reviews: ['Reading your reviews', 'Read your reviews'],
  catalog: ['Reading your products', 'Read your products'],
  history: ['Reading what you sent in Klaviyo', 'Read what you sent in Klaviyo']
}
const skippedWords: Partial<Record<StepKey, string>> = {
  ads: 'No ads to read',
  reviews: 'No reviews to read'
}
/** A website reader with no read of the website saved now, and what it is. */
const unreadWords: Partial<Record<StepKey, [string, 'it' | 'them']>> = {
  site: ['Your website is not read yet', 'it'],
  ads: ['Your ads are not read yet', 'them'],
  reviews: ['Your reviews are not read yet', 'them']
}
/** Where each reader reads, for its reason. */
const sourceWords: Partial<Record<StepKey, string>> = {
  site: 'Your website',
  ads: 'The ad library',
  reviews: 'Your reviews',
  catalog: 'Klaviyo',
  history: 'Klaviyo'
}
const readerState: Record<StepState, ProgressStep['state']> = {
  not_started: 'next',
  waiting: 'next',
  working: 'now',
  needs_you: 'now',
  done: 'done',
  skipped: 'done',
  failed: 'failed'
}

/** Why a read failed, from its failure class, in the owner's words. */
export function readerReason(key: StepKey, failure?: string): string {
  const source = sourceWords[key] ?? 'The source'
  if (failure === 'auth')
    return key === 'catalog' || key === 'history'
      ? 'Klaviyo refused the key. Reconnect Klaviyo, then try again.'
      : `${source} refused us. Try again later.`
  if (failure === 'rate_limit')
    return `${source} asked us to slow down. Try again in a few minutes.`
  if (failure === 'transient')
    return `${source} did not answer. Try again in a minute.`
  return `${source} could not be read. Try again.`
}

/**
 * The readers as Progress rows: the website's three always, the Klaviyo
 * ones once started. A website reader with no read of the website saved
 * now (never read, or only an old website's: ONB-SITEa) says it is not
 * read yet: a row with the one Try again for the owner (staff have none,
 * so they are told only the owner can start it), and never an alert, as
 * it is no error.
 */
export function readerSteps(view: SetupView): ProgressStep[] {
  return (view.reading?.steps ?? []).flatMap((s): ProgressStep[] => {
    const words = readerWords[s.key]
    if (!words) return []
    const unread = unreadWords[s.key]
    if (s.state === 'not_started') {
      if (!unread) return []
      const [text, what] = unread
      return [
        {
          text,
          state: 'failed',
          notice: true,
          reason: view.owner
            ? `Press Try again to read ${what}.`
            : `Only the workspace owner can start reading ${what}.`
        }
      ]
    }
    const state = readerState[s.state]
    return [
      {
        text:
          s.state === 'skipped'
            ? (skippedWords[s.key] ?? words[1])
            : state === 'done'
              ? words[1]
              : state === 'failed'
                ? `${words[0]} stopped`
                : words[0],
        state,
        reason: state === 'failed' ? readerReason(s.key, s.failure) : undefined
      }
    ]
  })
}
