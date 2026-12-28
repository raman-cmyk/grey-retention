import type { Need, NeedFix, NeedKey } from '@/features/needs/registry'

/**
 * ONB-203: what Home says when something that worked has stopped. Every
 * line under Still working and Waiting is a saved record counted now; a
 * count that is zero or could not be read (null) leaves its line out.
 */
export type StoppedFacts = {
  /** Popups live on the store. */
  livePopups: number | null
  /** Emails with a send time ahead in the last read of Klaviyo. */
  scheduled: number | null
  /** Design jobs the owner's Claude holds right now. */
  claudeWorking: number | null
  /** Design jobs waiting for the owner's Claude. */
  claudeQueued: number | null
  /** Built emails, their day still ahead, that are not in Klaviyo. */
  finishedEmails: number | null
  /** Popup sign-ups GROS holds and sends once Klaviyo answers. */
  signups: number | null
  /** Campaigns sent so lately that their results still change. */
  freshSends: number | null
}

export type StoppedView = {
  title: string
  line: string
  fix: NeedFix | null
  ownerOnly: boolean
  working: string[]
  waiting: string[]
  /** Other needs that stopped too. */
  more: number
}

const titles: Partial<Record<NeedKey, string>> = {
  klaviyo: 'Klaviyo stopped working',
  website: 'GROS lost your website',
  product: 'No product to show',
  store_line: 'Your popup may not be showing',
  claude: 'Claude disconnected'
}

const many = (n: number | null, one: string, more: string) =>
  n ? [n === 1 ? one : more.replace('#', n.toLocaleString('en-US'))] : []

/**
 * `broken` are the saved breaks (`brand_needs`); `needs` is the check of
 * this moment. Only a need both agree on is shown, so a thing the owner
 * just fixed is gone at once and an unread one is never called stopped.
 */
export function stoppedView(
  broken: readonly string[],
  needs: readonly Need[],
  facts: StoppedFacts
): StoppedView | null {
  const stopped = needs.filter(
    (n) =>
      broken.includes(n.key) &&
      n.state === 'needs_you' &&
      !n.unread &&
      n.stops.length > 0 &&
      // The store's line only speaks while a popup is live: silence with
      // none live means nothing.
      (n.key !== 'store_line' || !!facts.livePopups)
  )
  const first = stopped[0]
  if (!first) return null
  const down = (key: NeedKey) => stopped.some((n) => n.key === key)
  const f = facts
  const klaviyo = down('klaviyo')
  return {
    title: titles[first.key] ?? `${first.label} stopped`,
    // The title already says it stopped: say what that holds up.
    line: klaviyo
      ? 'Nothing new goes to Klaviyo until you connect it again'
      : first.detail,
    fix: first.fix,
    ownerOnly: first.ownerOnly,
    working: [
      ...many(
        f.scheduled,
        '1 email already scheduled in Klaviyo',
        '# emails already scheduled in Klaviyo'
      ),
      ...(down('store_line')
        ? []
        : many(
            f.livePopups,
            klaviyo
              ? 'Your live popup. New sign-ups are kept'
              : 'Your live popup',
            klaviyo
              ? 'Your # live popups. New sign-ups are kept'
              : 'Your # live popups'
          )),
      ...(down('claude') || down('product')
        ? []
        : many(
            f.claudeWorking,
            '1 design your Claude is making',
            '# designs your Claude is making'
          ))
    ],
    waiting: [
      ...(klaviyo
        ? [
            ...many(
              f.finishedEmails,
              '1 finished email to put in Klaviyo',
              '# finished emails to put in Klaviyo'
            ),
            ...many(
              f.signups,
              '1 sign-up to send to your list',
              '# sign-ups to send to your list'
            ),
            ...many(
              f.freshSends,
              'New results of the last email you sent',
              'New results of the last # emails you sent'
            )
          ]
        : []),
      ...(down('claude')
        ? many(
            f.claudeQueued,
            '1 design waiting for your Claude',
            '# designs waiting for your Claude'
          )
        : [])
    ],
    more: stopped.length - 1
  }
}
