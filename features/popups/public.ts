import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import type { ShopperGroup } from '@/features/offers/plan'
import { logger } from '@/lib/logger'
import type { PopupList, Question } from './content'
import { popupDocument } from './render'
import type { PopupSubscriber } from './subscribe'
import { visitors, type Greeted, type Visitor } from './visitors'

/**
 * POP-001: the storefront side of a published popup (the embed's three
 * requests). Every request names the popup's public id and must come from
 * one of the websites the owner allowed (the browser's `Origin`); only the
 * published payload is read, through service-only database commands, and
 * the answer never carries the Klaviyo list, the discount code (except to
 * a visitor who signed up) or anything the owner did not publish.
 */

type Rpc = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): PromiseLike<{
    data: unknown
    error: { code?: string; message?: string } | null
  }>
}

export type Answer = { status: number; body: unknown; origin: string | null }

const publicId = /^gp_[a-f0-9]{32}$/

type Reward = { code: string | null; label?: string | null }

type GroupVersion = {
  markup: string
  styles: string
  reward: Reward | null
  success?: { showCode: boolean }
  teaserLabel?: string
  /** Big cart: from this amount, in the store's own currency. */
  over?: number
}

type Versions = Partial<Record<Greeted, { markup: string; styles: string }>>

type Payload = {
  markup: string
  styles: string
  display: Record<string, unknown>
  origins: string[]
  reward: Reward | null
  success?: { showCode: boolean }
  /** What other shoppers see and get instead (POP-OFFER-202). */
  groups?: Partial<Record<ShopperGroup, GroupVersion>>
  /** The same popup and offer in another visitor's words (POP-VISIT-301). */
  versions?: Versions
  list: PopupList | null
  sms: { enabled: boolean }
  privacyUrl: string
  consentText: string
  smsConsentText: string | null
  teaserLabel: string
  primary: string
  onPrimary: string
  questions?: Question[]
}

/** A running test's challenger (POP-AUTO-103): what arm b sees. */
type Challenger = {
  markup: string
  styles: string
  display: Record<string, unknown>
  teaserLabel?: string
  primary?: string
  onPrimary?: string
  groups?: Payload['groups']
  versions?: Versions
}
type RunningTest = {
  id: string
  challenger: Challenger
  /** The owner's test of two offers (POP-OFFER-TEST-001). */
  offer?: boolean
} | null

async function published(db: Rpc, id: string) {
  const { data, error } = await db.rpc('popup_public_config', { public_id: id })
  if (error) throw new Error(error.code ?? 'config')
  return (
    (data as {
      tenant: string
      popup: string
      revision: number
      payload: Payload
      test?: RunningTest
    } | null) ?? null
  )
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The storefront's view of a running test: its id and arm b's document,
 * display rules and teaser. Nothing else of the test (no counts, no change).
 */
export function testForStorefront(p: Payload, test: RunningTest | undefined) {
  if (!test || !uuidPattern.test(test.id)) return null
  const c = test.challenger
  if (!c || typeof c.markup !== 'string' || typeof c.styles !== 'string')
    return null
  return {
    id: test.id,
    // Whoever already saw this popup's offer never gets another one.
    ...(test.offer ? { fresh: true } : {}),
    b: {
      document: popupDocument(c.markup, c.styles),
      display: c.display ?? p.display,
      teaser: {
        label: c.teaserLabel ?? p.teaserLabel,
        primary: c.primary ?? p.primary,
        onPrimary: c.onPrimary ?? p.onPrimary
      }
    }
  }
}

/** Any group the embed may name; another word is no group. */
export const groupParam = (value: string | null): Visitor | null =>
  visitors.find((v) => v.key === value)?.key ?? null

/**
 * The other visitors' words, for a visitor in this test arm. A test that
 * changes the look or the headline needs its own versions: without them
 * (a headline test) every visitor sees what is being tested.
 */
function versionsFor(
  p: Payload,
  test: RunningTest | undefined,
  arm: 'a' | 'b'
): Versions {
  const c = test?.challenger
  if (!c || (c.markup === p.markup && c.styles === p.styles))
    return p.versions ?? {}
  if (!c.versions) return {}
  return (arm === 'b' ? c.versions : p.versions) ?? {}
}

/**
 * Which visitors see something else, and from which cart amount. Never the
 * offer itself: the embed asks for a version once a visitor fits it.
 * `words`: only the greeting differs, so it never changes when it opens.
 */
function groupsForStorefront(p: Payload, test: RunningTest | undefined) {
  const found = {
    ...Object.fromEntries(
      Object.keys(versionsFor(p, test, 'a')).map((key) => [
        key,
        { words: true }
      ])
    ),
    ...Object.fromEntries(
      Object.entries(p.groups ?? {}).map(([key, g]) => [
        key,
        g.over ? { over: g.over } : {}
      ])
    )
  }
  return Object.keys(found).length ? found : null
}

const allowed = (payload: Payload, origin: string | null): origin is string =>
  !!origin && payload.origins.includes(origin)

const notFound: Answer = {
  status: 404,
  body: { error: 'Not found' },
  origin: null
}

/** GET config: the frame document and the display rules. */
export async function popupConfig(
  db: Rpc,
  id: string,
  origin: string | null,
  /** One group's own popup (POP-OFFER-202), in the visitor's test arm. */
  version: { group: Visitor | null; arm: 'a' | 'b' } = {
    group: null,
    arm: 'a'
  }
): Promise<Answer> {
  if (!publicId.test(id)) return notFound
  try {
    const found = await published(db, id)
    if (!found || !allowed(found.payload, origin)) return notFound
    const p = found.payload
    if (version.group) {
      const tested =
        version.arm === 'b' ? found.test?.challenger.groups : undefined
      const offered =
        version.group === 'returning'
          ? undefined
          : (tested ?? p.groups)?.[version.group]
      const worded =
        version.group === 'big_cart'
          ? undefined
          : versionsFor(p, found.test, version.arm)[version.group]
      const g:
        Pick<GroupVersion, 'markup' | 'styles' | 'teaserLabel'> | undefined =
        offered ?? worded
      if (!g) return notFound
      const c =
        version.arm === 'b' && (tested || !offered)
          ? (found.test?.challenger ?? p)
          : p
      return {
        status: 200,
        origin,
        body: {
          document: popupDocument(g.markup, g.styles),
          teaser: {
            label:
              g.teaserLabel ??
              (offered ? undefined : c.teaserLabel) ??
              p.teaserLabel,
            primary: c.primary ?? p.primary,
            onPrimary: c.onPrimary ?? p.onPrimary
          }
        }
      }
    }
    return {
      status: 200,
      origin,
      body: {
        revision: found.revision,
        document: popupDocument(p.markup, p.styles),
        display: p.display,
        privacyUrl: p.privacyUrl || null,
        teaser: {
          label: p.teaserLabel,
          primary: p.primary,
          onPrimary: p.onPrimary
        },
        groups: groupsForStorefront(p, found.test),
        test: testForStorefront(p, found.test)
      }
    }
  } catch (e) {
    logger.warn('popups.config_failed', {
      error: e instanceof Error ? e.message : 'unknown'
    })
    return { status: 503, body: { error: 'Unavailable' }, origin }
  }
}

const storeId = /^gs_[a-f0-9]{32}$/

/**
 * POP-AUTO-102: GET a store's config (one embed line per store): the
 * store's live popup, only for a website it allows (checked in the
 * database, which also records that the store's website asked). Carries
 * the popup's own public id for the view and sign-up requests.
 */
export async function popupStoreConfig(
  db: Rpc,
  id: string,
  origin: string | null
): Promise<Answer> {
  if (!storeId.test(id) || !origin) return notFound
  try {
    const { data, error } = await db.rpc('popup_store_config', {
      store_id: id,
      origin
    })
    if (error) throw new Error(error.code ?? 'store config')
    const found = data as {
      publicId: string
      revision: number
      payload: Payload
      test?: RunningTest
    } | null
    if (
      !found ||
      !allowed(found.payload, origin) ||
      !publicId.test(found.publicId)
    )
      return notFound
    const p = found.payload
    return {
      status: 200,
      origin,
      body: {
        popup: found.publicId,
        revision: found.revision,
        document: popupDocument(p.markup, p.styles),
        display: p.display,
        privacyUrl: p.privacyUrl || null,
        teaser: {
          label: p.teaserLabel,
          primary: p.primary,
          onPrimary: p.onPrimary
        },
        groups: groupsForStorefront(p, found.test),
        test: testForStorefront(p, found.test)
      }
    }
  } catch (e) {
    logger.warn('popups.store_config_failed', {
      error: e instanceof Error ? e.message : 'unknown'
    })
    return { status: 503, body: { error: 'Unavailable' }, origin }
  }
}

/** The visitor's arm of a running test (POP-AUTO-103), when there is one. */
const testArm = {
  test: z.uuid().optional(),
  arm: z.enum(['a', 'b']).optional()
}

const eventBody = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('view'),
    visitor: z.string().regex(/^[a-f0-9]{32}$/),
    ...testArm
  }),
  // POP-AUTO-103: the visitor is in a running test's arm and may see the
  // popup on this page (before timing or the teaser decide when it opens).
  z.object({
    kind: z.literal('exposure'),
    visitor: z.string().regex(/^[a-f0-9]{32}$/),
    test: z.uuid(),
    arm: z.enum(['a', 'b'])
  })
])

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

/**
 * The key for connection hashes: derived from a server secret that is
 * already set (the cron secret, else the service key), so a stored hash
 * cannot be turned back into an address by trying every address. Local
 * fake runs without secrets use a fixed development key.
 */
export function visitorKey(
  env: Partial<Record<string, string | undefined>> = process.env
) {
  const secret =
    env.POPUP_VISITOR_SECRET ||
    env.CRON_SECRET ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    'gros-popup-local-development'
  return createHash('sha256')
    .update(`gros-popup-visitor:${secret}`, 'utf8')
    .digest()
}

/**
 * A day-salted HMAC of the connection (never stored as an address; the
 * database clears it after a day).
 */
export const connection = (ip: string, now: Date, key = visitorKey()) =>
  createHmac('sha256', key)
    .update(`${now.toISOString().slice(0, 10)}:${ip}`, 'utf8')
    .digest('hex')

/**
 * POST events: one view per visitor per day, and a running test's exposure
 * once per visitor. A connection that sends too many is not counted.
 */
export async function popupEvent(
  db: Rpc,
  id: string,
  origin: string | null,
  body: unknown,
  ip = '',
  now = new Date()
): Promise<Answer> {
  if (!publicId.test(id) || !origin) return notFound
  const parsed = eventBody.safeParse(body)
  if (!parsed.success)
    return { status: 400, body: { error: 'Bad request' }, origin }
  const ipHash = connection(ip, now)
  if (parsed.data.kind === 'exposure') {
    const { data, error } = await db.rpc('record_popup_test_event', {
      public_id: id,
      test: parsed.data.test,
      arm: parsed.data.arm,
      kind: 'exposure',
      visitor: parsed.data.visitor,
      origin,
      ip_hash: ipHash
    })
    if (error) return { status: 503, body: { error: 'Unavailable' }, origin }
    return { status: 202, body: { ok: true, counted: data === true }, origin }
  }
  const { data, error } = await db.rpc('record_popup_event', {
    public_id: id,
    kind: 'view',
    dedupe: `view:${parsed.data.visitor}:${now.toISOString().slice(0, 10)}`,
    origin,
    ip_hash: ipHash
  })
  if (error) return { status: 503, body: { error: 'Unavailable' }, origin }
  return data === false
    ? { status: 202, body: { ok: true, counted: false }, origin }
    : { status: 202, body: { ok: true, counted: true }, origin }
}

/** What a sign-up was promised, as GROS keeps it. */
const promisedShape = z.object({
  group: z.string(),
  label: z.string().nullable(),
  code: z.string().nullable()
})
type Promised = z.infer<typeof promisedShape>

const signupBody = z.object({
  submissionId: z.uuid(),
  email: z
    .string()
    .trim()
    .max(254)
    .regex(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/),
  phone: z
    .string()
    .regex(/^\+[1-9][0-9]{6,14}$/)
    .nullable(),
  smsConsent: z.boolean(),
  answers: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(80),
        answer: z.string().trim().min(1).max(40)
      })
    )
    .max(4)
    .default([]),
  ...testArm,
  /** The group whose popup the visitor saw; none is a new visitor. */
  group: z.enum(['bought', 'big_cart', 'leaving']).optional().catch(undefined),
  /** The embed's visitor id, sent with a test's arm. */
  visitor: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional()
})

/**
 * Only answers to the questions this popup actually asks, each once, with
 * one of its own options: nothing else reaches the database or Klaviyo.
 */
export function keptAnswers(
  questions: Question[] | undefined,
  given: { question: string; answer: string }[]
): { question: string; answer: string }[] {
  const out: { question: string; answer: string }[] = []
  for (const q of questions ?? []) {
    const a = given.find((g) => g.question === q.text)
    if (a && q.options.includes(a.answer))
      out.push({ question: q.text, answer: a.answer })
  }
  return out
}

/**
 * POST signup: GROS keeps the sign-up once (per submission and per email
 * address), then hands it to the subscriber adapter. The visitor's answer
 * says only what is true: GROS received it; "check your inbox" only when
 * Klaviyo accepted a double opt-in request.
 */
export async function popupSignup(
  db: Rpc,
  id: string,
  origin: string | null,
  ip: string,
  body: unknown,
  subscriber: PopupSubscriber,
  now = new Date()
): Promise<Answer> {
  if (!publicId.test(id)) return notFound
  const parsed = signupBody.safeParse(body)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0]
    return {
      status: 400,
      origin,
      body: {
        error:
          field === 'email'
            ? 'Enter an email address like name@example.com'
            : field === 'phone'
              ? 'Enter the phone number with its country code'
              : 'Something was wrong with the form. Please try again.'
      }
    }
  }
  const s = parsed.data
  if (s.phone && !s.smsConsent)
    return {
      status: 400,
      origin,
      body: { error: 'Tick the box to get texts, or leave the number empty' }
    }
  let found: Awaited<ReturnType<typeof published>>
  try {
    found = await published(db, id)
  } catch {
    return {
      status: 503,
      origin,
      body: {
        error: 'We could not save your sign-up just now. Please try again.'
      }
    }
  }
  if (!found)
    return {
      status: 404,
      origin,
      body: { error: 'This offer is no longer available.' }
    }
  if (!allowed(found.payload, origin)) return notFound
  const p = found.payload
  if (s.phone && !p.sms.enabled)
    return {
      status: 400,
      origin,
      body: { error: 'Text messages are not offered here' }
    }
  // POP-OFFER-TEST-001: what this visitor's side of an offer test was shown,
  // also when the test just ended. Unknown is never answered with another
  // offer than the one on his screen.
  let shown = null as { reward: Reward | null; showCode: boolean } | null
  // GROS's own running test changes no offer: nothing to ask.
  const sameOffer = found.test?.id === s.test && found.test?.offer !== true
  if (s.test && s.arm && !sameOffer) {
    const promise = await db.rpc('popup_offer_test_promise', {
      public_id: id,
      test: s.test,
      arm: s.arm
    })
    if (promise.error) {
      logger.warn('popups.test_offer_unread', { code: promise.error.code })
      return {
        status: 503,
        origin,
        body: {
          error: 'We could not save your sign-up just now. Please try again.'
        }
      }
    }
    // The second offer ended or went above the owner's limit meanwhile.
    if ((promise.data as { gone?: boolean } | null)?.gone)
      return {
        status: 409,
        origin,
        body: { error: 'This offer is no longer available.' }
      }
    shown = promise.data as typeof shown
  }
  const email = s.email.toLowerCase()
  const answers = keptAnswers(p.questions, s.answers)
  const { data, error } = await db.rpc('record_popup_signup', {
    public_id: id,
    submission: s.submissionId,
    email,
    email_hash: sha(email),
    phone: s.phone,
    sms_consent: s.smsConsent && !!s.phone,
    consent_text: p.consentText,
    sms_consent_text: s.phone ? p.smsConsentText : null,
    origin,
    ip_hash: connection(ip, now),
    answers
  })
  if (error) {
    if (error.code === 'PT429')
      return {
        status: 429,
        origin,
        body: {
          error:
            'Too many sign-ups from this connection. Please try again in a few minutes.'
        }
      }
    if (error.code === 'PT409')
      return {
        status: 409,
        origin,
        body: { error: 'This offer is no longer available.' }
      }
    logger.warn('popups.signup_failed', { code: error.code })
    return {
      status: 503,
      origin,
      body: {
        error: 'We could not save your sign-up just now. Please try again.'
      }
    }
  }
  const saved = data as { id: string; new: boolean; state: string }
  // One offer per email address: what this sign-up was promised is kept, and
  // the same address later gets that one again, whatever it saw.
  const seen = s.group ? p.groups?.[s.group] : undefined
  const reward = seen ? seen.reward : shown ? shown.reward : p.reward
  let promised: Promised | null = reward
    ? {
        group: seen ? s.group! : 'new',
        label: reward.label ?? null,
        code: reward.code
      }
    : null
  if (saved.new ? (p.groups || shown) && promised : true) {
    const kept = await db.rpc('keep_popup_signup_offer', {
      signup: saved.id,
      offer: promised
    })
    if (kept.error)
      logger.warn('popups.signup_offer_not_kept', { code: kept.error.code })
    const first = promisedShape.safeParse(kept.data)
    if (first.success) promised = first.data
    // An address from before offers were kept: the popup's own offer, never
    // a second one from a test.
    else if (!saved.new && shown)
      promised = p.reward
        ? { group: 'new', label: p.reward.label ?? null, code: p.reward.code }
        : null
  }
  let state: 'received' | 'requested' | 'duplicate' = saved.new
    ? 'received'
    : 'duplicate'
  if (saved.new) {
    const outcome = await subscriber
      .subscribe({
        email,
        phone: s.phone,
        smsConsent: s.smsConsent,
        listId: p.list?.id ?? null,
        tenantId: found.tenant,
        answers,
        offer: promised
      })
      .catch(() => ({
        state: 'failed' as const,
        detail: 'The subscriber did not answer',
        retryable: true
      }))
    await db.rpc('finish_popup_signup', {
      signup: saved.id,
      state: outcome.state,
      detail: outcome.detail
    })
    // A new sign-up counts once in its test arm (POP-AUTO-103), only for
    // a visitor exposed in that arm (checked in the database).
    if (s.test && s.arm && s.visitor)
      await db.rpc('record_popup_test_event', {
        public_id: id,
        test: s.test,
        arm: s.arm,
        kind: 'signup',
        visitor: s.visitor,
        origin,
        ip_hash: connection(ip, now),
        signup: saved.id
      })
    if (outcome.state === 'requested') state = 'requested'
  } else if (s.phone && s.smsConsent && p.smsConsentText) {
    // POP-SPLIT-001: the phone number from the popup's own next page, for
    // the sign-up this same visit just made. The email is saved either way.
    const added = await db.rpc('add_popup_signup_phone', {
      public_id: id,
      submission: s.submissionId,
      email_hash: sha(email),
      phone: s.phone,
      sms_consent_text: p.smsConsentText,
      origin
    })
    if (added.error) {
      logger.warn('popups.signup_phone_failed', { code: added.error.code })
      return {
        status: 503,
        origin,
        body: {
          error: 'We could not save your number just now. Please try again.'
        }
      }
    }
    const phone = added.data as { added: boolean; sent: boolean } | null
    if (phone?.added) {
      const outcome = await subscriber
        .subscribe({
          email,
          phone: s.phone,
          smsConsent: true,
          listId: p.list?.id ?? null,
          tenantId: found.tenant,
          answers,
          offer: promised,
          ...(phone.sent ? { phoneOnly: true } : {})
        })
        .catch(() => ({
          state: 'failed' as const,
          detail: 'The subscriber did not answer',
          retryable: true
        }))
      await db.rpc('finish_popup_signup', {
        signup: saved.id,
        state: outcome.state,
        detail: outcome.detail
      })
    }
  }
  return {
    status: 200,
    origin,
    body: {
      ok: true,
      state,
      code: (shown && !seen ? shown.showCode : p.success?.showCode !== false)
        ? (promised?.code ?? null)
        : null,
      doubleOptIn: state === 'requested' && p.list?.optIn === 'double'
    }
  }
}

/** CORS for the embed: only the allowed origin, no cookies. */
export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    ...(origin ? { 'access-control-allow-origin': origin } : {}),
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  }
}
