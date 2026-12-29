import 'server-only'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import {
  KlaviyoError,
  popupSubscribePath,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { offerInline } from './content'
import { liveKlaviyoClient, type Db } from './lists'
import { codeProperty, offerProperty } from './welcome-email'

/**
 * POP-001: where a popup sign-up goes after GROS has saved it. A typed
 * port with a fake, like every external system here.
 *
 * The owner decided on 7 Dec 2026 that popup sign-ups, and only those, may
 * be written to the brand's Klaviyo list. The real adapter sends Klaviyo's
 * subscribe job (`popupSubscribePath`, the one write the client allows
 * beyond drafts) with the consent the visitor gave. It still runs only
 * once the owner has released the write lock on the server
 * (`KLAVIYO_WRITE_LOCK=unlocked`, docs/KLAVIYO_WRITE_LOCK.md); until then,
 * and whenever Klaviyo cannot be reached, the sign-up stays in GROS and the
 * outcome says so truthfully. No adapter ever claims a subscription it did
 * not get accepted.
 */

export type SignupToSend = {
  email: string
  phone: string | null
  smsConsent: boolean
  listId: string | null
  tenantId: string
  /** First-party data the visitor gave: one answer per question asked. */
  answers: { question: string; answer: string }[]
  /** What this visitor was promised: the welcome email sends exactly it. */
  offer?: { label: string | null; code: string | null } | null
  /**
   * POP-SPLIT-001: the email already went to Klaviyo; only the phone number
   * from the popup's next page is new. The email consent is not sent again,
   * so a double opt-in list never sends its confirmation twice.
   */
  phoneOnly?: boolean
}

export type SubscribeOutcome =
  | { state: 'held'; detail: string }
  | { state: 'requested'; detail: string }
  | { state: 'failed'; detail: string; retryable: boolean }

export interface PopupSubscriber {
  subscribe(signup: SignupToSend): Promise<SubscribeOutcome>
}

/** Fake adapters: nothing leaves GROS. */
export const fakeSubscriber: PopupSubscriber = {
  async subscribe() {
    return {
      state: 'held',
      detail: 'Kept in GROS. Klaviyo is in sample mode, so nothing was sent.'
    }
  }
}

/** Klaviyo's own id shape; anything else is never sent. */
const listIdShape = /^[A-Za-z0-9_-]{1,64}$/
/** A phone Klaviyo accepts: E.164, `+` then 7 to 15 digits. */
const e164 = /^\+[1-9]\d{6,14}$/
/** Klaviyo answers the job quickly; a visitor is waiting. */
const subscribeCallMs = 8_000

/**
 * The exact body of Klaviyo's subscribe job: one profile, the chosen list,
 * email marketing consent as the visitor gave it, and SMS consent only when
 * the visitor ticked the separate SMS box and gave a phone number.
 */
export function subscribeBody(
  signup: SignupToSend,
  withPhone: boolean
): Record<string, unknown> {
  const phone = withPhone && signup.smsConsent ? signup.phone : null
  // Each answer becomes a profile property named after the question, the
  // way quiz tools feed Klaviyo, so segments and flows can use it at once.
  const properties: Record<string, string> = {}
  for (const a of signup.answers.slice(0, 4)) properties[a.question] = a.answer
  if (signup.offer?.label) {
    properties[offerProperty] = offerInline(signup.offer.label)
    properties[codeProperty] = signup.offer.code ?? ''
  }
  return {
    data: {
      type: 'profile-subscription-bulk-create-job',
      attributes: {
        custom_source: 'GROS popup',
        profiles: {
          data: [
            {
              type: 'profile',
              attributes: {
                email: signup.email,
                ...(phone ? { phone_number: phone } : {}),
                ...(Object.keys(properties).length ? { properties } : {}),
                subscriptions: {
                  ...(phone && signup.phoneOnly
                    ? {}
                    : { email: { marketing: { consent: 'SUBSCRIBED' } } }),
                  ...(phone
                    ? { sms: { marketing: { consent: 'SUBSCRIBED' } } }
                    : {})
                }
              }
            }
          ]
        }
      },
      relationships: {
        list: { data: { type: 'list', id: signup.listId } }
      }
    }
  }
}

/** A Klaviyo failure in plain words for the owner's sign-ups table (never the key). */
export function subscribeFailureWords(error: unknown): {
  detail: string
  retryable: boolean
} {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return {
        detail:
          'Kept in GROS. The Klaviyo write lock is on, so it was not sent to Klaviyo.',
        retryable: true
      }
    case 'bad_key':
      return {
        detail:
          'Not sent: your Klaviyo key no longer works. Connect Klaviyo again.',
        retryable: false
      }
    case 'missing_scope':
      return {
        detail:
          'Not sent: your Klaviyo key cannot add subscribers. Give it the Lists, Profiles and Subscriptions write permissions in Klaviyo.',
        retryable: false
      }
    case 'rate_limited':
      return {
        detail: 'Not sent yet: Klaviyo asked GROS to wait.',
        retryable: true
      }
    case 'unavailable':
      return {
        detail: 'Not sent yet: Klaviyo did not answer.',
        retryable: true
      }
    case 'rejected':
      return {
        detail: `Not sent: Klaviyo refused the sign-up${
          e?.details.code ? ` (${e.details.code})` : ''
        }. Check the list in the popup's settings.`,
        retryable: false
      }
    default:
      return {
        detail: 'Not sent: Klaviyo answered in a way GROS does not understand.',
        retryable: false
      }
  }
}

/**
 * Sends one sign-up through an existing client. A refusal that names the
 * phone number is tried once more without it, so a visitor's email still
 * reaches the list when the phone is in a shape Klaviyo rejects.
 */
export async function sendSignup(
  client: KlaviyoClient,
  signup: SignupToSend
): Promise<SubscribeOutcome> {
  if (!signup.listId || !listIdShape.test(signup.listId))
    return {
      state: 'held',
      detail: 'Kept in GROS. The popup has no Klaviyo list chosen.'
    }
  const phoneOk = Boolean(
    signup.smsConsent && signup.phone && e164.test(signup.phone)
  )
  const attempt = async (withPhone: boolean) => {
    await client.write(
      'POST',
      popupSubscribePath,
      subscribeBody(signup, withPhone),
      'subscriptions:write'
    )
  }
  try {
    await attempt(phoneOk)
  } catch (first) {
    const phoneRefused =
      phoneOk &&
      first instanceof KlaviyoError &&
      first.kind === 'rejected' &&
      (first.details.pointer ?? '').includes('phone')
    if (!phoneRefused) {
      const { detail, retryable } = subscribeFailureWords(first)
      logger.warn('popups.subscribe_failed', {
        kind: first instanceof KlaviyoError ? first.kind : 'unknown',
        status: first instanceof KlaviyoError ? (first.details.status ?? 0) : 0
      })
      return { state: 'failed', detail, retryable }
    }
    try {
      // The email is there already when only the phone was sent.
      if (!signup.phoneOnly) await attempt(false)
      return {
        state: 'requested',
        detail:
          'Sent to Klaviyo for the email address only: Klaviyo refused the phone number.'
      }
    } catch (second) {
      const { detail, retryable } = subscribeFailureWords(second)
      return { state: 'failed', detail, retryable }
    }
  }
  return {
    state: 'requested',
    detail: phoneOk
      ? 'Sent to Klaviyo with email and SMS consent.'
      : 'Sent to Klaviyo with email consent.'
  }
}

/**
 * Live Klaviyo: the brand's own stored key, read the same way the lists
 * are, and Klaviyo's subscribe job. Held, with the reason, while the lock
 * is on or Klaviyo is not connected live.
 */
export function klaviyoSubscriber(db: Db): PopupSubscriber {
  return {
    async subscribe(signup) {
      if (!klaviyoWritesUnlocked())
        return {
          state: 'held',
          detail:
            'Kept in GROS. The Klaviyo write lock is on, so it was not sent to Klaviyo.'
        }
      // The storefront sign-up runs as the server (no signed-in member).
      const live = await liveKlaviyoClient(
        db,
        signup.tenantId,
        process.env,
        subscribeCallMs,
        'worker'
      )
      if ('error' in live)
        return { state: 'held', detail: `Kept in GROS. ${live.error}` }
      return sendSignup(live.client, signup)
    }
  }
}

/**
 * KLV-LIVE-001: live Klaviyo has one switch, `KLAVIYO_MODE`. The subscriber
 * itself still holds a sign-up while the write lock is on or the workspace
 * is not connected live.
 */
export function popupSubscriber(
  db: Db,
  env: NodeJS.ProcessEnv = process.env
): PopupSubscriber {
  return klaviyoMode(env) === 'live' ? klaviyoSubscriber(db) : fakeSubscriber
}
