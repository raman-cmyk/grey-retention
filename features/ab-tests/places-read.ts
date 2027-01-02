import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { studyOf } from '@/features/autopilot/study'
import { emailBody } from '@/features/journey/email-design'
import { flowResults, flowView, liveView } from '@/features/journey/read'
import { messagesFrom } from '@/features/journey/sequence'
import { readKlaviyoHistory } from '@/features/onboarding/history/read'
import {
  approvedCodesOrNull,
  listBrandPopups,
  readPopupTests
} from '@/features/popups/data'
import {
  givenId,
  secondOffers,
  sideLabel,
  startProblem
} from '@/features/popups/offer-test/model'
import type { DiscountCode } from '@/features/offers/source'
import { logger } from '@/lib/logger'
import type { Choice } from './ideas'
import {
  draftOptions,
  emailOptions,
  factDays,
  flowOptions,
  popupOptions,
  type LivePopup,
  type PlaceOption
} from './places'
import type { Db } from './store'

/** ABT-002: reads every place a test can run in, with its numbers. */
/** The flows that sell most; each asks Klaviyo for a few emails. */
const maxFlows = 5
/** Emails read for each flow: the first ones. */
const maxEmails = 4
/** An email that takes longer is left out, and the tests that need it. */
const emailMs = 10_000
const dayMs = 24 * 60 * 60_000
/** Said for a part that was not read: never silently left out. */
type Hole = (why: string) => void

const dayWords = (at: number) =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

async function liveOptions(
  context: ClientRequestContext,
  codes: DiscountCode[] | null,
  hole: Hole
): Promise<PlaceOption[]> {
  const view = await liveView(context, factDays)
  // A store that never connected Klaviyo has no live flows to read.
  if (view.state === 'not_connected') return []
  if (view.state !== 'ready') throw new Error(view.state)
  const rows = view.live.rows.filter((r) => r.total?.sent)
  if (!rows.length && view.live.rows.length && view.live.total === null)
    throw new Error('no_numbers')
  // The flows were not all listed, or some gave no numbers.
  if (view.retry) hole('partial')
  const found = await Promise.all(
    rows.slice(0, maxFlows).map(async (row) => {
      const [read, results] = await Promise.all([
        flowView(context, row.id),
        flowResults(context, row.id, factDays)
      ])
      if (
        read.state !== 'ready' ||
        results.state !== 'ready' ||
        !results.messages
      ) {
        hole('flow')
        return []
      }
      // Not known is not zero: without orders only clicks can judge.
      if (results.total.ordered === undefined && !read.sample) hole('orders')
      const emails = messagesFrom(read.flow, read.flow.entry)
        .filter((m) => m.channel === 'email' && m.status === 'live')
        .slice(0, maxEmails)
      const html = new Map<string, string>()
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        Promise.all(
          emails.map(async (m) => {
            const body = await emailBody(read.client, m).catch(() => null)
            if (body && 'html' in body && !body.truncated)
              html.set(m.id, body.html)
            // Longer than we read, or no design at all: asking again is no use.
            else if (!body || (!('html' in body) && body.retry)) hole('email')
          })
        ),
        new Promise((done) => {
          timer = setTimeout(() => {
            hole('email')
            done(null)
          }, emailMs)
        })
      ])
      clearTimeout(timer)
      return flowOptions(
        {
          id: row.id,
          name: row.slot ? row.place : row.name,
          flow: read.flow,
          total: results.total,
          messages: results.messages,
          // An email that comes too late no longer changes the answer.
          html: new Map(html),
          currency: results.currency,
          sample: read.sample,
          ...(results.at !== null && Date.now() - results.at > dayMs
            ? { until: dayWords(results.at) }
            : {})
        },
        codes
      )
    })
  )
  return found.flat()
}

/** What can be tested in the store's popups now. Throws when not readable. */
export async function popupPlaces(
  context: ClientRequestContext,
  db: Db,
  hole: Hole = () => {}
): Promise<PlaceOption[]> {
  const { tenantId } = context
  const [all, offers, tests] = await Promise.all([
    listBrandPopups(db, tenantId),
    approvedCodesOrNull(db, tenantId),
    readPopupTests(db, tenantId, true)
  ])
  if (!offers) throw new Error('offers')
  return all.flatMap(({ popup, stats }) => {
    const others = secondOffers(popup.content.offer, offers)
    const cannot =
      tests.get(popup.id)?.running ||
      startProblem({
        status: popup.status,
        revision: popup.revision,
        publishedRevision: popup.publishedRevision,
        klaviyoLive: !!popup.klaviyo.formId && popup.klaviyo.state === 'live',
        choices: others.length,
        canEdit: true
      })
    if (cannot) return []
    if (!stats) {
      hole('stats')
      return []
    }
    const live: LivePopup = {
      id: popup.id,
      name: popup.name,
      views: stats.views,
      signups: stats.submissions,
      offer: sideLabel(popup.content.offer),
      others: others.map((o) => ({ id: givenId(o), label: sideLabel(o) }))
    }
    return popupOptions(live)
  })
}

const middle = (numbers: number[]) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0
/** The last campaigns say how many people the next one reaches. */
const lastCampaigns = 10

async function campaigns(
  context: ClientRequestContext,
  db: Db,
  codes: DiscountCode[] | null
): Promise<PlaceOption[]> {
  const stored = await readKlaviyoHistory(db, context.tenantId)
  if (!stored) return []
  const last = [...stored.history.sent]
    .filter((e) => !e.collecting && e.recipients)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .slice(0, lastCampaigns)
  // One campaign is no habit.
  if (last.length < 3) return []
  return emailOptions(
    {
      study: studyOf(stored.history),
      recipients: middle(last.map((e) => e.recipients ?? 0)),
      clicks: middle(last.map((e) => e.clicks ?? 0)),
      orders: middle(last.map((e) => e.orders ?? 0))
    },
    codes,
    !stored.live
  )
}

/** Which ideas come from each part. */
export const partOf = {
  'live flows': 'flow',
  popups: 'popup',
  campaigns: 'email'
} as const

export type Places = {
  options: PlaceOption[]
  /** What could not be read now: never taken for "nothing to test". */
  missing: (keyof typeof partOf)[]
}

export async function readPlaces(
  context: ClientRequestContext,
  db: Db,
  drafts: readonly Choice[],
  codes: DiscountCode[] | null
): Promise<Places> {
  const missing: Places['missing'] = []
  const part = async (
    name: Places['missing'][number],
    run: (hole: Hole) => Promise<PlaceOption[]>
  ) => {
    const hole: Hole = (why) => {
      if (missing.includes(name)) return
      logger.warn('ab_tests.place_unavailable', { place: name, why })
      missing.push(name)
    }
    try {
      return await run(hole)
    } catch (error) {
      hole(error instanceof Error ? error.message.slice(0, 80) : 'unknown')
      return []
    }
  }
  const found = await Promise.all([
    part('live flows', (hole) => liveOptions(context, codes, hole)),
    part('popups', (hole) => popupPlaces(context, db, hole)),
    part('campaigns', () => campaigns(context, db, codes))
  ])
  return {
    options: [...found.flat(), ...drafts.flatMap(draftOptions)],
    missing
  }
}
