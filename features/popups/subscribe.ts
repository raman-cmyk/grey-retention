import 'server-only'
import { getServerEnvironment, klaviyoWritesUnlocked } from '@/lib/env/server'

/**
 * POP-001: where a popup sign-up goes after GROS has saved it. A typed
 * port with a fake, like every external system here.
 *
 * GROS has no Klaviyo subscription write today: the Klaviyo client allows
 * only draft writes (`isDraftWrite`), and the Klaviyo write lock
 * (docs/KLAVIYO_WRITE_LOCK.md) refuses every other write. So every
 * adapter below keeps the sign-up in GROS ("held") and says why, truthfully;
 * none claims a subscription. Sending sign-ups to a Klaviyo list needs a
 * separate owner decision: allow Klaviyo's subscribe endpoint in the
 * client, then release the lock.
 */

export type SignupToSend = {
  email: string
  phone: string | null
  smsConsent: boolean
  listId: string | null
  tenantId: string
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

/** Real adapters: still held, because no Klaviyo subscription write is allowed. */
export const klaviyoSubscriber: PopupSubscriber = {
  async subscribe() {
    if (!klaviyoWritesUnlocked())
      return {
        state: 'held',
        detail:
          'Kept in GROS. The Klaviyo write lock is on, so it was not sent to Klaviyo.'
      }
    return {
      state: 'held',
      detail:
        'Kept in GROS. Sending sign-ups to Klaviyo is not switched on yet (it needs the owner’s approval).'
    }
  }
}

export function popupSubscriber(): PopupSubscriber {
  return getServerEnvironment().ADAPTER_MODE === 'real'
    ? klaviyoSubscriber
    : fakeSubscriber
}
