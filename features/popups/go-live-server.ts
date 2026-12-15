import 'server-only'
import { logger } from '@/lib/logger'
import { KlaviyoError } from '@/lib/providers/klaviyo/client'
import {
  popupListIdOf,
  popupListLookup,
  popupSignupListName
} from '@/lib/providers/klaviyo/popup-setup'
import type { PopupList } from './content'
import { untyped } from './data'
import { liveKlaviyoClient, type Db } from './lists'

/**
 * POP-AUTO-101: the Klaviyo side of "Go live". Talks to Klaviyo only
 * through the typed client; nothing is written while the write lock is on
 * or Klaviyo is not connected live (the owner then sees one plain reason).
 */

/** A failure in the owner's words (never a key, a status code or a path). */
export function listCreateWords(error: unknown): string {
  const e = error instanceof KlaviyoError ? error : null
  switch (e?.kind) {
    case 'write_locked':
      return 'GROS cannot make your sign-up list yet: Klaviyo changes are switched off for this account.'
    case 'bad_key':
      return 'Your Klaviyo key no longer works. Connect Klaviyo again.'
    case 'missing_scope':
      return 'Your Klaviyo key cannot make lists. Give it the Lists write permission in Klaviyo.'
    case 'rate_limited':
    case 'unavailable':
      return 'Klaviyo did not answer. Try going live again in a minute.'
    default:
      return 'Klaviyo did not make the sign-up list. Try again.'
  }
}

/**
 * The store's "Popup sign-ups" list: found by its exact name, else made
 * once. Never throws for a Klaviyo answer.
 */
export async function ensureSignupList(
  db: Db,
  tenantId: string
): Promise<{ list: PopupList } | { error: string }> {
  const live = await liveKlaviyoClient(db, tenantId)
  if ('error' in live)
    return {
      error: `GROS cannot make your sign-up list: ${live.error.replace(/\.$/, '').toLowerCase()}.`
    }
  const asList = (id: string): PopupList => ({
    id,
    name: popupSignupListName,
    optIn: 'unknown'
  })
  try {
    const found = popupListIdOf(
      await live.client.get(popupListLookup, 'lists:read')
    )
    if (found) return { list: asList(found) }
    if (!live.client.createPopupList) return { error: listCreateWords(null) }
    // One maker at a time: a second Go live click never makes a second list.
    const claim = await untyped(db).rpc('claim_popup_signup_list', {
      t: tenantId
    })
    if (claim.error)
      return { error: 'Your sign-up list could not be set up. Try again.' }
    if (!claim.data)
      return {
        error:
          'GROS is already making your sign-up list. Try again in a minute.'
      }
    const made = popupListIdOf(await live.client.createPopupList())
    if (!made) return { error: listCreateWords(null) }
    await untyped(db).rpc('finish_popup_signup_list', {
      t: tenantId,
      token: claim.data,
      list: made
    })
    return { list: asList(made) }
  } catch (error) {
    logger.warn('popups.list_create_failed', {
      kind: error instanceof KlaviyoError ? error.kind : 'unknown'
    })
    return { error: listCreateWords(error) }
  }
}
