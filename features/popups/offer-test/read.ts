import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { offerCode, type PopupContent } from '../content'
import {
  approvedCodes,
  readBrandPopup,
  readPopupTests as readTestRows,
  untyped,
  type PopupTests
} from '../data'
import { areaLabel } from '../experiment'
import type { Db } from '../lists'
import { asDelivered } from '../optimizer'
import { readWelcome } from '../welcome-server'
import {
  runningWords,
  secondOffers,
  startProblem,
  waitingWords,
  winnerOf,
  type GivenOffer,
  type SideKey,
  type StartProblem,
  type TestOffer,
  type TestOrders,
  type TestStatus
} from './model'

/** POP-OFFER-TEST-001: a store's popup tests, read with the member's own client. */

/**
 * One test as the A/B tests section lists it. The shared shape lives in
 * `features/ab-tests/contract.ts` once that section is on main.
 */
type AbSide = {
  key: SideKey
  label: string
  /** Null: not known, never zero. */
  people: number | null
  goals: number | null
}
export type AbTest = {
  id: string
  kind: 'popup' | 'popup_offer'
  /** What is tested. */
  name: string
  /** The popup's name. */
  place: string
  href: string
  status: 'draft' | 'running' | 'answer' | 'ended'
  startedAt: string | null
  endedAt: string | null
  goal: 'signups'
  sides: [AbSide, AbSide]
  /** Only with 'answer'; null there means no real difference. */
  winner: SideKey | null
  words: string
}

type Running = NonNullable<PopupTests['running']>
type Ended = PopupTests['history'][number]

export function asAbTest(
  popup: { id: string; name: string },
  t: Running | Ended,
  now = new Date()
): AbTest {
  const ended = 'endedAt' in t ? t : null
  const offer = t.area === 'offer' && !!t.offers
  const status: TestStatus = ended ? ended.status : 'running'
  return {
    id: t.id ?? '',
    kind: offer ? 'popup_offer' : 'popup',
    name: areaLabel(t.area),
    place: popup.name,
    href: `/popups/${popup.id}/${offer ? 'offer-test' : 'tests'}`,
    status:
      status === 'running'
        ? 'running'
        : status === 'stopped'
          ? 'ended'
          : 'answer',
    startedAt: t.startedAt || null,
    endedAt: ended?.endedAt || null,
    goal: 'signups',
    sides: [
      {
        key: 'a',
        label: offer ? t.offers!.a.label : 'Your version',
        people: t.viewsA,
        goals: t.signupsA ?? null
      },
      {
        key: 'b',
        label: offer ? t.offers!.b.label : t.summary,
        people: t.viewsB,
        goals: t.signupsB ?? null
      }
    ],
    winner: winnerOf(status, ended?.probability ?? null),
    words: ended ? ended.reason : waitingWords(t as Running, now)
  }
}

/** Every popup test of the store, the running ones first, then the newest. */
export async function readPopupTests(
  db: Db,
  tenantId: string
): Promise<AbTest[]> {
  const [tests, popups] = await Promise.all([
    readTestRows(db, tenantId, true),
    untyped(db).from('brand_popups').select('id,name').eq('tenant_id', tenantId)
  ])
  if (popups.error) throw new Error('popups_unavailable')
  return (popups.data ?? [])
    .flatMap((row) => {
      const popup = { id: String(row.id), name: String(row.name) }
      const own = tests.get(popup.id)
      return own
        ? [...(own.running ? [own.running] : []), ...own.history].map((t) =>
            asAbTest(popup, t)
          )
        : []
    })
    .sort(
      (a, b) =>
        Number(b.status === 'running') - Number(a.status === 'running') ||
        (b.endedAt ?? b.startedAt ?? '').localeCompare(
          a.endedAt ?? a.startedAt ?? ''
        )
    )
}

/** The one line in the popup editor. */
export type OfferTestLine = { status: 'running' | 'answer'; words: string }

/** A finished test is shown in the editor this long. */
const answerDays = 14

export function offerTestLine(
  tests: PopupTests | null | undefined,
  now = new Date()
): OfferTestLine | null {
  const running = tests?.running
  if (running?.offers)
    return {
      status: 'running',
      words: runningWords(
        running.offers.a.label,
        running.offers.b.label,
        running.startedAt,
        now
      )
    }
  const last = tests?.history.find((h) => h.area === 'offer')
  return last &&
    last.status !== 'stopped' &&
    now.getTime() - Date.parse(last.endedAt) < answerDays * 86_400_000
    ? { status: 'answer', words: last.reason }
    : null
}

export async function readOfferTestLine(
  db: Db,
  tenantId: string,
  popupId: string
): Promise<OfferTestLine | null> {
  return offerTestLine((await readTestRows(db, tenantId)).get(popupId))
}

export type OfferTestResult = {
  id: string
  status: TestStatus
  startedAt: string
  endedAt: string | null
  a: TestOffer & { people: number; signups: number }
  b: TestOffer & { people: number; signups: number }
  orders: TestOrders | null
  winner: SideKey | null
  reason: string
}

function asResult(t: Running | Ended): OfferTestResult | null {
  if (!t.offers) return null
  const ended = 'endedAt' in t ? t : null
  const status: TestStatus = ended ? ended.status : 'running'
  return {
    id: t.id ?? '',
    status,
    startedAt: t.startedAt ?? '',
    endedAt: ended?.endedAt ?? null,
    a: { ...t.offers.a, people: t.viewsA, signups: t.signupsA ?? 0 },
    b: { ...t.offers.b, people: t.viewsB, signups: t.signupsB ?? 0 },
    orders: t.orders ?? null,
    winner: winnerOf(status, ended?.probability ?? null),
    reason: ended?.reason ?? ''
  }
}

/** The window's data; null when the popup is not this store's. */
export async function offerTestPage(context: ClientRequestContext, id: string) {
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo') return null
  const { tenantId } = context
  const [found, offers, tests, live] = await Promise.all([
    readBrandPopup(db, tenantId, id),
    approvedCodes(db, tenantId),
    readTestRows(db, tenantId, true),
    readLivePayload(db, tenantId, id)
  ])
  if (!found?.version) return null
  const { popup } = found
  const content = asDelivered(popup.content, live)
  const choices: GivenOffer[] = secondOffers(content.offer, offers)
  const own = tests.get(id)
  const running = own?.running?.area === 'offer' ? asResult(own.running) : null
  const problem: StartProblem | null = startProblem({
    status: popup.status,
    revision: popup.revision,
    publishedRevision: popup.publishedRevision,
    klaviyoLive: !!popup.klaviyo.formId && popup.klaviyo.state === 'live',
    choices: choices.length,
    canEdit: context.tenantRole === 'owner' || context.tenantRole === 'admin'
  })
  return {
    popup: { id, name: popup.name },
    brandName: context.tenantName,
    content,
    compiled: found.version.compiled,
    choices,
    running,
    ended: (own?.history ?? [])
      .filter((h) => h.area === 'offer')
      .flatMap((h) => asResult(h) ?? []),
    problem,
    canEdit: problem !== 'not_allowed',
    ownWelcome: await ownWelcomeName(db, tenantId, content)
  }
}
export type OfferTestView = NonNullable<
  Awaited<ReturnType<typeof offerTestPage>>
>

/** The published version's own delivery and offer; empty when never live. */
export async function readLivePayload(
  db: Db,
  tenantId: string,
  id: string
): Promise<Record<string, unknown> | null> {
  const { data, error } = await untyped(db)
    .from('brand_popups')
    .select('published_payload')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error('popup_unavailable')
  return (data?.published_payload as Record<string, unknown> | null) ?? null
}

/**
 * The store's own welcome email on this list, when one is on. GROS cannot
 * change it, so the owner is told how it can name each person's own code.
 */
async function ownWelcomeName(
  db: Db,
  tenantId: string,
  content: PopupContent
): Promise<string | null> {
  if (!content.list) return null
  const welcome = await readWelcome(
    db,
    tenantId,
    content.list.id,
    offerCode(content.offer) ?? ''
  )
  return welcome.state === 'other' && welcome.live ? welcome.name : null
}
